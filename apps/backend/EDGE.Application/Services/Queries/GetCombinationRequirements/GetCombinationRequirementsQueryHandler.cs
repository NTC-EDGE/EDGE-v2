using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Requirements.Dtos;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Services.Queries.GetCombinationRequirements;

public class GetCombinationRequirementsQueryHandler
    : IRequestHandler<GetCombinationRequirementsQuery, ApiResponse<CombinationRequirementsResultDto>>
{
    private readonly IServiceRepository _serviceRepository;
    private readonly IServiceVariantRequirementRepository _variantRequirementRepository;
    private readonly IRequirementRepository _requirementRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;

    public GetCombinationRequirementsQueryHandler(
        IServiceRepository serviceRepository,
        IServiceVariantRequirementRepository variantRequirementRepository,
        IRequirementRepository requirementRepository,
        IRegionalConfigurationService? regionalConfigurationService = null)
    {
        _serviceRepository = serviceRepository;
        _variantRequirementRepository = variantRequirementRepository;
        _requirementRepository = requirementRepository;
        _regionalConfigurationService = regionalConfigurationService;
    }

    public async Task<ApiResponse<CombinationRequirementsResultDto>> Handle(
        GetCombinationRequirementsQuery request,
        CancellationToken cancellationToken)
    {
        var service = await _serviceRepository.GetByIdAsync(request.ServiceId, cancellationToken);
        if (service == null)
        {
            return ApiResponse<CombinationRequirementsResultDto>.Fail($"Service '{request.ServiceId}' was not found.");
        }

        var primaryVariant = await _serviceRepository.GetVariantByIdAsync(request.PrimaryVariantId, cancellationToken);
        if (primaryVariant == null || primaryVariant.ServiceId != service.Id)
        {
            return ApiResponse<CombinationRequirementsResultDto>.Fail("The specified primary service variant is invalid for this service.");
        }

        ServiceVariant? secondaryVariant = null;
        if (request.SecondaryVariantId.HasValue && request.SecondaryVariantId.Value != Guid.Empty)
        {
            secondaryVariant = await _serviceRepository.GetVariantByIdAsync(request.SecondaryVariantId.Value, cancellationToken);
        }
        else if (request.IncludeModification && primaryVariant.Type != ServiceVariantType.Modification)
        {
            secondaryVariant = service.ServiceVariants?
                .FirstOrDefault(v => !v.IsDeleted && v.Type == ServiceVariantType.Modification);
        }

        var validation = CombinationApplicationPolicyHelper.ValidateCombination(
            service,
            primaryVariant,
            secondaryVariant,
            request.IncludeModification,
            request.IncludeDuplicate);

        if (!validation.IsValid)
        {
            return ApiResponse<CombinationRequirementsResultDto>.Fail(validation.ErrorMessage ?? "Invalid combination.");
        }

        var normalized = CombinationApplicationPolicyHelper.NormalizeCombination(
            primaryVariant,
            secondaryVariant,
            request.IncludeModification,
            request.IncludeDuplicate);

        var hiddenRequirementIds = new HashSet<Guid>();
        if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty && _regionalConfigurationService != null)
        {
            var visibility = await _regionalConfigurationService.GetServiceVisibilityAsync(request.TenantId.Value, cancellationToken);
            hiddenRequirementIds = visibility.HiddenRequirementIds.ToHashSet();
        }

        var primaryId = normalized.PrimaryServiceVariantId ?? primaryVariant.Id;
        var primaryReqs = await _variantRequirementRepository.GetByServiceVariantIdAsync(primaryId, cancellationToken);

        var secondaryReqs = normalized.SecondaryServiceVariantId.HasValue
            ? await _variantRequirementRepository.GetByServiceVariantIdAsync(normalized.SecondaryServiceVariantId.Value, cancellationToken)
            : new List<ServiceVariantRequirement>();

        var merged = new List<CombinationRequirementItemDto>();
        var seenByReqId = new HashSet<Guid>();
        var seenByName = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void MergeRange(IEnumerable<ServiceVariantRequirement> source, string sourceAction)
        {
            foreach (var svr in source.OrderBy(x => x.CreatedAt))
            {
                if (svr.Requirement == null) continue;
                if (hiddenRequirementIds.Contains(svr.Id) || hiddenRequirementIds.Contains(svr.RequirementId)) continue;

                var normalizedName = (svr.Requirement.Name ?? string.Empty).Trim();
                if (seenByReqId.Contains(svr.RequirementId) ||
                    (!string.IsNullOrEmpty(normalizedName) && seenByName.Contains(normalizedName)))
                {
                    // If already present as optional but required in the other variant, upgrade to required
                    var existing = merged.FirstOrDefault(m =>
                        m.RequirementId == svr.RequirementId ||
                        (!string.IsNullOrEmpty(normalizedName) && string.Equals(m.Requirement.Name, normalizedName, StringComparison.OrdinalIgnoreCase)));
                    if (existing != null && svr.IsRequired && !existing.SubstitutedByAffidavitOfLoss)
                    {
                        existing.IsRequired = true;
                    }
                    continue;
                }

                var isSubstituted = normalized.IncludeDuplicate
                    && CombinationApplicationPolicyHelper.IsSubstitutedByAffidavitOfLoss(normalizedName);

                seenByReqId.Add(svr.RequirementId);
                if (!string.IsNullOrEmpty(normalizedName))
                {
                    seenByName.Add(normalizedName);
                }

                merged.Add(new CombinationRequirementItemDto
                {
                    Id = svr.Id,
                    RequirementId = svr.RequirementId,
                    ServiceVariantRequirementId = svr.Id,
                    ServiceVariantId = svr.ServiceVariantId,
                    ServiceVariantType = svr.ServiceVariant?.Type.ToString(),
                    SourceAction = sourceAction,
                    IsRequired = isSubstituted ? false : svr.IsRequired,
                    SubstitutedByAffidavitOfLoss = isSubstituted,
                    SubstitutionNote = isSubstituted
                        ? "Waived / optional because a Notarized Affidavit of Loss is submitted for Duplicate replacement."
                        : null,
                    Requirement = new RequirementDto
                    {
                        Id = svr.Requirement.Id,
                        Name = svr.Requirement.Name ?? string.Empty,
                        Description = svr.Requirement.Description
                    }
                });
            }
        }

        MergeRange(primaryReqs, normalized.PrimaryVariantType?.ToString() ?? "Primary");
        MergeRange(secondaryReqs, normalized.SecondaryVariantType?.ToString() ?? "Modification");

        if (normalized.IncludeDuplicate)
        {
            var hasAffidavitAlready = merged.Any(m =>
                !string.IsNullOrWhiteSpace(m.Requirement.Name) &&
                m.Requirement.Name.Contains("Affidavit of Loss", StringComparison.OrdinalIgnoreCase));

            if (!hasAffidavitAlready)
            {
                var catalogRequirements = await _requirementRepository.GetRequirementsAsync(cancellationToken);
                var affidavitMaster = catalogRequirements.FirstOrDefault(r =>
                        !r.IsDeleted &&
                        !string.IsNullOrWhiteSpace(r.Name) &&
                        r.Name.Contains("Affidavit of Loss", StringComparison.OrdinalIgnoreCase))
                    ?? catalogRequirements.FirstOrDefault(r =>
                        !r.IsDeleted &&
                        !string.IsNullOrWhiteSpace(r.Name) &&
                        r.Name.Contains("Affidavit", StringComparison.OrdinalIgnoreCase));

                if (affidavitMaster != null)
                {
                    merged.Add(new CombinationRequirementItemDto
                    {
                        Id = affidavitMaster.Id,
                        RequirementId = affidavitMaster.Id,
                        ServiceVariantRequirementId = null,
                        ServiceVariantId = primaryId,
                        ServiceVariantType = "Duplicate",
                        SourceAction = "Duplicate",
                        IsRequired = true,
                        SubstitutedByAffidavitOfLoss = false,
                        Requirement = new RequirementDto
                        {
                            Id = affidavitMaster.Id,
                            Name = affidavitMaster.Name,
                            Description = string.IsNullOrWhiteSpace(affidavitMaster.Description)
                                ? "Duly notarized Affidavit of Loss stating the circumstances of loss or mutilation of the previous license/certificate."
                                : affidavitMaster.Description
                        }
                    });
                }
            }
        }

        var result = new CombinationRequirementsResultDto
        {
            ServiceId = service.Id,
            PrimaryVariantId = primaryId,
            SecondaryVariantId = normalized.SecondaryServiceVariantId,
            IncludeModification = normalized.IncludeModification,
            IncludeDuplicate = normalized.IncludeDuplicate,
            CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
                normalized.PrimaryVariantType,
                normalized.IncludeModification,
                normalized.IncludeDuplicate,
                primaryVariant.Description),
            ArtaProcessingTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
                service.ServiceCategory?.Type,
                service.Code,
                service.Name,
                normalized.PrimaryVariantType,
                normalized.IncludeModification,
                normalized.IncludeDuplicate),
            Requirements = merged
        };

        return ApiResponse<CombinationRequirementsResultDto>.Success(result);
    }
}

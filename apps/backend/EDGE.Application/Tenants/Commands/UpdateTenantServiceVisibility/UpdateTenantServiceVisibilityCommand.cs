using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Tenants.Commands.UpdateTenantServiceVisibility;

public record UpdateTenantServiceVisibilityCommand(
    Guid TenantId,
    List<Guid> HiddenServiceIds,
    List<Guid> HiddenVariantIds,
    List<Guid> HiddenRequirementIds,
    List<Guid> HiddenNoteIds
) : IRequest<ApiResponse<ServicePrerequisiteVisibilityDto>>;

public class UpdateTenantServiceVisibilityCommandValidator
    : AbstractValidator<UpdateTenantServiceVisibilityCommand>
{
    public UpdateTenantServiceVisibilityCommandValidator()
    {
        RuleFor(x => x.TenantId)
            .NotEmpty()
            .WithMessage("TenantId is required.");

        RuleFor(x => x.HiddenServiceIds)
            .NotNull()
            .WithMessage("HiddenServiceIds list cannot be null.");

        RuleForEach(x => x.HiddenServiceIds)
            .NotEmpty()
            .WithMessage("HiddenServiceIds cannot contain an empty GUID.");

        RuleFor(x => x.HiddenVariantIds)
            .NotNull()
            .WithMessage("HiddenVariantIds list cannot be null.");

        RuleForEach(x => x.HiddenVariantIds)
            .NotEmpty()
            .WithMessage("HiddenVariantIds cannot contain an empty GUID.");

        RuleFor(x => x.HiddenRequirementIds)
            .NotNull()
            .WithMessage("HiddenRequirementIds list cannot be null.");

        RuleForEach(x => x.HiddenRequirementIds)
            .NotEmpty()
            .WithMessage("HiddenRequirementIds cannot contain an empty GUID.");

        RuleFor(x => x.HiddenNoteIds)
            .NotNull()
            .WithMessage("HiddenNoteIds list cannot be null.");

        RuleForEach(x => x.HiddenNoteIds)
            .NotEmpty()
            .WithMessage("HiddenNoteIds cannot contain an empty GUID.");
    }
}

public class UpdateTenantServiceVisibilityCommandHandler
    : IRequestHandler<UpdateTenantServiceVisibilityCommand, ApiResponse<ServicePrerequisiteVisibilityDto>>
{
    private readonly IRegionalConfigurationService _regionalConfigService;
    private readonly ITenantRepository _tenantRepository;

    public UpdateTenantServiceVisibilityCommandHandler(
        IRegionalConfigurationService regionalConfigService,
        ITenantRepository tenantRepository)
    {
        _regionalConfigService = regionalConfigService;
        _tenantRepository = tenantRepository;
    }

    public async Task<ApiResponse<ServicePrerequisiteVisibilityDto>> Handle(
        UpdateTenantServiceVisibilityCommand request,
        CancellationToken cancellationToken)
    {
        var tenant = await _tenantRepository.GetByIdAsync(request.TenantId, cancellationToken);
        if (tenant == null || tenant.IsDeleted)
        {
            return ApiResponse<ServicePrerequisiteVisibilityDto>.Fail(
                $"Regional office tenant '{request.TenantId}' was not found.");
        }

        var updated = await _regionalConfigService.UpdateServiceVisibilityAsync(
            request.TenantId,
            new ServicePrerequisiteVisibilityDto
            {
                HiddenServiceIds = request.HiddenServiceIds,
                HiddenVariantIds = request.HiddenVariantIds,
                HiddenRequirementIds = request.HiddenRequirementIds,
                HiddenNoteIds = request.HiddenNoteIds
            },
            cancellationToken);

        return ApiResponse<ServicePrerequisiteVisibilityDto>.Success(
            updated,
            "Service & prerequisite client visibility configuration saved successfully.");
    }
}

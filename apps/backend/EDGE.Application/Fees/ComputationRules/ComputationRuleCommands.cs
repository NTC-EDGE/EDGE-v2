using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.Calculations;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Fees.ComputationRules;

public record CreateComputationRuleCommand(
    Guid ServiceVariantId,
    Guid? FormId,
    string RuleName,
    string? Description,
    int Priority,
    string RuleMode,
    string ConditionsJson,
    string FormulaExpression,
    string FeeRatesJson,
    bool ApplyLateRenewalSurcharge,
    bool ApplySpectrumUserFee,
    bool IsActive
) : IRequest<ApiResponse<ServiceVariantComputationRuleDto>>;

public class CreateComputationRuleCommandValidator : AbstractValidator<CreateComputationRuleCommand>
{
    public CreateComputationRuleCommandValidator()
    {
        RuleFor(x => x.ServiceVariantId).NotEmpty();
        RuleFor(x => x.RuleName).NotEmpty().MaximumLength(250);
        RuleFor(x => x.Description).MaximumLength(1000);
        RuleFor(x => x.Priority).InclusiveBetween(0, 10000);
        RuleFor(x => x.RuleMode)
            .NotEmpty()
            .Must(m => string.Equals(m, "Primary", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(m, "Addon", StringComparison.OrdinalIgnoreCase))
            .WithMessage("RuleMode must be either 'Primary' or 'Addon'.");
        RuleFor(x => x.FormulaExpression).NotEmpty().MaximumLength(500);
        RuleFor(x => x.ConditionsJson)
            .NotEmpty()
            .Must(IsValidJsonObject)
            .WithMessage("ConditionsJson must be a valid JSON object.");
        RuleFor(x => x.FeeRatesJson)
            .NotEmpty()
            .Must(IsValidFeeRatesJson)
            .WithMessage("FeeRatesJson must be a valid JSON object of fee codes to non-negative numeric rates.");
    }

    internal static bool IsValidJsonObject(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return false;
        try
        {
            using var doc = JsonDocument.Parse(json);
            return doc.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch
        {
            return false;
        }
    }

    internal static bool IsValidFeeRatesJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return false;
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return false;
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (prop.Value.ValueKind == JsonValueKind.Number)
                {
                    if (!prop.Value.TryGetDecimal(out var d) || d < 0m) return false;
                }
                else
                {
                    return false;
                }
            }
            return true;
        }
        catch
        {
            return false;
        }
    }
}

public class CreateComputationRuleCommandHandler
    : IRequestHandler<CreateComputationRuleCommand, ApiResponse<ServiceVariantComputationRuleDto>>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IServiceVariantRepository _variantRepo;
    private readonly IUnitOfWork _unitOfWork;

    public CreateComputationRuleCommandHandler(
        IServiceVariantComputationRuleRepository ruleRepo,
        IServiceVariantRepository variantRepo,
        IUnitOfWork unitOfWork)
    {
        _ruleRepo = ruleRepo;
        _variantRepo = variantRepo;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<ServiceVariantComputationRuleDto>> Handle(
        CreateComputationRuleCommand request,
        CancellationToken cancellationToken)
    {
        var variant = await _variantRepo.GetByIdAsync(request.ServiceVariantId, cancellationToken);
        if (variant == null)
        {
            return ApiResponse<ServiceVariantComputationRuleDto>.NotFound("Service variant not found.");
        }

        var entity = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = request.ServiceVariantId,
            FormId = request.FormId,
            RuleName = request.RuleName.Trim(),
            Description = request.Description?.Trim(),
            Priority = request.Priority,
            RuleMode = string.Equals(request.RuleMode, "Addon", StringComparison.OrdinalIgnoreCase) ? "Addon" : "Primary",
            ConditionsJson = request.ConditionsJson.Trim(),
            FormulaExpression = request.FormulaExpression.Trim(),
            FeeRatesJson = request.FeeRatesJson.Trim(),
            ApplyLateRenewalSurcharge = request.ApplyLateRenewalSurcharge,
            ApplySpectrumUserFee = request.ApplySpectrumUserFee,
            IsActive = request.IsActive,
            IsSystemSeeded = false
        };

        await _ruleRepo.AddAsync(entity, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return ApiResponse<ServiceVariantComputationRuleDto>.Success(ServiceVariantComputationRuleDto.FromEntity(entity));
    }
}

public record UpdateComputationRuleCommand(
    Guid Id,
    Guid? FormId,
    string RuleName,
    string? Description,
    int Priority,
    string RuleMode,
    string ConditionsJson,
    string FormulaExpression,
    string FeeRatesJson,
    bool ApplyLateRenewalSurcharge,
    bool ApplySpectrumUserFee,
    bool IsActive
) : IRequest<ApiResponse<ServiceVariantComputationRuleDto>>;

public class UpdateComputationRuleCommandValidator : AbstractValidator<UpdateComputationRuleCommand>
{
    public UpdateComputationRuleCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
        RuleFor(x => x.RuleName).NotEmpty().MaximumLength(250);
        RuleFor(x => x.Description).MaximumLength(1000);
        RuleFor(x => x.Priority).InclusiveBetween(0, 10000);
        RuleFor(x => x.RuleMode)
            .NotEmpty()
            .Must(m => string.Equals(m, "Primary", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(m, "Addon", StringComparison.OrdinalIgnoreCase))
            .WithMessage("RuleMode must be either 'Primary' or 'Addon'.");
        RuleFor(x => x.FormulaExpression).NotEmpty().MaximumLength(500);
        RuleFor(x => x.ConditionsJson)
            .NotEmpty()
            .Must(CreateComputationRuleCommandValidator.IsValidJsonObject)
            .WithMessage("ConditionsJson must be a valid JSON object.");
        RuleFor(x => x.FeeRatesJson)
            .NotEmpty()
            .Must(CreateComputationRuleCommandValidator.IsValidFeeRatesJson)
            .WithMessage("FeeRatesJson must be a valid JSON object of fee codes to non-negative numeric rates.");
    }
}

public class UpdateComputationRuleCommandHandler
    : IRequestHandler<UpdateComputationRuleCommand, ApiResponse<ServiceVariantComputationRuleDto>>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IUnitOfWork _unitOfWork;

    public UpdateComputationRuleCommandHandler(
        IServiceVariantComputationRuleRepository ruleRepo,
        IUnitOfWork unitOfWork)
    {
        _ruleRepo = ruleRepo;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<ServiceVariantComputationRuleDto>> Handle(
        UpdateComputationRuleCommand request,
        CancellationToken cancellationToken)
    {
        var existing = await _ruleRepo.GetByIdAsync(request.Id, cancellationToken);
        if (existing == null)
        {
            return ApiResponse<ServiceVariantComputationRuleDto>.NotFound("Computation rule not found.");
        }

        existing.FormId = request.FormId;
        existing.RuleName = request.RuleName.Trim();
        existing.Description = request.Description?.Trim();
        existing.Priority = request.Priority;
        existing.RuleMode = string.Equals(request.RuleMode, "Addon", StringComparison.OrdinalIgnoreCase) ? "Addon" : "Primary";
        existing.ConditionsJson = request.ConditionsJson.Trim();
        existing.FormulaExpression = request.FormulaExpression.Trim();
        existing.FeeRatesJson = request.FeeRatesJson.Trim();
        existing.ApplyLateRenewalSurcharge = request.ApplyLateRenewalSurcharge;
        existing.ApplySpectrumUserFee = request.ApplySpectrumUserFee;
        existing.IsActive = request.IsActive;

        _ruleRepo.Update(existing);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return ApiResponse<ServiceVariantComputationRuleDto>.Success(ServiceVariantComputationRuleDto.FromEntity(existing));
    }
}

public record DeleteComputationRuleCommand(Guid Id) : IRequest<bool>;

public class DeleteComputationRuleCommandValidator : AbstractValidator<DeleteComputationRuleCommand>
{
    public DeleteComputationRuleCommandValidator()
    {
        RuleFor(x => x.Id).NotEmpty();
    }
}

public class DeleteComputationRuleCommandHandler : IRequestHandler<DeleteComputationRuleCommand, bool>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IUnitOfWork _unitOfWork;

    public DeleteComputationRuleCommandHandler(
        IServiceVariantComputationRuleRepository ruleRepo,
        IUnitOfWork unitOfWork)
    {
        _ruleRepo = ruleRepo;
        _unitOfWork = unitOfWork;
    }

    public async Task<bool> Handle(DeleteComputationRuleCommand request, CancellationToken cancellationToken)
    {
        var existing = await _ruleRepo.GetByIdAsync(request.Id, cancellationToken);
        if (existing == null) return false;

        _ruleRepo.Delete(existing);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return true;
    }
}

public record SyncVariantComputationRulesCommand(Guid ServiceVariantId)
    : IRequest<ApiResponse<FormRuleSyncStatusDto>>;

public class SyncVariantComputationRulesCommandValidator : AbstractValidator<SyncVariantComputationRulesCommand>
{
    public SyncVariantComputationRulesCommandValidator()
    {
        RuleFor(x => x.ServiceVariantId).NotEmpty();
    }
}

public class SyncVariantComputationRulesCommandHandler
    : IRequestHandler<SyncVariantComputationRulesCommand, ApiResponse<FormRuleSyncStatusDto>>
{
    private readonly IComputationRuleFormSyncService _syncService;

    public SyncVariantComputationRulesCommandHandler(IComputationRuleFormSyncService syncService)
    {
        _syncService = syncService;
    }

    public async Task<ApiResponse<FormRuleSyncStatusDto>> Handle(
        SyncVariantComputationRulesCommand request,
        CancellationToken cancellationToken)
    {
        var status = await _syncService.SyncVariantRulesAsync(request.ServiceVariantId, cancellationToken);
        return status != null
            ? ApiResponse<FormRuleSyncStatusDto>.Success(status)
            : ApiResponse<FormRuleSyncStatusDto>.NotFound("Service variant not found.");
    }
}

public record SimulateVariantComputationCommand(
    Guid ServiceVariantId,
    string? Element = null,
    string? StationClassCode = null,
    decimal? PowerWatts = null,
    string? PowerTier = null,
    string? OperationMode = null,
    string? TransmissionMode = null,
    string? AmateurClass = null,
    string? ModificationScope = null,
    int? ValidityYears = null,
    int? NoOfUnits = null,
    int? NoOfChannels = null,
    int? NoOfCopies = null,
    decimal? BandwidthKHz = null,
    string? SpectrumAreaTier = null,
    string? FrequencyBand = null,
    decimal? OverrideAnnualSufRate = null,
    DateTime? ExpirationDate = null,
    bool IncludeAmateurRocCoCollection = false,
    Dictionary<string, string>? FieldValuesById = null,
    Dictionary<string, string>? FieldValuesByKey = null,
    string? ApplicantType = null,
    bool IncludeModification = false,
    bool IncludeDuplicate = false
) : IRequest<ApiResponse<FeeCalculationResultDto>>;

public class SimulateVariantComputationCommandValidator : AbstractValidator<SimulateVariantComputationCommand>
{
    public SimulateVariantComputationCommandValidator()
    {
        RuleFor(x => x.ServiceVariantId).NotEmpty();
        RuleFor(x => x.ValidityYears).InclusiveBetween(0, 20).When(x => x.ValidityYears.HasValue);
        RuleFor(x => x.NoOfUnits).InclusiveBetween(1, 10000).When(x => x.NoOfUnits.HasValue);
        RuleFor(x => x.NoOfChannels).InclusiveBetween(1, 10000).When(x => x.NoOfChannels.HasValue);
        RuleFor(x => x.NoOfCopies).InclusiveBetween(1, 10000).When(x => x.NoOfCopies.HasValue);
        RuleFor(x => x.PowerWatts).GreaterThan(0m).When(x => x.PowerWatts.HasValue);
        RuleFor(x => x.BandwidthKHz).GreaterThan(0m).When(x => x.BandwidthKHz.HasValue);
    }
}

public class SimulateVariantComputationCommandHandler
    : IRequestHandler<SimulateVariantComputationCommand, ApiResponse<FeeCalculationResultDto>>
{
    private readonly IFeeCalculationEngine _engine;
    private readonly IServiceVariantRepository _variantRepo;
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IServiceVariantFeeRepository _variantFeeRepo;
    private readonly IServiceVariantElementFeeRepository _elementFeeRepo;
    private readonly IServiceVariantFormulaRepository _formulaRepo;
    private readonly IFormRepository _formRepo;
    private readonly IApplicationFeeComputationService? _applicationFeeComputationService;

    public SimulateVariantComputationCommandHandler(
        IFeeCalculationEngine engine,
        IServiceVariantRepository variantRepo,
        IServiceVariantComputationRuleRepository ruleRepo,
        IServiceVariantFeeRepository variantFeeRepo,
        IServiceVariantElementFeeRepository elementFeeRepo,
        IServiceVariantFormulaRepository formulaRepo,
        IFormRepository formRepo,
        IApplicationFeeComputationService? applicationFeeComputationService = null)
    {
        _engine = engine;
        _variantRepo = variantRepo;
        _ruleRepo = ruleRepo;
        _variantFeeRepo = variantFeeRepo;
        _elementFeeRepo = elementFeeRepo;
        _formulaRepo = formulaRepo;
        _formRepo = formRepo;
        _applicationFeeComputationService = applicationFeeComputationService;
    }

    public async Task<ApiResponse<FeeCalculationResultDto>> Handle(
        SimulateVariantComputationCommand request,
        CancellationToken cancellationToken)
    {
        var variant = await _variantRepo.GetByIdAsync(request.ServiceVariantId, cancellationToken);
        if (variant == null)
        {
            return ApiResponse<FeeCalculationResultDto>.NotFound("Service variant not found.");
        }

        var activeForm = variant.ServiceId != Guid.Empty
            ? await _formRepo.GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken)
            : null;

        var hasManualTechnicalSignals =
            !string.IsNullOrWhiteSpace(request.StationClassCode) ||
            request.PowerWatts.HasValue ||
            !string.IsNullOrWhiteSpace(request.PowerTier) ||
            !string.IsNullOrWhiteSpace(request.OperationMode) ||
            !string.IsNullOrWhiteSpace(request.TransmissionMode) ||
            !string.IsNullOrWhiteSpace(request.AmateurClass) ||
            !string.IsNullOrWhiteSpace(request.ModificationScope);

        // Client-Parity Pipeline: when IApplicationFeeComputationService is available and no manual technical signal
        // overrides are forced, run the EXACT same extraction + branch-pruning + multi-particular + rule pipeline
        // that real Client applications use for SOA generation.
        if (_applicationFeeComputationService != null && !hasManualTechnicalSignals)
        {
            var (simApp, simApplicant, ignoredHiddenLabels) = BuildSimulatedApplication(variant, activeForm, request);

            var extractOverrides = new ApplicationFeeExtractOverrides(
                ValidityYears: request.ValidityYears,
                NoOfUnits: request.NoOfUnits,
                ExpirationDate: request.ExpirationDate,
                NoOfCopies: request.NoOfCopies,
                NoOfChannels: request.NoOfChannels,
                BandwidthKHz: request.BandwidthKHz,
                SpectrumAreaTier: request.SpectrumAreaTier,
                FrequencyBand: request.FrequencyBand,
                OverrideAnnualSufRate: request.OverrideAnnualSufRate,
                IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
                Element: request.Element
            );

            var outcome = await _applicationFeeComputationService.ComputeForApplicationAsync(
                app: simApp,
                targetApplicantId: simApplicant.Id,
                overrides: extractOverrides,
                asOfDate: DateTime.UtcNow,
                cancellationToken: cancellationToken);

            var multiCount = outcome.Result.LineItems
                .Select(li => li.ParticularColumnIndex)
                .Distinct()
                .Count();
            var safeMultiCount = Math.Max(1, multiCount);
            var totalSheets = Math.Max(1, (int)Math.Ceiling(safeMultiCount / 3.0));

            var enriched = outcome.Result with
            {
                IgnoredHiddenFieldLabels = ignoredHiddenLabels.Count > 0 ? ignoredHiddenLabels : null,
                MultiParticularCount = safeMultiCount,
                TotalSoaSheets = totalSheets
            };

            return ApiResponse<FeeCalculationResultDto>.Success(enriched);
        }

        var rules = await _ruleRepo.GetByServiceVariantIdAsync(variant.Id, activeOnly: true, cancellationToken);
        var variantFees = await _variantFeeRepo.GetByServiceVariantIdAsync(variant.Id, cancellationToken);
        var elementFees = await _elementFeeRepo.GetByServiceVariantIdAsync(variant.Id, cancellationToken);
        var variantFormula = await _formulaRepo.GetByServiceVariantIdAsync(variant.Id, cancellationToken);

        var resolvedPowerTier = !string.IsNullOrWhiteSpace(request.PowerTier)
            ? request.PowerTier.Trim()
            : (request.PowerWatts.HasValue
                ? (request.PowerWatts.Value <= 25m ? "Low" : (request.PowerWatts.Value <= 100m ? "Medium" : "High"))
                : null);

        var techCtx = new ExtractedTechnicalContext(
            StationClassCode: ApplicationFeeInputExtractor.NormalizeStationClassCode(request.StationClassCode),
            PowerWatts: request.PowerWatts,
            PowerTier: resolvedPowerTier,
            OperationMode: request.OperationMode?.Trim(),
            TransmissionMode: request.TransmissionMode?.Trim(),
            AmateurClass: request.AmateurClass?.Trim(),
            ModificationScope: !string.IsNullOrWhiteSpace(request.ModificationScope)
                ? ApplicationFeeInputExtractor.NormalizeModificationScope(request.ModificationScope)
                : null,
            RawFieldValuesById: request.FieldValuesById,
            RawFieldValuesByKey: request.FieldValuesByKey
        );

        var activity = variant.Service?.ServiceCategory?.Name ?? variant.Service?.Name ?? "Licenses";
        var appType = variant.Description ?? variant.Type.ToString();
        var isRenewal = variant.Type == ServiceVariantType.Renewal || appType.Contains("RENEWAL", StringComparison.OrdinalIgnoreCase);

        var calcReq = new FeeCalculationRequest(
            Activity: activity,
            ApplicationType: appType,
            Element: request.Element,
            ValidityYears: request.ValidityYears ?? 1,
            NoOfUnits: request.NoOfUnits ?? 1,
            ExpirationDate: request.ExpirationDate,
            NoOfCopies: request.NoOfCopies ?? 1,
            NoOfChannels: request.NoOfChannels ?? 1,
            AsOfDate: DateTime.UtcNow,
            Category: variant.Service?.ServiceCategory?.Type,
            ServiceId: variant.ServiceId,
            ServiceVariantId: variant.Id,
            VariantFees: variantFees,
            ElementFees: elementFees,
            FormulaExpression: variantFormula?.FormulaExpression,
            ApplyLateRenewalSurcharge: isRenewal || (variantFormula?.ApplyLateRenewalSurcharge ?? false),
            ServiceCode: variant.Service?.Code,
            ServiceName: variant.Service?.Name,
            ServiceVariantName: appType,
            BandwidthKHz: request.BandwidthKHz,
            SpectrumAreaTier: request.SpectrumAreaTier,
            FrequencyBand: request.FrequencyBand,
            OverrideAnnualSufRate: request.OverrideAnnualSufRate,
            IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
            TechnicalContext: techCtx,
            ComputationRules: rules,
            ActiveFormId: activeForm?.Id
        );

        var result = _engine.Calculate(calcReq);
        return ApiResponse<FeeCalculationResultDto>.Success(result);
    }

    private static (Domain.Entities.Application App, Applicant Applicant, List<string> IgnoredHiddenLabels) BuildSimulatedApplication(
        ServiceVariant variant,
        Form? activeForm,
        SimulateVariantComputationCommand request)
    {
        var fieldLookup = new Dictionary<Guid, Field>();
        var fieldLabelLookup = new Dictionary<Guid, string>();
        if (activeForm?.Sections != null)
        {
            foreach (var sec in activeForm.Sections.Where(s => !s.IsDeleted))
            {
                if (sec.SectionFields == null) continue;
                foreach (var sf in sec.SectionFields)
                {
                    if (sf.Field != null)
                    {
                        fieldLookup[sf.FieldId] = sf.Field;
                        var projected = EDGE.Application.Forms.Dtos.FormFieldDto.FromSectionField(sf, variant, activeForm.Id);
                        fieldLabelLookup[sf.FieldId] = !string.IsNullOrWhiteSpace(projected.Label)
                            ? projected.Label
                            : sf.Field.Label;
                    }
                }
            }
        }

        var applicantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var submissionId = Guid.NewGuid();

        var fieldValues = new List<FormFieldValue>();
        if (request.FieldValuesById != null)
        {
            foreach (var (rawKey, rawVal) in request.FieldValuesById)
            {
                if (string.IsNullOrWhiteSpace(rawVal)) continue;
                if (!Guid.TryParse(rawKey, out var fid)) continue;
                fieldLookup.TryGetValue(fid, out var fieldEntity);
                fieldValues.Add(new FormFieldValue
                {
                    Id = Guid.NewGuid(),
                    FormSubmissionId = submissionId,
                    FieldId = fid,
                    Field = fieldEntity ?? new Field { Id = fid, Label = rawKey, FieldType = "text" },
                    Value = rawVal
                });
            }
        }

        if (request.FieldValuesByKey != null)
        {
            var fieldByKeyLookup = fieldLookup.Values
                .Where(f => !string.IsNullOrWhiteSpace(f.FieldKey))
                .GroupBy(f => f.FieldKey.Trim(), StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            foreach (var (rawKey, rawVal) in request.FieldValuesByKey)
            {
                if (string.IsNullOrWhiteSpace(rawVal) || string.IsNullOrWhiteSpace(rawKey)) continue;
                var matchedField = fieldByKeyLookup.TryGetValue(rawKey.Trim(), out var byFieldKey) ? byFieldKey : null;
                // Avoid duplicating entries already matched by ID, FieldKey, or Label
                var alreadyPresent = fieldValues.Any(fv =>
                    (matchedField != null && fv.FieldId == matchedField.Id) ||
                    (fv.Field != null && (
                        string.Equals(fv.Field.FieldKey, rawKey, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(fv.Field.Label, rawKey, StringComparison.OrdinalIgnoreCase))));
                if (alreadyPresent) continue;

                fieldValues.Add(new FormFieldValue
                {
                    Id = Guid.NewGuid(),
                    FormSubmissionId = submissionId,
                    FieldId = matchedField?.Id ?? Guid.Empty,
                    Field = matchedField ?? new Field { Id = Guid.Empty, FieldKey = rawKey, Label = rawKey, FieldType = "text" },
                    Value = rawVal
                });
            }
        }

        // Compute hidden fields ignored due to Form Builder conditional branching
        var ignoredHiddenLabels = new List<string>();
        if (activeForm != null && fieldValues.Count > 0)
        {
            var visibleIds = FormConditionRuntimeEvaluator.ResolveVisibleFieldIds(activeForm, variant, fieldValues);
            if (visibleIds != null && visibleIds.Count > 0)
            {
                foreach (var fv in fieldValues)
                {
                    if (fv.FieldId != Guid.Empty && !visibleIds.Contains(fv.FieldId))
                    {
                        var label = fieldLabelLookup.TryGetValue(fv.FieldId, out var lbl)
                            ? lbl
                            : (fv.Field?.Label ?? fv.FieldId.ToString());
                        if (!ignoredHiddenLabels.Contains(label, StringComparer.OrdinalIgnoreCase))
                        {
                            ignoredHiddenLabels.Add(label);
                        }
                    }
                }
            }
        }

        var submission = new FormSubmission
        {
            Id = submissionId,
            ApplicationId = appId,
            ApplicantId = applicantId,
            FormId = activeForm?.Id ?? Guid.Empty,
            Form = activeForm,
            FieldValues = fieldValues
        };

        var applicantType = string.Equals(request.ApplicantType, "company", StringComparison.OrdinalIgnoreCase)
            ? ApplicantType.Company
            : (variant.IsIndividual ? ApplicantType.Individual : ApplicantType.Company);

        var applicant = new Applicant
        {
            Id = applicantId,
            ApplicantType = applicantType,
            ServiceId = variant.ServiceId,
            Service = variant.Service,
            ServiceVariantId = variant.Id,
            ServiceVariant = variant,
            IncludeModification = request.IncludeModification,
            IncludeDuplicate = request.IncludeDuplicate,
            FormSubmission = submission
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicationId = appId,
                    ApplicantId = applicantId,
                    Applicant = applicant,
                    SequenceOrder = 1
                }
            },
            FormSubmissions = new List<FormSubmission> { submission }
        };

        return (app, applicant, ignoredHiddenLabels);
    }
}

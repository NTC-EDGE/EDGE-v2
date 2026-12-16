using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Models;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Fees.Calculations;

namespace EDGE.Application.Applications.Commands.CreateSoa;

public class CreateSoaCommandHandler : IRequestHandler<CreateSoaCommand, ApiResponse<Guid>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IFeeCalculationEngine _calculationEngine;
    private readonly IServiceFeeRepository? _serviceFeeRepository;
    private readonly IServiceVariantFeeRepository? _variantFeeRepository;
    private readonly IServiceVariantElementFeeRepository? _elementFeeRepository;
    private readonly IServiceVariantFormulaRepository? _formulaRepository;
    private readonly INumberingSeriesService? _numberingSeriesService;
    private readonly ISoaNoteRepository? _soaNoteRepository;
    private readonly IFormRepository? _formRepository;
    private readonly IRegionalConfigurationService? _regionalConfigService;
    private readonly IApplicationFeeComputationService _computationService;
    private readonly ITenantContextService? _tenantContextService;

    public CreateSoaCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IFeeCalculationEngine calculationEngine,
        IServiceFeeRepository? serviceFeeRepository = null,
        IServiceVariantFeeRepository? variantFeeRepository = null,
        IServiceVariantElementFeeRepository? elementFeeRepository = null,
        IServiceVariantFormulaRepository? formulaRepository = null,
        INumberingSeriesService? numberingSeriesService = null,
        ISoaNoteRepository? soaNoteRepository = null,
        IFormRepository? formRepository = null,
        IRegionalConfigurationService? regionalConfigService = null,
        IApplicationFeeComputationService? computationService = null,
        ITenantContextService? tenantContextService = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _calculationEngine = calculationEngine;
        _serviceFeeRepository = serviceFeeRepository;
        _variantFeeRepository = variantFeeRepository;
        _elementFeeRepository = elementFeeRepository;
        _formulaRepository = formulaRepository;
        _numberingSeriesService = numberingSeriesService;
        _soaNoteRepository = soaNoteRepository;
        _formRepository = formRepository;
        _regionalConfigService = regionalConfigService;
        _tenantContextService = tenantContextService;
        _computationService = computationService ?? new ApplicationFeeComputationService(
            calculationEngine,
            serviceFeeRepository,
            variantFeeRepository,
            elementFeeRepository,
            formulaRepository,
            formRepository,
            regionalConfigService,
            applicationRepository: repository);
    }

    public async Task<ApiResponse<Guid>> Handle(CreateSoaCommand request, CancellationToken cancellationToken)
    {
        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null) return ApiResponse<Guid>.Fail("Application not found.");

        if (app.Status != ApplicationStatus.Evaluating &&
            app.Status != ApplicationStatus.ReturnedForEvaluation &&
            app.Status != ApplicationStatus.Returned)
        {
            return ApiResponse<Guid>.Fail("Statement of Account (SOA) can only be generated when the application is under active evaluation (Status: Evaluating or Returned for Evaluation). Please start or resume evaluation first.");
        }

        if (app.Status == ApplicationStatus.ReturnedForEvaluation || app.Status == ApplicationStatus.Returned)
        {
            app.Status = ApplicationStatus.Evaluating;
            app.Remarks = "Evaluation resumed. Statement of Account updated.";
            await _repository.UpdateAsync(app, cancellationToken);
        }

        var isPerApplicantMode = request.ApplicantId.HasValue && request.ApplicantId.Value != Guid.Empty;
        var isBulkApplication = app.SubmissionMode == SubmissionMode.Bulk || app.ApplicationApplicants.Count > 1;

        var targetApplicant = request.ApplicantId.HasValue
            ? app.ApplicationApplicants.FirstOrDefault(aa => aa.ApplicantId == request.ApplicantId.Value)?.Applicant
            : app.ApplicationApplicants.FirstOrDefault()?.Applicant;

        static string? BuildFullAddress(ApplicantDetail? detail, CompanyDetail? comp)
        {
            var street = !string.IsNullOrWhiteSpace(detail?.Address) ? detail.Address : comp?.Address;
            var brgy = detail?.Barangay?.Name ?? comp?.Barangay?.Name;
            var muni = detail?.Barangay?.Municipality?.Name ?? comp?.Barangay?.Municipality?.Name;
            var prov = detail?.Barangay?.Municipality?.Province?.Name ?? comp?.Barangay?.Municipality?.Province?.Name;
            var reg = detail?.Barangay?.Municipality?.Province?.Region?.Name ?? comp?.Barangay?.Municipality?.Province?.Region?.Name;
            var zip = detail?.ZipCode;

            var parts = new[] { street, brgy, muni, prov, reg, zip }
                .Where(p => !string.IsNullOrWhiteSpace(p))
                .Select(p => p!.Trim())
                .Distinct()
                .ToList();

            return parts.Count > 0 ? string.Join(", ", parts) : null;
        }

        var applicantFullName = targetApplicant?.ApplicantDetail != null
            ? string.Join(" ", new[]
            {
                targetApplicant.ApplicantDetail.FirstName,
                targetApplicant.ApplicantDetail.MiddleName,
                targetApplicant.ApplicantDetail.LastName,
                targetApplicant.ApplicantDetail.Suffix
            }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim()))
            : null;

        var userFullName = app.User != null
            ? $"{app.User.FirstName} {app.User.LastName}".Trim()
            : null;

        var companyDetail = app.User?.CompanyDetail
            ?? targetApplicant?.CompanyDetail
            ?? targetApplicant?.ApplicantDetail?.CompanyDetail
            ?? app.ApplicationApplicants
                .Select(aa => aa.Applicant?.CompanyDetail ?? aa.Applicant?.ApplicantDetail?.CompanyDetail)
                .FirstOrDefault(cd => cd != null && !string.IsNullOrWhiteSpace(cd.Name));

        string? formCompanyName = null;
        string? formCompanyAddress = null;
        if (companyDetail == null || string.IsNullOrWhiteSpace(companyDetail.Name))
        {
            var allFvs = (app.FormSubmissions ?? Enumerable.Empty<FormSubmission>())
                .SelectMany(fs => fs.FieldValues ?? Enumerable.Empty<FormFieldValue>())
                .Where(fv => fv != null && !string.IsNullOrWhiteSpace(fv.Value))
                .ToList();

            formCompanyName = allFvs.FirstOrDefault(fv =>
            {
                var lbl = (fv.Field?.Label ?? fv.CustomLabel ?? string.Empty).ToLowerInvariant();
                return lbl.Contains("company name") || lbl.Contains("organization name") || lbl.Contains("corporate name") || lbl.Contains("business name") || lbl.Contains("employer");
            })?.Value?.Trim();

            formCompanyAddress = allFvs.FirstOrDefault(fv =>
            {
                var lbl = (fv.Field?.Label ?? fv.CustomLabel ?? string.Empty).ToLowerInvariant();
                return lbl.Contains("company address") || lbl.Contains("business address") || lbl.Contains("office address");
            })?.Value?.Trim();
        }

        var resolvedCompanyName = !string.IsNullOrWhiteSpace(companyDetail?.Name)
            ? companyDetail!.Name.Trim()
            : formCompanyName;

        var resolvedCompanyAddress = BuildFullAddress(null, companyDetail)
            ?? (!string.IsNullOrWhiteSpace(companyDetail?.Address) ? companyDetail!.Address.Trim() : formCompanyAddress);

        var resolvedApplicantAddress = BuildFullAddress(targetApplicant?.ApplicantDetail, null)
            ?? (!string.IsNullOrWhiteSpace(targetApplicant?.ApplicantDetail?.Address) ? targetApplicant!.ApplicantDetail.Address.Trim() : null);

        IssuedToType issuedToType;
        string resolvedIssuedToName;
        string? resolvedIssuedToAddress;

        if (isBulkApplication && !isPerApplicantMode)
        {
            // Bulk Consolidated SOA MUST ALWAYS be issued to the Company (not the individual applicant or representative/recipient)
            issuedToType = IssuedToType.Company;

            var allApplicantPersonalNames = app.ApplicationApplicants
                .Select(aa => aa.Applicant?.ApplicantDetail)
                .Where(ad => ad != null)
                .SelectMany(ad => new[]
                {
                    $"{ad!.FirstName} {ad.LastName}".Trim(),
                    string.Join(" ", new[] { ad.FirstName, ad.MiddleName, ad.LastName, ad.Suffix }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim()))
                })
                .Where(n => !string.IsNullOrWhiteSpace(n))
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            var reqName = request.IssuedToName?.Trim();
            bool reqNameIsPersonalOrRepresentative = string.IsNullOrWhiteSpace(reqName)
                || (!string.IsNullOrWhiteSpace(resolvedCompanyName) &&
                    (allApplicantPersonalNames.Contains(reqName) ||
                     (!string.IsNullOrWhiteSpace(userFullName) && string.Equals(reqName, userFullName, StringComparison.OrdinalIgnoreCase) && !string.Equals(userFullName, resolvedCompanyName, StringComparison.OrdinalIgnoreCase))));

            resolvedIssuedToName = !reqNameIsPersonalOrRepresentative && !string.IsNullOrWhiteSpace(reqName)
                ? reqName!
                : (!string.IsNullOrWhiteSpace(resolvedCompanyName)
                    ? resolvedCompanyName!
                    : (!string.IsNullOrWhiteSpace(reqName)
                        ? reqName!
                        : (!string.IsNullOrWhiteSpace(userFullName)
                            ? userFullName!
                            : (app.ReferenceNumber ?? app.ApplicationNumber ?? "Company"))));

            resolvedIssuedToAddress = !string.IsNullOrWhiteSpace(resolvedCompanyAddress)
                ? resolvedCompanyAddress
                : (!string.IsNullOrWhiteSpace(request.IssuedToAddress)
                    ? request.IssuedToAddress.Trim()
                    : (resolvedApplicantAddress ?? "N/A"));
        }
        else if (isPerApplicantMode)
        {
            // By-Applicant SOA (even when parent application is Bulk) MUST ALWAYS be issued to the Individual Applicant (not the Company)
            issuedToType = IssuedToType.Individual;

            var reqName = request.IssuedToName?.Trim();
            bool reqNameIsCompany = !string.IsNullOrWhiteSpace(reqName) &&
                !string.IsNullOrWhiteSpace(resolvedCompanyName) &&
                string.Equals(reqName, resolvedCompanyName, StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(applicantFullName);

            resolvedIssuedToName = (!string.IsNullOrWhiteSpace(reqName) && !reqNameIsCompany)
                ? reqName!
                : (!string.IsNullOrWhiteSpace(applicantFullName)
                    ? applicantFullName!
                    : (!string.IsNullOrWhiteSpace(reqName)
                        ? reqName!
                        : (app.ReferenceNumber ?? app.ApplicationNumber ?? "Applicant")));

            var reqAddr = request.IssuedToAddress?.Trim();
            bool reqAddrIsCompany = !string.IsNullOrWhiteSpace(reqAddr) &&
                !string.IsNullOrWhiteSpace(resolvedCompanyAddress) &&
                string.Equals(reqAddr, resolvedCompanyAddress, StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(resolvedApplicantAddress);

            resolvedIssuedToAddress = (!string.IsNullOrWhiteSpace(reqAddr) && !reqAddrIsCompany)
                ? reqAddr
                : (!string.IsNullOrWhiteSpace(resolvedApplicantAddress)
                    ? resolvedApplicantAddress
                    : (reqAddr ?? resolvedCompanyAddress));
        }
        else
        {
            if (!string.IsNullOrWhiteSpace(request.IssuedToType))
            {
                if (!Enum.TryParse<IssuedToType>(request.IssuedToType, true, out issuedToType))
                {
                    return ApiResponse<Guid>.Fail("Invalid IssuedToType.");
                }
            }
            else
            {
                issuedToType = targetApplicant?.ApplicantType == ApplicantType.Company ? IssuedToType.Company : IssuedToType.Individual;
            }

            resolvedIssuedToName = !string.IsNullOrWhiteSpace(request.IssuedToName)
                ? request.IssuedToName.Trim()
                : (issuedToType == IssuedToType.Company && !string.IsNullOrWhiteSpace(resolvedCompanyName)
                    ? resolvedCompanyName!
                    : (!string.IsNullOrWhiteSpace(applicantFullName)
                        ? applicantFullName!
                        : (!string.IsNullOrWhiteSpace(resolvedCompanyName)
                            ? resolvedCompanyName!
                            : (!string.IsNullOrWhiteSpace(userFullName)
                                ? userFullName!
                                : (app.ReferenceNumber ?? app.ApplicationNumber ?? "Applicant")))));

            resolvedIssuedToAddress = !string.IsNullOrWhiteSpace(request.IssuedToAddress)
                ? request.IssuedToAddress.Trim()
                : (issuedToType == IssuedToType.Company && !string.IsNullOrWhiteSpace(resolvedCompanyAddress)
                    ? resolvedCompanyAddress
                    : (resolvedApplicantAddress ?? resolvedCompanyAddress ?? app.ApplicationApplicants.Select(aa => aa.Applicant?.ApplicantDetail?.Address ?? aa.Applicant?.CompanyDetail?.Address).FirstOrDefault(a => !string.IsNullOrEmpty(a))));
        }

        if (string.IsNullOrWhiteSpace(resolvedIssuedToName))
        {
            resolvedIssuedToName = issuedToType == IssuedToType.Company ? "Company" : "Applicant";
        }

        var rawDueDate = request.DueDate != default && request.DueDate > DateTime.MinValue
            ? request.DueDate
            : DateTime.UtcNow.AddDays(30);

        var resolvedDueDate = EnsureUtc(rawDueDate);

        var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Evaluator", cancellationToken);
        Guid? validUserId = null;
        if (userContext.UserId.HasValue && await _repository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
        {
            validUserId = userContext.UserId.Value;
        }

        StatementOfAccount? existingSoa;
        Guid? resolvedApplicantId;

        if (isPerApplicantMode)
        {
            resolvedApplicantId = targetApplicant?.Id ?? request.ApplicantId!.Value;

            // Remove any unapproved bulk/consolidated SOA if switching to per-applicant SOA generation
            var staleBulkSoas = app.StatementsOfAccount
                .Where(s => !s.IsDeleted && s.ApplicantId == null && (s.Status == SoaStatus.Pending || s.Status == SoaStatus.Returned))
                .ToList();
            foreach (var stale in staleBulkSoas)
            {
                stale.IsDeleted = true;
            }

            existingSoa = app.StatementsOfAccount
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault(s => !s.IsDeleted && s.ApplicantId == resolvedApplicantId && (s.Status == SoaStatus.Pending || s.Status == SoaStatus.Returned));
        }
        else if (isBulkApplication)
        {
            resolvedApplicantId = null;

            // Remove any unapproved per-applicant SOAs if switching to consolidated bulk SOA generation
            var staleIndividualSoas = app.StatementsOfAccount
                .Where(s => !s.IsDeleted && s.ApplicantId != null && (s.Status == SoaStatus.Pending || s.Status == SoaStatus.Returned))
                .ToList();
            foreach (var stale in staleIndividualSoas)
            {
                stale.IsDeleted = true;
            }

            existingSoa = app.StatementsOfAccount
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault(s => !s.IsDeleted && s.ApplicantId == null && (s.Status == SoaStatus.Pending || s.Status == SoaStatus.Returned));
        }
        else
        {
            resolvedApplicantId = targetApplicant?.Id;
            existingSoa = app.StatementsOfAccount
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault(s => !s.IsDeleted && (s.Status == SoaStatus.Pending || s.Status == SoaStatus.Returned));
        }

        var isExistingSoa = existingSoa != null;
        var isAssessmentOnly = app.Intent == ApplicationIntent.AssessmentOnly;

        string? requestedManualSoaNumber = !isAssessmentOnly && !string.IsNullOrWhiteSpace(request.SoaNumber)
            ? request.SoaNumber.Trim()
            : null;

        if (!isAssessmentOnly && requestedManualSoaNumber != null)
        {
            var isDifferentFromExisting = existingSoa == null ||
                !string.Equals(existingSoa.SoaNumber, requestedManualSoaNumber, StringComparison.OrdinalIgnoreCase);

            if (isDifferentFromExisting)
            {
                if (_regionalConfigService != null)
                {
                    var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
                    if (!regionalConfig.AllowManualSoaNumber)
                    {
                        return ApiResponse<Guid>.Fail("Manual SOA number entry is currently disabled for this regional office. Please ask your Regional Administrator to enable manual SOA numbering in Regional Configuration.");
                    }
                }

                var duplicateSoaExists = await _repository.SoaNumberExistsAsync(app.TenantId, requestedManualSoaNumber, existingSoa?.Id, cancellationToken);
                if (duplicateSoaExists)
                {
                    return ApiResponse<Guid>.Fail($"SOA number '{requestedManualSoaNumber}' is already in use within this regional office.");
                }
            }
        }

        var resolvedNewSoaNumber = isAssessmentOnly
            ? string.Empty
            : (requestedManualSoaNumber
                ?? (_numberingSeriesService != null
                    ? await _numberingSeriesService.GenerateSoaNumberAsync(app.TenantId, cancellationToken)
                    : $"SOA-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}"));

        var soa = existingSoa ?? new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = request.ApplicationId,
            ApplicantId = resolvedApplicantId,
            SoaNumber = resolvedNewSoaNumber,
            Status = SoaStatus.Pending,
            PreparedByUserId = validUserId,
        };

        if (isAssessmentOnly)
        {
            // Applications for Assessment do not receive an official SOA number
            soa.SoaNumber = string.Empty;
        }
        else if (isExistingSoa && requestedManualSoaNumber != null)
        {
            soa.SoaNumber = requestedManualSoaNumber;
        }

        if (isExistingSoa && soa.Status == SoaStatus.Returned)
        {
            soa.Status = SoaStatus.Pending;
        }

        soa.ApplicantId = resolvedApplicantId;
        soa.IssuedToType = issuedToType;
        soa.IssuedToName = resolvedIssuedToName;
        soa.IssuedToAddress = resolvedIssuedToAddress;
        soa.DueDate = resolvedDueDate;
        soa.Remarks = request.Remarks;
        soa.SoaNoteId = request.SoaNoteId;

        if (_soaNoteRepository != null)
        {
            SoaNote? note = null;
            if (soa.SoaNoteId.HasValue && soa.SoaNoteId.Value != Guid.Empty)
            {
                note = await _soaNoteRepository.GetByIdAsync(soa.SoaNoteId.Value, cancellationToken);
            }
            else
            {
                var tenantNotes = await _soaNoteRepository.GetAllAsync(app.TenantId, cancellationToken);
                note = tenantNotes.FirstOrDefault(n => n.Code == "DEFAULT" || (n.Title != null && n.Title.Contains("Default", StringComparison.OrdinalIgnoreCase)))
                       ?? tenantNotes.FirstOrDefault();
                if (note != null)
                {
                    soa.SoaNoteId = note.Id;
                }
            }

            if (note != null && (!isExistingSoa || request.Remarks == null) && string.IsNullOrWhiteSpace(soa.Remarks))
            {
                soa.Remarks = note.Notes;
            }
        }

        var existingLineItems = soa.LineItems.ToList();
        var desiredLineItems = new System.Collections.Generic.List<SoaLineItem>();

        var primaryService = targetApplicant?.Service
            ?? app.ApplicationApplicants.Select(aa => aa.Applicant?.Service).FirstOrDefault(s => s != null);
        var primaryVariant = targetApplicant?.ServiceVariant
            ?? app.ApplicationApplicants.Select(aa => aa.Applicant?.ServiceVariant).FirstOrDefault(v => v != null);

        var activeServiceForm = _formRepository != null && primaryService != null
            ? ((primaryVariant != null
                ? await _formRepository.GetFormByServiceIdAsync(primaryService.Id, primaryVariant.Id, null, cancellationToken)
                : null) ?? await _formRepository.GetFormByServiceIdAsync(primaryService.Id, cancellationToken))
            : null;

        var (asksForYears, resolvedFormYears) = FormBuilderYearsHelper.ResolveFormBuilderYears(
            app: app,
            targetApplicantId: targetApplicant?.Id ?? request.ApplicantId,
            requestedValidityYears: request.ValidityYears,
            category: primaryService?.ServiceCategory?.Type,
            activeServiceForm: activeServiceForm);

        // Enforce System Admin authoritative fee rates for all non-SuperAdmin evaluators/staff.
        // Evaluators may adjust units, validity years, catalog particulars, and expiration date,
        // but NEVER arbitrary FeeRate, Amount, or OverrideAnnualSufRate.
        var enforceSystemAdminFeeRates = _tenantContextService != null
            && !await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);

        var isManualLineItemMode = request.LineItems != null && request.LineItems.Count > 0;
        if (isManualLineItemMode)
        {
            var nowUtc = DateTime.UtcNow;
            // Resolve formula expression so manual line item validation uses the exact same statutory rules
            string? resolvedFormula = null;
            if (_formulaRepository != null && primaryVariant != null)
            {
                var vf = await _formulaRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken);
                resolvedFormula = vf?.FormulaExpression;
            }
            if (string.IsNullOrWhiteSpace(resolvedFormula) && _formulaRepository != null && primaryService != null)
            {
                var sf = await _formulaRepository.GetServiceFormulaAsync(primaryService.Id, cancellationToken);
                resolvedFormula = sf?.FormulaExpression;
            }

            ApplicationFeeComputationOutcome? authoritativeOutcome = null;
            Dictionary<string, decimal>? authoritativeRateByColAndCode = null;
            Dictionary<string, decimal>? authoritativeRateByCode = null;
            Dictionary<string, decimal>? authoritativeRateByName = null;
            List<CalculatedFeeLineItemDto>? authoritativeSurcharges = null;

            if (enforceSystemAdminFeeRates)
            {
                var authOverrides = new ApplicationFeeExtractOverrides(
                    ValidityYears: request.ValidityYears,
                    NoOfUnits: request.NoOfUnits,
                    ExpirationDate: EnsureUtc(request.ExpirationDate),
                    AdditionalServicesCount: request.AdditionalServicesCount,
                    NoOfCopies: request.NoOfCopies,
                    NoOfChannels: request.NoOfChannels,
                    BandwidthKHz: request.BandwidthKHz,
                    SpectrumAreaTier: request.SpectrumAreaTier,
                    FrequencyBand: request.FrequencyBand,
                    OverrideAnnualSufRate: null, // Locked for non-SuperAdmin evaluators
                    IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
                    PaymentStage: request.PaymentStage
                );

                authoritativeOutcome = await _computationService.ComputeForApplicationAsync(
                    app: app,
                    targetApplicantId: isPerApplicantMode ? request.ApplicantId : null,
                    overrides: authOverrides,
                    asOfDate: nowUtc,
                    cancellationToken: cancellationToken);

                authoritativeRateByColAndCode = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);
                authoritativeRateByCode = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);
                authoritativeRateByName = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);
                authoritativeSurcharges = authoritativeOutcome.Result.LineItems.Where(li => li.IsSurcharge).ToList();

                // 1. Seed lookup from authoritative computed fee schedule for this application
                foreach (var calcItem in authoritativeOutcome.Result.LineItems.Where(li => !li.IsSurcharge))
                {
                    var normCode = EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(calcItem.ItemCode, calcItem.Particular);
                    var cIdx = calcItem.ParticularColumnIndex > 0 ? calcItem.ParticularColumnIndex : 1;
                    authoritativeRateByColAndCode[$"{cIdx}::{normCode}"] = calcItem.FeeRate;
                    authoritativeRateByCode[normCode] = calcItem.FeeRate;
                    if (!string.IsNullOrWhiteSpace(calcItem.ItemCode))
                    {
                        authoritativeRateByCode[calcItem.ItemCode.Trim()] = calcItem.FeeRate;
                    }
                    if (!string.IsNullOrWhiteSpace(calcItem.Particular))
                    {
                        authoritativeRateByName[calcItem.Particular.Trim()] = calcItem.FeeRate;
                    }
                }

                // 2. Supplement lookup with System Admin configured catalog fees for this service/variant/element
                if (_elementFeeRepository != null && primaryVariant != null)
                {
                    var elemFees = await _elementFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken);
                    if (elemFees != null)
                    {
                        foreach (var ef in elemFees)
                        {
                            var efName = ef.Fee?.Name?.Trim();
                            var efCode = ef.Fee?.Code?.Trim();
                            if (!string.IsNullOrWhiteSpace(efCode))
                            {
                                authoritativeRateByCode.TryAdd(efCode, ef.Amount);
                                authoritativeRateByCode.TryAdd(EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(efCode, efName), ef.Amount);
                            }
                            if (!string.IsNullOrWhiteSpace(efName))
                            {
                                authoritativeRateByName.TryAdd(efName, ef.Amount);
                            }
                        }
                    }
                }

                if (_variantFeeRepository != null && primaryVariant != null)
                {
                    var varFees = await _variantFeeRepository.GetByServiceVariantIdAsync(primaryVariant.Id, cancellationToken);
                    if (varFees != null)
                    {
                        foreach (var vf in varFees)
                        {
                            var vfName = vf.Fee?.Name?.Trim();
                            var vfCode = vf.Fee?.Code?.Trim();
                            if (!string.IsNullOrWhiteSpace(vfCode))
                            {
                                authoritativeRateByCode.TryAdd(vfCode, vf.Amount);
                                authoritativeRateByCode.TryAdd(EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(vfCode, vfName), vf.Amount);
                            }
                            if (!string.IsNullOrWhiteSpace(vfName))
                            {
                                authoritativeRateByName.TryAdd(vfName, vf.Amount);
                            }
                        }
                    }
                }

                if (_serviceFeeRepository != null && primaryService != null)
                {
                    var svcFees = await _serviceFeeRepository.GetAllAsync(serviceId: primaryService.Id, activeOnly: true, cancellationToken: cancellationToken);
                    if (svcFees != null)
                    {
                        foreach (var sf in svcFees)
                        {
                            var sfName = sf.Fee?.Name?.Trim();
                            var sfCode = sf.Fee?.Code?.Trim();
                            if (!string.IsNullOrWhiteSpace(sfCode))
                            {
                                authoritativeRateByCode.TryAdd(sfCode, sf.Amount);
                                authoritativeRateByCode.TryAdd(EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(sfCode, sfName), sf.Amount);
                            }
                            if (!string.IsNullOrWhiteSpace(sfName))
                            {
                                authoritativeRateByName.TryAdd(sfName, sf.Amount);
                            }
                        }
                    }
                }

                // 3. Statutory fixed rates
                authoritativeRateByCode.TryAdd(EDGE.Domain.Constants.FeeConstants.Codes.Dst, EDGE.Domain.Constants.FeeConstants.Amounts.DocumentaryStampTax);
                authoritativeRateByCode.TryAdd(EDGE.Domain.Constants.FeeConstants.Codes.Duplicate, EDGE.Domain.Constants.FeeConstants.Amounts.DuplicateCopyRate);

                // 4. Preserve already-persisted DB rates on existing SOAs (never client-supplied) so inline remarks/due-date saves never fail on legacy items
                if (isExistingSoa)
                {
                    foreach (var exItem in existingLineItems)
                    {
                        var exNormCode = EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(exItem.ItemCode, exItem.Particular);
                        var exCol = exItem.ParticularColumnIndex > 0 ? exItem.ParticularColumnIndex : 1;
                        authoritativeRateByColAndCode.TryAdd($"{exCol}::{exNormCode}", exItem.FeeRate);
                        if (!string.IsNullOrWhiteSpace(exItem.ItemCode))
                        {
                            authoritativeRateByCode.TryAdd(exItem.ItemCode.Trim(), exItem.FeeRate);
                        }
                        authoritativeRateByCode.TryAdd(exNormCode, exItem.FeeRate);
                        if (!string.IsNullOrWhiteSpace(exItem.Particular))
                        {
                            authoritativeRateByName.TryAdd(exItem.Particular.Trim(), exItem.FeeRate);
                        }
                    }
                }
            }

            var seenParticularKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in request.LineItems!)
            {
                var colIdx = item.ParticularColumnIndex > 0 ? item.ParticularColumnIndex : 1;
                var groupHeader = !string.IsNullOrWhiteSpace(item.ParticularGroupHeader) ? item.ParticularGroupHeader.Trim() : null;
                var resolvedParticular = !string.IsNullOrWhiteSpace(item.Particular) ? item.Particular.Trim() : "Statutory Fee";
                var rawCode = !string.IsNullOrWhiteSpace(item.ItemCode) ? item.ItemCode.Trim() : "FEE";
                var canonicalCode = EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(rawCode, resolvedParticular);
                var isOthers = resolvedParticular.StartsWith("Others", StringComparison.OrdinalIgnoreCase);
                var isSurcharge = canonicalCode.Equals(EDGE.Domain.Constants.FeeConstants.Codes.Surcharge, StringComparison.OrdinalIgnoreCase) ||
                                  canonicalCode.Equals(EDGE.Domain.Constants.FeeConstants.Codes.SurchargeSuf, StringComparison.OrdinalIgnoreCase);
                var baseDedupKey = !isOthers && canonicalCode != "FEE" && !isSurcharge
                    ? canonicalCode
                    : $"{canonicalCode}::{resolvedParticular}";
                var dedupKey = $"col:{colIdx}::{baseDedupKey}";

                if (!seenParticularKeys.Add(dedupKey))
                {
                    continue;
                }

                var isDst = canonicalCode.Equals(EDGE.Domain.Constants.FeeConstants.Codes.Dst, StringComparison.OrdinalIgnoreCase);
                // Preserve Evaluator-entered ValidityYears on year-based or explicitly overridden non-DST/non-surcharge lines
                var itemUsesYears = !isDst &&
                                    !isSurcharge &&
                                    item.ValidityYears > 0 &&
                                    (asksForYears || EDGE.Domain.Constants.FeeConstants.FormulaTokens.FeeUsesYears(resolvedFormula, canonicalCode, resolvedParticular, formExplicitlyAsksForYears: false));
                var valYears = itemUsesYears ? item.ValidityYears : 0;
                var yearMultiplier = valYears > 0 ? valYears : 1;
                var units = item.NoOfUnits > 0 ? item.NoOfUnits : 1;

                decimal rate;
                decimal calculatedAmount;
                decimal? linePercentage = item.Percentage;
                string? lineDescription = item.Description;

                if (enforceSystemAdminFeeRates)
                {
                    if (isDst)
                    {
                        rate = EDGE.Domain.Constants.FeeConstants.Amounts.DocumentaryStampTax;
                        calculatedAmount = SurchargeCalculator.RoundCurrency(rate * units);
                    }
                    else if (isSurcharge)
                    {
                        var matchedAuthSur = authoritativeSurcharges?.FirstOrDefault(s =>
                            EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(s.ItemCode, s.Particular)
                                .Equals(canonicalCode, StringComparison.OrdinalIgnoreCase) &&
                            (s.ParticularColumnIndex <= 0 ? 1 : s.ParticularColumnIndex) == colIdx)
                            ?? authoritativeSurcharges?.FirstOrDefault(s =>
                                EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(s.ItemCode, s.Particular)
                                    .Equals(canonicalCode, StringComparison.OrdinalIgnoreCase));

                        if (matchedAuthSur != null)
                        {
                            rate = SurchargeCalculator.RoundCurrency(matchedAuthSur.FeeRate);
                            calculatedAmount = SurchargeCalculator.RoundCurrency(matchedAuthSur.Amount);
                            linePercentage = matchedAuthSur.Percentage ?? linePercentage;
                            lineDescription = !string.IsNullOrWhiteSpace(matchedAuthSur.Description)
                                ? matchedAuthSur.Description
                                : lineDescription;
                        }
                        else
                        {
                            var effectiveExpiry = EnsureUtc(request.ExpirationDate) ?? authoritativeOutcome?.Inputs.ExpirationDate;
                            if (!effectiveExpiry.HasValue)
                            {
                                return ApiResponse<Guid>.Fail("Late renewal surcharge requires a valid expiration date and cannot be manually entered by an Evaluator.");
                            }

                            var tier = SurchargeCalculator.CalculateSurchargeTierDetailed(effectiveExpiry.Value, nowUtc);
                            var annualBase = desiredLineItems
                                .Where(d => d.ParticularColumnIndex == colIdx &&
                                    !EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(d.ItemCode, d.Particular)
                                        .Equals(EDGE.Domain.Constants.FeeConstants.Codes.FilingFee, StringComparison.OrdinalIgnoreCase) &&
                                    !EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(d.ItemCode, d.Particular)
                                        .Equals(EDGE.Domain.Constants.FeeConstants.Codes.Dst, StringComparison.OrdinalIgnoreCase))
                                .Sum(d => d.FeeRate * Math.Max(1, d.NoOfUnits));

                            rate = SurchargeCalculator.RoundCurrency(annualBase * tier.RateMultiplier);
                            calculatedAmount = rate;
                            linePercentage = tier.Percentage;
                            lineDescription = tier.Description;
                        }
                    }
                    else
                    {
                        decimal authoritativeRate = 0m;
                        var foundRate =
                            (authoritativeRateByColAndCode != null && authoritativeRateByColAndCode.TryGetValue($"{colIdx}::{canonicalCode}", out authoritativeRate)) ||
                            (authoritativeRateByCode != null && authoritativeRateByCode.TryGetValue(rawCode, out authoritativeRate)) ||
                            (authoritativeRateByCode != null && authoritativeRateByCode.TryGetValue(canonicalCode, out authoritativeRate)) ||
                            (authoritativeRateByName != null && authoritativeRateByName.TryGetValue(resolvedParticular, out authoritativeRate));

                        if (!foundRate)
                        {
                            return ApiResponse<Guid>.Fail($"Fee rate for '{resolvedParticular}' is not configured by the System Administrator. Evaluators cannot set custom fee rates or amounts.");
                        }

                        rate = SurchargeCalculator.RoundCurrency(authoritativeRate);
                        calculatedAmount = SurchargeCalculator.RoundCurrency(yearMultiplier * units * rate);
                    }
                }
                else
                {
                    rate = SurchargeCalculator.RoundCurrency(item.FeeRate >= 0 ? item.FeeRate : 0m);
                    calculatedAmount = isDst
                        ? SurchargeCalculator.RoundCurrency(rate * units)
                        : SurchargeCalculator.RoundCurrency(yearMultiplier * units * rate);
                }

                desiredLineItems.Add(new SoaLineItem
                {
                    Id = Guid.NewGuid(),
                    StatementOfAccountId = soa.Id,
                    Particular = resolvedParticular,
                    ItemCode = canonicalCode != "FEE" && !rawCode.Contains('-') ? canonicalCode : rawCode,
                    Description = lineDescription,
                    PeriodOfCoverageStart = EnsureUtc(item.PeriodOfCoverageStart),
                    PeriodOfCoverageEnd = EnsureUtc(item.PeriodOfCoverageEnd),
                    ValidityYears = valYears,
                    NoOfUnits = units,
                    FeeRate = rate,
                    Amount = calculatedAmount,
                    ParticularColumnIndex = colIdx,
                    ParticularGroupHeader = groupHeader,
                    Percentage = linePercentage
                });
            }
        }
        else
        {
            var nowUtc = DateTime.UtcNow;
            var overrides = new ApplicationFeeExtractOverrides(
                ValidityYears: request.ValidityYears,
                NoOfUnits: request.NoOfUnits,
                ExpirationDate: EnsureUtc(request.ExpirationDate),
                AdditionalServicesCount: request.AdditionalServicesCount,
                NoOfCopies: request.NoOfCopies,
                NoOfChannels: request.NoOfChannels,
                BandwidthKHz: request.BandwidthKHz,
                SpectrumAreaTier: request.SpectrumAreaTier,
                FrequencyBand: request.FrequencyBand,
                OverrideAnnualSufRate: enforceSystemAdminFeeRates ? null : request.OverrideAnnualSufRate,
                IncludeAmateurRocCoCollection: request.IncludeAmateurRocCoCollection,
                PaymentStage: request.PaymentStage
            );

            var outcome = await _computationService.ComputeForApplicationAsync(
                app: app,
                targetApplicantId: isPerApplicantMode ? request.ApplicantId : null,
                overrides: overrides,
                asOfDate: nowUtc,
                cancellationToken: cancellationToken);

            var calculationResult = outcome.Result;

            // Bulk Consolidated DST policy: when ChargeDstPerDocument is explicitly enabled for a consolidated bulk SOA,
            // multiply DST by the number of eligible applicants/documents issued (N × ₱30.00).
            var eligibleBulkDocs = isBulkApplication && !isPerApplicantMode && request.ChargeDstPerDocument == true
                ? Math.Max(1, outcome.Inputs.NoOfUnits)
                : 1;

            foreach (var calculatedItem in calculationResult.LineItems)
            {
                var valYears = calculatedItem.ValidityYears > 0 ? calculatedItem.ValidityYears : 0;
                var isDst = calculatedItem.IsTax ||
                            EDGE.Domain.Constants.FeeConstants.Codes.NormalizeCanonicalCode(calculatedItem.ItemCode, calculatedItem.Particular)
                                == EDGE.Domain.Constants.FeeConstants.Codes.Dst;
                var lineUnits = isDst && eligibleBulkDocs > 1
                    ? eligibleBulkDocs
                    : (calculatedItem.NoOfUnits > 0 ? calculatedItem.NoOfUnits : 1);
                var lineRate = SurchargeCalculator.RoundCurrency(calculatedItem.FeeRate);
                var lineAmount = isDst && eligibleBulkDocs > 1
                    ? SurchargeCalculator.RoundCurrency(lineRate * lineUnits)
                    : SurchargeCalculator.RoundCurrency(calculatedItem.Amount);

                desiredLineItems.Add(new SoaLineItem
                {
                    Id = Guid.NewGuid(),
                    StatementOfAccountId = soa.Id,
                    Particular = !string.IsNullOrWhiteSpace(calculatedItem.Particular) ? calculatedItem.Particular : "Statutory Fee",
                    ItemCode = !string.IsNullOrWhiteSpace(calculatedItem.ItemCode) ? calculatedItem.ItemCode : "FEE",
                    Description = !string.IsNullOrWhiteSpace(calculatedItem.CalculationNote)
                        ? $"{calculatedItem.Description} ({calculatedItem.CalculationNote})"
                        : calculatedItem.Description,
                    PeriodOfCoverageStart = valYears > 0 ? nowUtc : null,
                    PeriodOfCoverageEnd = valYears > 0 ? nowUtc.AddYears(valYears) : null,
                    ValidityYears = valYears,
                    NoOfUnits = lineUnits,
                    FeeRate = lineRate,
                    Amount = lineAmount,
                    ParticularColumnIndex = calculatedItem.ParticularColumnIndex > 0 ? calculatedItem.ParticularColumnIndex : 1,
                    ParticularGroupHeader = calculatedItem.ParticularGroupHeader,
                    Percentage = calculatedItem.Percentage
                });
            }
        }

        if (isExistingSoa)
        {
            for (int i = 0; i < desiredLineItems.Count; i++)
            {
                var desired = desiredLineItems[i];
                if (i < existingLineItems.Count)
                {
                    var existingItem = existingLineItems[i];
                    existingItem.Particular = desired.Particular;
                    existingItem.ItemCode = desired.ItemCode;
                    existingItem.Description = desired.Description;
                    existingItem.PeriodOfCoverageStart = desired.PeriodOfCoverageStart;
                    existingItem.PeriodOfCoverageEnd = desired.PeriodOfCoverageEnd;
                    existingItem.ValidityYears = desired.ValidityYears;
                    existingItem.NoOfUnits = desired.NoOfUnits;
                    existingItem.FeeRate = desired.FeeRate;
                    existingItem.Amount = desired.Amount;
                    existingItem.ParticularColumnIndex = desired.ParticularColumnIndex;
                    existingItem.ParticularGroupHeader = desired.ParticularGroupHeader;
                    existingItem.Percentage = desired.Percentage;
                }
                else
                {
                    desired.Id = Guid.NewGuid();
                    desired.StatementOfAccountId = soa.Id;
                    await _repository.AddSoaLineItemAsync(desired, cancellationToken);
                    soa.LineItems.Add(desired);
                }
            }

            for (int i = existingLineItems.Count - 1; i >= desiredLineItems.Count; i--)
            {
                soa.LineItems.Remove(existingLineItems[i]);
            }
        }
        else
        {
            foreach (var desired in desiredLineItems)
            {
                soa.LineItems.Add(desired);
            }
        }

        // Calculate total SOA amount on the server from validated line items (strict 2-decimal centavo rounding)
        soa.TotalAmount = SurchargeCalculator.RoundCurrency(soa.LineItems.Sum(li => li.Amount));

        // Clear any stale-SOA recomputation tag once the Evaluator regenerates/updates the SOA
        if (!string.IsNullOrWhiteSpace(soa.Remarks) &&
            soa.Remarks.Contains("[RECOMPUTATION REQUIRED]", StringComparison.OrdinalIgnoreCase))
        {
            soa.Remarks = soa.Remarks.Replace("[RECOMPUTATION REQUIRED]", string.Empty, StringComparison.OrdinalIgnoreCase).Trim();
        }

        // Always sync active non-paid linked Order of Payment AmountDue whenever an existing SOA is updated
        // (regardless of AllowManualOpNumber setting) so OP never drifts from SOA TotalAmount!
        var linkedUnpaidOp = app.OrdersOfPayment?.FirstOrDefault(o =>
            !o.IsDeleted &&
            o.StatementOfAccountId == soa.Id &&
            o.Status != OpStatus.Paid);
        if (linkedUnpaidOp != null)
        {
            linkedUnpaidOp.AmountDue = soa.TotalAmount;
        }

        var staffName = !string.IsNullOrWhiteSpace(userContext.StaffName) ? userContext.StaffName : "Evaluator";
        var staffRole = !string.IsNullOrWhiteSpace(userContext.StaffRole) ? userContext.StaffRole : "Evaluator";

        var manualSuffix = isManualLineItemMode ? " (Manual Override)" : string.Empty;
        var historyAction = isExistingSoa ? $"SOA updated by Evaluator{manualSuffix}" : $"SOA created by Evaluator{manualSuffix}";

        var soaHistory = new SoaHistory
        {
            Id = Guid.NewGuid(),
            StatementOfAccountId = soa.Id,
            Action = historyAction,
            ToStatus = SoaStatus.Pending,
            PerformedByUserId = validUserId,
            StaffName = staffName,
            StaffRole = staffRole,
            Timestamp = DateTime.UtcNow
        };
        soa.Histories.Add(soaHistory);
        if (isExistingSoa)
        {
            await _repository.AddSoaHistoryAsync(soaHistory, cancellationToken);
        }

        if (app.Intent == ApplicationIntent.AssessmentOnly)
        {
            app.AssessedAt = DateTime.UtcNow;
            await _repository.UpdateAsync(app, cancellationToken);
        }

        if (!isExistingSoa)
        {
            await _repository.AddSoaAsync(soa, cancellationToken);
        }

        // When Regional Configuration allows Manual / Edit OP Number, pre-populate a draft OrderOfPayment
        // with an actual OP number from the series immediately upon SOA generation / update so the user
        // can view and edit the OP number even on preview before Accountant approval.
        if (app.Intent != ApplicationIntent.AssessmentOnly && _regionalConfigService != null)
        {
            var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
            if (regionalConfig.AllowManualOpNumber)
            {
                if (isPerApplicantMode && app.OrdersOfPayment != null)
                {
                    foreach (var staleBulkSoa in app.StatementsOfAccount.Where(s => s.IsDeleted && s.ApplicantId == null))
                    {
                        var staleOp = app.OrdersOfPayment.FirstOrDefault(o => o.StatementOfAccountId == staleBulkSoa.Id && o.Status != OpStatus.Paid);
                        if (staleOp != null) staleOp.IsDeleted = true;
                    }
                }
                else if (isBulkApplication && !isPerApplicantMode && app.OrdersOfPayment != null)
                {
                    foreach (var staleIndSoa in app.StatementsOfAccount.Where(s => s.IsDeleted && s.ApplicantId != null))
                    {
                        var staleOp = app.OrdersOfPayment.FirstOrDefault(o => o.StatementOfAccountId == staleIndSoa.Id && o.Status != OpStatus.Paid);
                        if (staleOp != null) staleOp.IsDeleted = true;
                    }
                }

                var existingOpForSoa = app.OrdersOfPayment?.FirstOrDefault(o => !o.IsDeleted && o.StatementOfAccountId == soa.Id);
                if (existingOpForSoa == null)
                {
                    var prefilledOpNumber = _numberingSeriesService != null
                        ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                        : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}";

                    var draftOp = new OrderOfPayment
                    {
                        Id = Guid.NewGuid(),
                        ApplicationId = app.Id,
                        StatementOfAccountId = soa.Id,
                        OpNumber = prefilledOpNumber,
                        AmountDue = soa.TotalAmount,
                        AmountReceived = 0m,
                        Status = OpStatus.Billed,
                        Remarks = "Order of Payment number pre-assigned for manual editing and preview.",
                        CreatedAt = DateTime.UtcNow
                    };
                    await _repository.AddOpAsync(draftOp, cancellationToken);
                }
                else
                {
                    existingOpForSoa.AmountDue = soa.TotalAmount;
                    if (string.IsNullOrWhiteSpace(existingOpForSoa.OpNumber) ||
                        existingOpForSoa.OpNumber.StartsWith("PENDING", StringComparison.OrdinalIgnoreCase) ||
                        existingOpForSoa.OpNumber.StartsWith("OP-TEMP", StringComparison.OrdinalIgnoreCase))
                    {
                        existingOpForSoa.OpNumber = _numberingSeriesService != null
                            ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                            : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}";
                    }
                }
            }
        }

        var actionName = isAssessmentOnly
            ? (isExistingSoa ? "Fee Assessment Updated" : "Fee Assessment Generated")
            : (isExistingSoa ? "Statement of Account (SOA) Updated" : "Statement of Account (SOA) Generated");
        var remarksText = isAssessmentOnly
            ? (isExistingSoa
                ? $"Fee Assessment (For Assessment Only — no SOA number assigned) updated with total amount PHP {soa.TotalAmount:N2}. Due date: {soa.DueDate:yyyy-MM-dd}."
                : $"Fee Assessment (For Assessment Only — no SOA number assigned) generated with total amount PHP {soa.TotalAmount:N2}. Due date: {soa.DueDate:yyyy-MM-dd}.")
            : (isExistingSoa
                ? $"Statement of Account ({soa.SoaNumber}) updated with total amount PHP {soa.TotalAmount:N2}. Due date: {soa.DueDate:yyyy-MM-dd}."
                : $"Statement of Account ({soa.SoaNumber}) generated with total amount PHP {soa.TotalAmount:N2}. Due date: {soa.DueDate:yyyy-MM-dd}.");

        var appHistory = new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Action = actionName,
            FromStatus = app.Status,
            ToStatus = app.Status,
            PerformedByUserId = validUserId,
            StaffName = staffName,
            StaffRole = staffRole,
            Remarks = remarksText,
            Timestamp = DateTime.UtcNow
        };
        app.Histories.Add(appHistory);
        await _repository.AddApplicationHistoryAsync(appHistory, cancellationToken);

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return ApiResponse<Guid>.Success(soa.Id);
    }

    private static DateTime EnsureUtc(DateTime dt) =>
        dt.Kind == DateTimeKind.Utc ? dt : DateTime.SpecifyKind(dt, DateTimeKind.Utc);

    private static DateTime? EnsureUtc(DateTime? dt) =>
        dt.HasValue ? (dt.Value.Kind == DateTimeKind.Utc ? dt.Value : DateTime.SpecifyKind(dt.Value, DateTimeKind.Utc)) : null;
}

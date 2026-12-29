using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace EDGE.Infrastructure.Persistence.Repositories;

public sealed class LegacyImportRepository : ILegacyImportRepository
{
    private const string AuditEntityName = "LegacyImportBatch";
    private const string AuditActionName = "LEGACY_IMPORT";

    private static readonly string[] DateFormats =
    {
        "yyyy-MM-dd",
        "yyyy/MM/dd",
        "MM/dd/yyyy",
        "M/d/yyyy",
        "MM-dd-yyyy",
        "M-d-yyyy",
        "dd-MMM-yyyy",
        "d-MMM-yyyy",
        "MMM dd, yyyy",
        "MMMM dd, yyyy",
        "dd MMM yyyy",
        "yyyy-MM-ddTHH:mm:ss",
        "yyyy-MM-ddTHH:mm:ssZ",
    };

    private readonly ApplicationDbContext _context;
    private readonly IFormRepository _formRepository;

    public LegacyImportRepository(ApplicationDbContext context, IFormRepository? formRepository = null)
    {
        _context = context;
        _formRepository = formRepository ?? new FormRepository(context);
    }

    public async Task<LegacyImportServiceSchemaDto?> GetTemplateSchemaAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        CancellationToken cancellationToken = default)
    {
        var service = await _context.Services
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(s => s.ServiceCategory)
            .Include(s => s.ServiceVariants)
            .FirstOrDefaultAsync(s => s.Id == serviceId && !s.IsDeleted, cancellationToken);

        if (service == null)
        {
            return null;
        }

        var activeVariant = ResolveExplicitVariant(service.ServiceVariants, serviceVariantId);
        var form = await _formRepository.GetFormByServiceIdAsync(
            service.Id,
            activeVariant?.Id,
            null,
            cancellationToken);

        var variantCustomForms = activeVariant == null
            ? await LoadVariantCustomFormsAsync(service, form?.Id, cancellationToken)
            : null;

        var fieldOffices = await _context.FieldOffices
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(f => f.TenantId == targetTenantId && !f.IsDeleted && f.IsActive)
            .OrderBy(f => f.Category == FieldOfficeCategory.Main ? 0 : 1)
            .ThenBy(f => f.Name)
            .Select(f => f.Name)
            .ToListAsync(cancellationToken);

        return LegacyImportFormSchemaResolver.Resolve(service, form, activeVariant, fieldOffices, variantCustomForms);
    }

    public async Task<LegacyImportValidationResultDto> ValidateRowsAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        IReadOnlyList<LegacyImportRowInputDto> rows,
        IReadOnlyList<LegacyImportOrphanChildRowDto>? orphanChildRows = null,
        CancellationToken cancellationToken = default)
    {
        var eval = await EvaluateBatchInternalAsync(
            targetTenantId,
            serviceId,
            serviceVariantId,
            rows,
            orphanChildRows,
            cancellationToken);

        return BuildValidationResult(eval);
    }

    public async Task<LegacyImportCommitResultDto> CommitRowsAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        string sourceSystem,
        string batchCode,
        bool skipDuplicates,
        string importedByName,
        Guid? importedByUserId,
        string? ipAddress,
        IReadOnlyList<LegacyImportRowInputDto> rows,
        CancellationToken cancellationToken = default)
    {
        var eval = await EvaluateBatchInternalAsync(
            targetTenantId,
            serviceId,
            serviceVariantId,
            rows,
            null,
            cancellationToken);

        var tenant = await _context.Tenants
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(t => t.Region)
            .FirstOrDefaultAsync(t => t.Id == targetTenantId && !t.IsDeleted, cancellationToken);

        var tenantCode = SanitizeCodeSegment(tenant?.Code ?? tenant?.Region?.Code ?? "REG");
        var defaultOffice = !string.IsNullOrWhiteSpace(tenant?.Name)
            ? tenant!.Name.Trim()
            : (!string.IsNullOrWhiteSpace(tenant?.Region?.Name) ? $"NTC {tenant!.Region!.Name.Trim()}" : "NTC Regional Office");

        var nowUtc = DateTime.UtcNow;
        int importedCount = 0;
        int skippedDuplicateCount = 0;
        int linkedClientCount = 0;
        var failedRows = new List<LegacyImportFailedRowDto>();
        var serviceCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        var tabularSchemaByFieldId = eval.Schema?.TabularFields
            .ToDictionary(t => t.FieldId) ?? new Dictionary<Guid, LegacyImportTabularFieldSchemaDto>();

        var variantFormIdCache = new Dictionary<Guid, Guid?>();

        // Pre-load candidate Barangays once for best-effort BarangayId linking across the batch
        var candidateBarangayNames = eval.Rows
            .Select(r => NormalizeBarangayLookupName(r.Input.Barangay))
            .Where(n => !string.IsNullOrEmpty(n))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var candidateBarangays = candidateBarangayNames.Count > 0
            ? await _context.Barangays
                .AsNoTracking()
                .IgnoreQueryFilters()
                .Include(b => b.Municipality)
                    .ThenInclude(m => m!.Province)
                        .ThenInclude(p => p!.Region)
                .Where(b => b.IsActive && candidateBarangayNames.Contains(b.Name.ToLower()))
                .ToListAsync(cancellationToken)
            : new List<Barangay>();

        foreach (var item in eval.Rows)
        {
            var row = item.Input;
            var val = item.Validation;

            if (string.Equals(val.Status, "Error", StringComparison.OrdinalIgnoreCase))
            {
                failedRows.Add(new LegacyImportFailedRowDto
                {
                    RowNumber = val.RowNumber,
                    GranteeName = val.GranteeName,
                    PrimaryNumber = val.PrimaryNumber,
                    Reason = string.Join("; ", val.Errors)
                });
                continue;
            }

            if (string.Equals(val.Status, "Duplicate", StringComparison.OrdinalIgnoreCase) && skipDuplicates)
            {
                skippedDuplicateCount++;
                continue;
            }

            var isCompany = string.Equals(row.ApplicantType?.Trim(), "Company", StringComparison.OrdinalIgnoreCase);
            var cleanRegion = string.IsNullOrWhiteSpace(row.Region) ? null : row.Region.Trim();
            var cleanProvince = string.IsNullOrWhiteSpace(row.Province) ? null : row.Province.Trim();
            var cleanCity = string.IsNullOrWhiteSpace(row.CityMunicipality) ? null : row.CityMunicipality.Trim();
            var cleanBarangay = string.IsNullOrWhiteSpace(row.Barangay) ? null : row.Barangay.Trim();
            var cleanStreet = string.IsNullOrWhiteSpace(row.StreetAddress) ? null : row.StreetAddress.Trim();
            var cleanZip = string.IsNullOrWhiteSpace(row.ZipCode) ? null : row.ZipCode.Trim();
            var cleanAddress = ComposeFullAddress(row);
            var resolvedBarangayId = MatchBarangayId(candidateBarangays, cleanBarangay, cleanCity, cleanProvince, cleanRegion);
            var cleanContact = (row.ContactNumber ?? string.Empty).Trim();
            var cleanEmail = string.IsNullOrWhiteSpace(row.Email) ? null : row.Email.Trim();

            ApplicantDetail? applicantDetail = null;
            CompanyDetail? companyDetail = null;

            if (isCompany)
            {
                companyDetail = new CompanyDetail
                {
                    Id = Guid.NewGuid(),
                    BarangayId = resolvedBarangayId,
                    Name = (row.CompanyName ?? val.GranteeName ?? "Legacy Company").Trim(),
                    Address = cleanAddress,
                    ContactNumber = cleanContact,
                    Email = cleanEmail,
                    RegistrationNumber = string.Empty,
                    CreatedAt = nowUtc,
                    CreatedBy = importedByName
                };
                _context.CompanyDetails.Add(companyDetail);
            }
            else
            {
                applicantDetail = new ApplicantDetail
                {
                    Id = Guid.NewGuid(),
                    BarangayId = resolvedBarangayId,
                    FirstName = (row.FirstName ?? string.Empty).Trim(),
                    MiddleName = string.IsNullOrWhiteSpace(row.MiddleName) ? null : row.MiddleName.Trim(),
                    LastName = (row.LastName ?? string.Empty).Trim(),
                    Suffix = string.IsNullOrWhiteSpace(row.Suffix) ? null : row.Suffix.Trim(),
                    Address = cleanAddress,
                    ZipCode = cleanZip,
                    ContactNumber = cleanContact,
                    EmailAddress = cleanEmail,
                    Nationality = "Filipino",
                    Sex = string.Empty,
                    CreatedAt = nowUtc,
                    CreatedBy = importedByName
                };
                _context.ApplicantDetails.Add(applicantDetail);
            }

            var applicantId = Guid.NewGuid();
            var applicant = new Applicant
            {
                Id = applicantId,
                TenantId = targetTenantId,
                UserId = val.MatchedClientUserId,
                IsGuest = !val.MatchedClientUserId.HasValue,
                ApplicantType = isCompany ? ApplicantType.Company : ApplicantType.Individual,
                ApplicantDetailId = applicantDetail?.Id,
                CompanyDetailId = companyDetail?.Id,
                Status = ApplicantStatus.Complete,
                ServiceId = val.ResolvedServiceId,
                ServiceVariantId = val.ResolvedServiceVariantId,
                CreatedAt = nowUtc,
                CreatedBy = importedByName
            };
            _context.Applicants.Add(applicant);

            var appId = Guid.NewGuid();
            var issueDate = val.ParsedIssueDate ?? nowUtc;
            var uniqueSuffix = appId.ToString("N")[..6].ToUpperInvariant();
            var refNumber = $"LEG-{tenantCode}-{issueDate.Year}-{uniqueSuffix}";
            var resolvedOffice = !string.IsNullOrWhiteSpace(val.ResolvedFieldOffice)
                ? val.ResolvedFieldOffice!
                : defaultOffice;

            var rowSource = !string.IsNullOrWhiteSpace(row.SourceSystem) ? row.SourceSystem.Trim() : sourceSystem;
            var remarkParts = new List<string>
            {
                $"[Legacy Import | Batch: {batchCode} | Source: {rowSource}]"
            };
            if (row.AmountPaid.HasValue && row.AmountPaid.Value > 0)
            {
                remarkParts.Add($"Historical Fee Paid: PHP {row.AmountPaid.Value:N2}");
            }
            if (val.ChildEquipmentRowCount > 0)
            {
                remarkParts.Add($"Imported {val.ChildEquipmentRowCount} linked equipment/particular row(s).");
            }
            if (!string.IsNullOrWhiteSpace(row.Remarks))
            {
                remarkParts.Add(row.Remarks.Trim());
            }
            var combinedRemarks = string.Join(" ", remarkParts);
            if (combinedRemarks.Length > 1000)
            {
                combinedRemarks = combinedRemarks[..1000];
            }

            var application = new EDGE.Domain.Entities.Application
            {
                Id = appId,
                TenantId = targetTenantId,
                RegionId = tenant?.RegionId,
                Office = resolvedOffice,
                ReferenceNumber = refNumber,
                ApplicationNumber = refNumber,
                Status = ApplicationStatus.Completed,
                Intent = ApplicationIntent.Regular,
                SubmissionMode = SubmissionMode.Single,
                DataEntryMethod = DataEntryMethod.LegacyImport,
                Remarks = combinedRemarks,
                UserId = val.MatchedClientUserId,
                IsGuest = !val.MatchedClientUserId.HasValue,
                CreatedAt = DateTime.SpecifyKind(issueDate, DateTimeKind.Utc),
                LastModifiedAt = nowUtc,
                CreatedBy = importedByName
            };
            _context.Applications.Add(application);

            _context.ApplicationApplicants.Add(new ApplicationApplicant
            {
                ApplicationId = appId,
                ApplicantId = applicantId,
                SequenceOrder = 1
            });

            var cleanFormNo = !string.IsNullOrWhiteSpace(row.FormNumber)
                ? row.FormNumber.Trim()
                : (row.LicenseNumber?.Trim() ?? refNumber);
            var cleanLicenseNo = string.IsNullOrWhiteSpace(row.LicenseNumber) ? null : row.LicenseNumber.Trim();
            var issuedDocId = Guid.NewGuid();
            var qrCode = $"NTC-VERIFY-{issuedDocId.ToString("N")[..12].ToUpperInvariant()}";

            var effectiveCallSign = !string.IsNullOrWhiteSpace(item.DerivedCallSign)
                ? Truncate(item.DerivedCallSign.Trim().ToUpperInvariant(), 50)
                : null;
            var effectiveStationClass = !string.IsNullOrWhiteSpace(item.DerivedStationClass)
                ? Truncate(item.DerivedStationClass.Trim(), 200)
                : null;
            var effectiveFrequencyBand = !string.IsNullOrWhiteSpace(item.DerivedFrequencyBand)
                ? Truncate(item.DerivedFrequencyBand.Trim(), 500)
                : null;

            var issuedDoc = new IssuedDocumentDetail
            {
                Id = issuedDocId,
                ApplicationId = appId,
                ApplicantId = applicantId,
                DocumentType = val.ResolvedDocumentType ?? "Certificate",
                FormNumber = Truncate(cleanFormNo, 100),
                LicenseNumber = cleanLicenseNo != null ? Truncate(cleanLicenseNo, 100) : null,
                CallSign = effectiveCallSign,
                StationClass = effectiveStationClass,
                FrequencyBand = effectiveFrequencyBand,
                IssueDate = DateTime.SpecifyKind(issueDate, DateTimeKind.Utc),
                ExpiryDate = val.ParsedExpiryDate.HasValue
                    ? DateTime.SpecifyKind(val.ParsedExpiryDate.Value, DateTimeKind.Utc)
                    : null,
                IssuedByUserId = importedByUserId,
                IssuedByStaffName = Truncate(
                    !string.IsNullOrWhiteSpace(row.IssuedByStaffName) ? row.IssuedByStaffName.Trim() : "Legacy Regional Record",
                    200),
                ApprovalStage = IssuanceApprovalStage.Released,
                OfficialReceiptNumber = !string.IsNullOrWhiteSpace(row.OfficialReceiptNumber)
                    ? Truncate(row.OfficialReceiptNumber.Trim(), 100)
                    : null,
                QrVerificationCode = qrCode,
                Remarks = combinedRemarks,
                CreatedAt = nowUtc,
                CreatedBy = importedByName
            };
            _context.IssuedDocumentDetails.Add(issuedDoc);

            // Persist native FormSubmission + FormFieldValues so Application Review,
            // Evaluator Form Edit, Accountable Form PDF Printing, and Renewals work seamlessly
            Guid? effectiveFormId = eval.Schema?.FormId;
            if (val.ResolvedServiceVariantId is Guid rowVariantId && rowVariantId != Guid.Empty)
            {
                if (!variantFormIdCache.TryGetValue(rowVariantId, out var cachedVariantFormId))
                {
                    var variantForm = await _formRepository.GetFormByServiceIdAsync(
                        serviceId,
                        rowVariantId,
                        null,
                        cancellationToken);
                    cachedVariantFormId = variantForm?.Id;
                    variantFormIdCache[rowVariantId] = cachedVariantFormId;
                }

                if (cachedVariantFormId is Guid vFormId && vFormId != Guid.Empty)
                {
                    effectiveFormId = vFormId;
                }
            }

            if (effectiveFormId is Guid formId && formId != Guid.Empty)
            {
                var submissionId = Guid.NewGuid();
                var submission = new FormSubmission
                {
                    Id = submissionId,
                    ApplicationId = appId,
                    FormId = formId,
                    ApplicantId = applicantId,
                    CreatedAt = DateTime.SpecifyKind(issueDate, DateTimeKind.Utc),
                    CreatedBy = importedByName
                };
                _context.FormSubmissions.Add(submission);

                var persistedFieldIds = new HashSet<Guid>();

                // 1. Service-specific scalar fields
                foreach (var kvp in item.ResolvedScalarValues)
                {
                    if (string.IsNullOrWhiteSpace(kvp.Value)) continue;
                    if (!persistedFieldIds.Add(kvp.Key)) continue;

                    _context.FormFieldValues.Add(new FormFieldValue
                    {
                        Id = Guid.NewGuid(),
                        FormSubmissionId = submissionId,
                        FieldId = kvp.Key,
                        Value = kvp.Value
                    });
                }

                // 2. Service-specific 1-to-many tabular (spreadsheet / repeater) fields
                foreach (var kvp in item.ResolvedTabularValues)
                {
                    if (kvp.Value.Count == 0) continue;
                    if (!tabularSchemaByFieldId.TryGetValue(kvp.Key, out var tabSchema)) continue;
                    if (!persistedFieldIds.Add(kvp.Key)) continue;

                    var serialized = LegacyImportFormSchemaResolver.SerializeTabularFieldValue(tabSchema, kvp.Value);
                    _context.FormFieldValues.Add(new FormFieldValue
                    {
                        Id = Guid.NewGuid(),
                        FormSubmissionId = submissionId,
                        FieldId = kvp.Key,
                        Value = serialized
                    });
                }

                // 3. Populate standard applicant sync-back fields present on the Form
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "fullName", val.GranteeName);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "applicantName", val.GranteeName);
                if (isCompany)
                {
                    AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "companyName", companyDetail?.Name);
                }
                else
                {
                    AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "middleName", applicantDetail?.MiddleName);
                    AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "suffix", applicantDetail?.Suffix);
                }
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "address", cleanAddress);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "region", cleanRegion);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "province", cleanProvince);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "city", cleanCity);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "barangay", cleanBarangay);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "street", cleanStreet);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "zipCode", cleanZip);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "contactNo", cleanContact);
                AddSyncFieldIfPresent(submissionId, eval.ApplicantSyncFields, persistedFieldIds, "email", cleanEmail);
            }

            _context.ApplicationHistories.Add(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = appId,
                Action = "Legacy Record Imported",
                FromStatus = null,
                ToStatus = ApplicationStatus.Completed,
                PerformedByUserId = importedByUserId,
                StaffName = importedByName,
                StaffRole = "Legacy Data Migration",
                Remarks = $"Imported from {rowSource} (Batch {batchCode}).",
                Timestamp = nowUtc
            });

            importedCount++;
            if (val.MatchedClientUserId.HasValue)
            {
                linkedClientCount++;
            }

            var svcLabel = val.ResolvedServiceName ?? "General Service";
            serviceCounts[svcLabel] = serviceCounts.TryGetValue(svcLabel, out var c) ? c + 1 : 1;
        }

        // Persist or accumulate batch summary in AuditLogs so multi-chunk uploads share one history row
        var existingBatchLog = await _context.AuditLogs
            .IgnoreQueryFilters()
            .FirstOrDefaultAsync(
                a => a.TenantId == targetTenantId &&
                     a.EntityName == AuditEntityName &&
                     a.Action == AuditActionName &&
                     a.Resource == batchCode,
                cancellationToken);

        var summaryPayload = new BatchAuditMetadata
        {
            BatchCode = batchCode,
            SourceSystem = sourceSystem,
            ImportedCount = importedCount,
            SkippedDuplicateCount = skippedDuplicateCount,
            FailedCount = failedRows.Count,
            LinkedClientCount = linkedClientCount,
            Services = serviceCounts
        };

        if (existingBatchLog != null)
        {
            var prev = TryDeserializeBatchMeta(existingBatchLog.NewValues);
            if (prev != null)
            {
                summaryPayload.ImportedCount += prev.ImportedCount;
                summaryPayload.SkippedDuplicateCount += prev.SkippedDuplicateCount;
                summaryPayload.FailedCount += prev.FailedCount;
                summaryPayload.LinkedClientCount += prev.LinkedClientCount;
                foreach (var kvp in prev.Services)
                {
                    summaryPayload.Services[kvp.Key] =
                        summaryPayload.Services.TryGetValue(kvp.Key, out var cur) ? cur + kvp.Value : kvp.Value;
                }
            }
            existingBatchLog.NewValues = JsonSerializer.Serialize(summaryPayload);
            existingBatchLog.ChangedAt = nowUtc;
            existingBatchLog.Status = summaryPayload.FailedCount > 0 ? "Warning" : "Success";
        }
        else
        {
            _context.AuditLogs.Add(new AuditLog
            {
                Id = Guid.NewGuid(),
                TenantId = targetTenantId,
                EntityName = AuditEntityName,
                Action = AuditActionName,
                Event = $"Legacy Excel Import ({sourceSystem})",
                ChangedBy = importedByName,
                Resource = batchCode,
                IpAddress = ipAddress,
                Status = failedRows.Count > 0 ? "Warning" : "Success",
                Type = "Data",
                ChangedAt = nowUtc,
                NewValues = JsonSerializer.Serialize(summaryPayload)
            });
        }

        await _context.SaveChangesAsync(cancellationToken);

        return new LegacyImportCommitResultDto
        {
            BatchCode = batchCode,
            SourceSystem = sourceSystem,
            TotalProcessed = eval.Rows.Count,
            ImportedCount = importedCount,
            SkippedDuplicateCount = skippedDuplicateCount,
            FailedCount = failedRows.Count,
            LinkedClientCount = linkedClientCount,
            ImportedAtUtc = nowUtc,
            FailedRows = failedRows
        };
    }

    public async Task<LegacyImportBatchesPageDto> GetImportBatchesAsync(
        Guid targetTenantId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.AuditLogs
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(a => a.TenantId == targetTenantId &&
                        a.EntityName == AuditEntityName &&
                        a.Action == AuditActionName);

        var totalCount = await baseQuery.CountAsync(cancellationToken);
        var safePage = Math.Max(1, page);
        var safePageSize = Math.Clamp(pageSize, 1, 50);

        var logs = await baseQuery
            .OrderByDescending(a => a.ChangedAt)
            .Skip((safePage - 1) * safePageSize)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        var items = logs.Select(log =>
        {
            var meta = TryDeserializeBatchMeta(log.NewValues);
            var serviceSummary = meta?.Services != null && meta.Services.Count > 0
                ? string.Join(", ", meta.Services.OrderByDescending(kv => kv.Value).Take(3).Select(kv => $"{kv.Key} ({kv.Value})"))
                : null;

            return new LegacyImportBatchSummaryDto
            {
                Id = log.Id,
                BatchCode = meta?.BatchCode ?? log.Resource ?? log.Id.ToString("N")[..8].ToUpperInvariant(),
                SourceSystem = meta?.SourceSystem ?? "Legacy External System",
                ImportedByName = string.IsNullOrWhiteSpace(log.ChangedBy) ? "Regional Officer" : log.ChangedBy!,
                ImportedAtUtc = log.ChangedAt,
                ImportedCount = meta?.ImportedCount ?? 0,
                SkippedDuplicateCount = meta?.SkippedDuplicateCount ?? 0,
                FailedCount = meta?.FailedCount ?? 0,
                LinkedClientCount = meta?.LinkedClientCount ?? 0,
                ServiceSummary = serviceSummary
            };
        }).ToList();

        var totalPages = totalCount == 0 ? 1 : (int)Math.Ceiling(totalCount / (double)safePageSize);

        return new LegacyImportBatchesPageDto
        {
            TotalCount = totalCount,
            Page = safePage,
            PageSize = safePageSize,
            TotalPages = totalPages,
            HasPreviousPage = safePage > 1,
            HasNextPage = safePage < totalPages,
            Items = items
        };
    }

    private sealed record EvaluatedRow(
        LegacyImportRowInputDto Input,
        LegacyImportRowValidationDto Validation,
        Dictionary<Guid, string> ResolvedScalarValues,
        Dictionary<Guid, List<Dictionary<string, string>>> ResolvedTabularValues,
        string? DerivedCallSign,
        string? DerivedStationClass,
        string? DerivedFrequencyBand);

    private sealed record BatchEvaluationContext(
        LegacyImportServiceSchemaDto? Schema,
        Dictionary<string, Guid> ApplicantSyncFields,
        List<LegacyImportOrphanChildRowDto> OrphanChildRows,
        List<EvaluatedRow> Rows);

    private async Task<BatchEvaluationContext> EvaluateBatchInternalAsync(
        Guid targetTenantId,
        Guid serviceId,
        Guid? serviceVariantId,
        IReadOnlyList<LegacyImportRowInputDto> rows,
        IReadOnlyList<LegacyImportOrphanChildRowDto>? orphanChildRows,
        CancellationToken cancellationToken)
    {
        var orphanList = orphanChildRows?.ToList() ?? new List<LegacyImportOrphanChildRowDto>();

        var service = await _context.Services
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(s => s.ServiceCategory)
            .Include(s => s.ServiceVariants)
            .FirstOrDefaultAsync(s => s.Id == serviceId && !s.IsDeleted, cancellationToken);

        var tenant = await _context.Tenants
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(t => t.Region)
            .FirstOrDefaultAsync(t => t.Id == targetTenantId && !t.IsDeleted, cancellationToken);

        var fieldOffices = await _context.FieldOffices
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(f => f.TenantId == targetTenantId && !f.IsDeleted && f.IsActive)
            .OrderBy(f => f.Category == FieldOfficeCategory.Main ? 0 : 1)
            .ThenBy(f => f.Name)
            .ToListAsync(cancellationToken);

        var defaultOffice = fieldOffices.Select(f => f.Name).FirstOrDefault()
            ?? tenant?.Name
            ?? "NTC Regional Office";

        if (service == null)
        {
            var missingSvcRows = rows.Select((row, idx) =>
            {
                var rowNo = row.RowNumber > 0 ? row.RowNumber : idx + 2;
                return new EvaluatedRow(
                    row,
                    new LegacyImportRowValidationDto
                    {
                        RowNumber = rowNo,
                        RecordKey = row.RecordKey?.Trim(),
                        Status = "Error",
                        Errors = new List<string> { "Selected service was not found in the active catalog." }
                    },
                    new Dictionary<Guid, string>(),
                    new Dictionary<Guid, List<Dictionary<string, string>>>(),
                    null,
                    null,
                    null);
            }).ToList();

            return new BatchEvaluationContext(null, new Dictionary<string, Guid>(), orphanList, missingSvcRows);
        }

        var explicitVariant = ResolveExplicitVariant(service.ServiceVariants, serviceVariantId);
        var activeVariants = (service.ServiceVariants ?? Array.Empty<ServiceVariant>())
            .Where(v => !v.IsDeleted)
            .OrderBy(v => v.Type == ServiceVariantType.New ? 0 : 1)
            .ThenBy(v => v.Description ?? v.Type.ToString())
            .ToList();

        var form = await _formRepository.GetFormByServiceIdAsync(
            service.Id,
            explicitVariant?.Id,
            null,
            cancellationToken);

        var variantFormByVariantId = new Dictionary<Guid, Form>();
        List<Form>? variantCustomForms = null;
        if (explicitVariant == null && activeVariants.Count > 0)
        {
            variantCustomForms = await LoadVariantCustomFormsAsync(service, form?.Id, cancellationToken);
            foreach (var vf in variantCustomForms)
            {
                if (vf.ServiceVariantId is Guid vid && vid != Guid.Empty && !variantFormByVariantId.ContainsKey(vid))
                {
                    variantFormByVariantId[vid] = vf;
                }
            }
        }

        var schema = LegacyImportFormSchemaResolver.Resolve(
            service,
            form,
            explicitVariant,
            fieldOffices.Select(f => f.Name).ToList(),
            variantCustomForms);

        var rulesByVariantCache = new Dictionary<Guid, Dictionary<Guid, LegacyImportFormSchemaResolver.LegacyImportResolvedFieldRule>>();
        Dictionary<Guid, LegacyImportFormSchemaResolver.LegacyImportResolvedFieldRule> GetRulesForRowVariant(ServiceVariant? rv)
        {
            var cacheKey = rv?.Id ?? Guid.Empty;
            if (!rulesByVariantCache.TryGetValue(cacheKey, out var cached))
            {
                var effectiveForm = rv != null && variantFormByVariantId.TryGetValue(rv.Id, out var vf)
                    ? vf
                    : form;
                cached = LegacyImportFormSchemaResolver.ResolveValidationRulesForVariant(service, effectiveForm, rv);
                rulesByVariantCache[cacheKey] = cached;
            }
            return cached;
        }

        var applicantSyncFields = LegacyImportFormSchemaResolver.ResolveApplicantSyncFieldMap(form);

        // Pre-load candidate numbers & emails for single-query duplicate & client matching
        var candidateNumbers = rows
            .SelectMany(r => new[] { r.FormNumber?.Trim(), r.LicenseNumber?.Trim() })
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Select(n => n!.ToLowerInvariant())
            .Distinct()
            .ToList();

        var existingDocMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (candidateNumbers.Count > 0)
        {
            var existingDocs = await _context.IssuedDocumentDetails
                .AsNoTracking()
                .IgnoreQueryFilters()
                .Include(d => d.Application)
                .Where(d => !d.IsDeleted &&
                    d.Application != null &&
                    !d.Application.IsDeleted &&
                    d.Application.TenantId == targetTenantId &&
                    ((d.FormNumber != null && candidateNumbers.Contains(d.FormNumber.ToLower())) ||
                     (d.LicenseNumber != null && candidateNumbers.Contains(d.LicenseNumber.ToLower()))))
                .Select(d => new { d.FormNumber, d.LicenseNumber, d.DocumentType, d.IssueDate })
                .ToListAsync(cancellationToken);

            foreach (var doc in existingDocs)
            {
                var summary = $"{doc.DocumentType} ({doc.LicenseNumber ?? doc.FormNumber}, issued {doc.IssueDate:yyyy-MM-dd})";
                if (!string.IsNullOrWhiteSpace(doc.FormNumber))
                {
                    existingDocMap[doc.FormNumber.Trim().ToLowerInvariant()] = summary;
                }
                if (!string.IsNullOrWhiteSpace(doc.LicenseNumber))
                {
                    existingDocMap[doc.LicenseNumber.Trim().ToLowerInvariant()] = summary;
                }
            }
        }

        var candidateEmails = rows
            .Select(r => r.Email?.Trim())
            .Where(e => !string.IsNullOrWhiteSpace(e))
            .Select(e => e!.ToLowerInvariant())
            .Distinct()
            .ToList();

        var usersByEmail = new Dictionary<string, (Guid Id, string Email)>(StringComparer.OrdinalIgnoreCase);
        if (candidateEmails.Count > 0)
        {
            var matchedUsers = await _context.Users
                .AsNoTracking()
                .IgnoreQueryFilters()
                .Where(u => !u.IsDeleted && u.Email != null && candidateEmails.Contains(u.Email.ToLower()))
                .Select(u => new { u.Id, u.Email })
                .ToListAsync(cancellationToken);

            foreach (var u in matchedUsers)
            {
                if (!string.IsNullOrWhiteSpace(u.Email))
                {
                    usersByEmail[u.Email.Trim().ToLowerInvariant()] = (u.Id, u.Email.Trim());
                }
            }
        }

        var seenNumbersInBatch = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var evaluated = new List<EvaluatedRow>(rows.Count);
        var categoryName = service.ServiceCategory?.Name ?? service.Group;

        for (int i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            var rowNo = row.RowNumber > 0 ? row.RowNumber : i + 2;
            var errors = new List<string>();
            var warnings = new List<string>();

            ServiceVariant? rowVariant = null;
            string variantLabel;
            if (activeVariants.Count == 0)
            {
                variantLabel = !string.IsNullOrWhiteSpace(row.TransactionType)
                    ? row.TransactionType.Trim()
                    : "Standard";
            }
            else if (!string.IsNullOrWhiteSpace(row.TransactionType))
            {
                var matched = MatchVariant(activeVariants, row.TransactionType!);
                if (matched != null)
                {
                    rowVariant = matched;
                    variantLabel = LegacyImportFormSchemaResolver.FormatVariantDisplayName(matched);
                }
                else
                {
                    variantLabel = row.TransactionType.Trim();
                    errors.Add($"Unknown Service Variant '{variantLabel}'. Select a valid option from the Service Variant dropdown.");
                }
            }
            else if (explicitVariant != null)
            {
                rowVariant = explicitVariant;
                variantLabel = LegacyImportFormSchemaResolver.FormatVariantDisplayName(explicitVariant);
            }
            else if (activeVariants.Count == 1)
            {
                rowVariant = activeVariants[0];
                variantLabel = LegacyImportFormSchemaResolver.FormatVariantDisplayName(activeVariants[0]);
            }
            else
            {
                variantLabel = string.Empty;
                var sampleOpts = activeVariants
                    .Take(5)
                    .Select(LegacyImportFormSchemaResolver.FormatVariantDisplayName)
                    .ToList();
                var moreSuffix = activeVariants.Count > 5 ? $", +{activeVariants.Count - 5} more" : string.Empty;
                errors.Add($"Service Variant is required. Select one of: {string.Join(", ", sampleOpts)}{moreSuffix}.");
            }

            var profile = IssuedDocumentTypeHelper.ResolveProfile(service.Code, service.Name, categoryName, variantLabel);
            var resolvedDocType = !string.IsNullOrWhiteSpace(row.DocumentType)
                ? row.DocumentType.Trim()
                : profile.CanonicalDocumentType;

            // 1. Resolve Field Office
            var resolvedOffice = defaultOffice;
            if (!string.IsNullOrWhiteSpace(row.FieldOffice))
            {
                var foInput = row.FieldOffice.Trim();
                var matchedFo = fieldOffices.FirstOrDefault(f =>
                    string.Equals(f.Name, foInput, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(f.Code, foInput, StringComparison.OrdinalIgnoreCase));
                resolvedOffice = matchedFo != null ? matchedFo.Name : foInput;
            }

            // 2. Validate Grantee
            var isCompany = string.Equals(row.ApplicantType?.Trim(), "Company", StringComparison.OrdinalIgnoreCase);
            string granteeName;
            if (isCompany)
            {
                granteeName = (row.CompanyName ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(granteeName))
                {
                    errors.Add("Company / Business Name is required when Applicant Type is Company.");
                }
            }
            else
            {
                var first = (row.FirstName ?? string.Empty).Trim();
                var last = (row.LastName ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(first) || string.IsNullOrWhiteSpace(last))
                {
                    errors.Add("First Name and Last Name are required when Applicant Type is Individual.");
                }
                granteeName = string.Join(" ", new[] { first, row.MiddleName?.Trim(), last, row.Suffix?.Trim() }
                    .Where(p => !string.IsNullOrWhiteSpace(p)));
            }

            // 3. Validate Document / Control Number & Record Key
            var cleanForm = row.FormNumber?.Trim();
            var cleanLicense = row.LicenseNumber?.Trim();
            var primaryNumber = !string.IsNullOrWhiteSpace(cleanLicense) ? cleanLicense : cleanForm;
            if (string.IsNullOrWhiteSpace(primaryNumber))
            {
                errors.Add("At least one of Permit/Form No. or License/Certificate No. is required.");
            }

            var effectiveRecordKey = !string.IsNullOrWhiteSpace(row.RecordKey)
                ? row.RecordKey!.Trim()
                : (!string.IsNullOrWhiteSpace(primaryNumber) ? primaryNumber! : $"ROW-{rowNo}");

            // 4. Validate Dates
            DateTime? parsedIssue = null;
            if (!TryParseFlexibleDate(row.IssueDate, out var issueDt))
            {
                errors.Add(string.IsNullOrWhiteSpace(row.IssueDate)
                    ? "Issue Date is required."
                    : $"Invalid Issue Date '{row.IssueDate.Trim()}'. Use YYYY-MM-DD or MM/DD/YYYY.");
            }
            else
            {
                parsedIssue = issueDt;
            }

            DateTime? parsedExpiry = null;
            if (!string.IsNullOrWhiteSpace(row.ExpiryDate))
            {
                if (!TryParseFlexibleDate(row.ExpiryDate, out var expDt))
                {
                    errors.Add($"Invalid Expiry Date '{row.ExpiryDate.Trim()}'. Use YYYY-MM-DD or MM/DD/YYYY.");
                }
                else
                {
                    parsedExpiry = expDt;
                    if (parsedIssue.HasValue && expDt.Date < parsedIssue.Value.Date)
                    {
                        errors.Add("Expiry Date cannot be earlier than Issue Date.");
                    }
                }
            }

            // 5. Validate Service-Specific Scalar Form Builder Fields (100% Form Builder rule parity)
            var rowRules = GetRulesForRowVariant(rowVariant);
            var resolvedScalarValues = new Dictionary<Guid, string>();
            var serviceVariantTargetLabel = rowVariant != null
                ? $"{service.Name} ({variantLabel})"
                : service.Name;

            // Pre-extract raw submitted scalar values for inter-field dependency evaluation
            var rawScalarByFieldId = new Dictionary<Guid, string>();
            var rowDependencyLookup = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var scalar in schema.ScalarFields)
            {
                var rawVal = ReadSubmittedScalarValue(row.FormFieldValues, scalar);
                if (!string.IsNullOrWhiteSpace(rawVal))
                {
                    var trimmed = rawVal.Trim();
                    rawScalarByFieldId[scalar.FieldId] = trimmed;
                    rowDependencyLookup[scalar.FieldId.ToString()] = trimmed;
                    if (!string.IsNullOrWhiteSpace(scalar.Key)) rowDependencyLookup[scalar.Key] = trimmed;
                    if (!string.IsNullOrWhiteSpace(scalar.Label))
                    {
                        rowDependencyLookup[scalar.Label] = trimmed;
                        var normLbl = NormalizeToken(scalar.Label);
                        if (normLbl.Length > 0) rowDependencyLookup[normLbl] = trimmed;
                    }
                }
            }

            foreach (var scalar in schema.ScalarFields)
            {
                rawScalarByFieldId.TryGetValue(scalar.FieldId, out var rawVal);

                if (!rowRules.TryGetValue(scalar.FieldId, out var scalarRule))
                {
                    // Field is not applicable/visible for this row's Service Variant; keep value only if provided
                    if (!string.IsNullOrWhiteSpace(rawVal))
                    {
                        resolvedScalarValues[scalar.FieldId] = rawVal;
                    }
                    continue;
                }

                var isVisibleForRow = LegacyImportFormSchemaResolver.EvaluateRowFieldDependencies(
                    scalarRule.SectionVisibilityCondition,
                    scalarRule.FieldVisibilityCondition,
                    rowDependencyLookup);

                if (!isVisibleForRow)
                {
                    continue;
                }

                if (string.IsNullOrWhiteSpace(rawVal))
                {
                    if (scalarRule.IsRequired)
                    {
                        errors.Add($"{scalarRule.Label} is required for {serviceVariantTargetLabel}.");
                    }
                    continue;
                }

                LegacyImportFormSchemaResolver.ValidateAndNormalizeScalarValue(
                    scalarRule,
                    rawVal,
                    out var normalizedVal,
                    out var scalarErrors);

                if (scalarErrors.Count > 0)
                {
                    errors.AddRange(scalarErrors);
                }

                resolvedScalarValues[scalar.FieldId] = normalizedVal;
            }

            // 6. Validate Service-Specific 1-to-Many Tabular (Equipment / Particulars / Frequencies) Fields
            var resolvedTabularValues = new Dictionary<Guid, List<Dictionary<string, string>>>();
            var tabularSummaries = new List<string>();
            int childEquipmentRowCount = 0;

            foreach (var tabular in schema.TabularFields)
            {
                var rawChildRows = ReadSubmittedTabularRows(row.TabularFieldRows, tabular);
                var nonEmptyRows = rawChildRows
                    .Where(r => r != null && r.Values.Any(v => !string.IsNullOrWhiteSpace(v)))
                    .ToList();

                if (!rowRules.TryGetValue(tabular.FieldId, out var tabularRule))
                {
                    continue;
                }

                var isTabularVisibleForRow = LegacyImportFormSchemaResolver.EvaluateRowFieldDependencies(
                    tabularRule.SectionVisibilityCondition,
                    tabularRule.FieldVisibilityCondition,
                    rowDependencyLookup);

                if (!isTabularVisibleForRow)
                {
                    continue;
                }

                var effectiveMinRows = Math.Max(tabularRule.MinRows ?? 0, tabularRule.IsRequired ? 1 : 0);
                if (nonEmptyRows.Count < effectiveMinRows)
                {
                    errors.Add(effectiveMinRows == 1
                        ? $"At least one row in '{tabular.SheetName}' is required for {serviceVariantTargetLabel}."
                        : $"At least {effectiveMinRows} rows in '{tabular.SheetName}' are required for {serviceVariantTargetLabel} (found {nonEmptyRows.Count}).");
                    if (nonEmptyRows.Count == 0)
                    {
                        continue;
                    }
                }

                if (tabularRule.MaxRows.HasValue && nonEmptyRows.Count > tabularRule.MaxRows.Value)
                {
                    errors.Add($"'{tabular.SheetName}' allows at most {tabularRule.MaxRows.Value} row(s) (found {nonEmptyRows.Count}).");
                }

                if (nonEmptyRows.Count == 0)
                {
                    continue;
                }

                var effectiveColumns = tabularRule.TabularColumns.Count > 0
                    ? tabularRule.TabularColumns
                    : tabular.Columns;

                var cleanedRows = new List<Dictionary<string, string>>(nonEmptyRows.Count);
                for (int rIdx = 0; rIdx < nonEmptyRows.Count; rIdx++)
                {
                    var childRow = nonEmptyRows[rIdx];
                    var normalizedChild = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

                    foreach (var col in effectiveColumns)
                    {
                        var cellVal = LegacyImportFormSchemaResolver.ReadCellValue(childRow, col);
                        if (string.IsNullOrWhiteSpace(cellVal))
                        {
                            if (col.IsRequired)
                            {
                                errors.Add($"{tabular.SheetName} (item #{rIdx + 1}): {col.Label} is required.");
                            }
                            normalizedChild[col.Key] = string.Empty;
                            continue;
                        }

                        if (col.AllowedOptions.Count > 0)
                        {
                            var matchedOpt = col.AllowedOptions.FirstOrDefault(o =>
                                string.Equals(o, cellVal, StringComparison.OrdinalIgnoreCase));
                            if (matchedOpt != null)
                            {
                                cellVal = matchedOpt;
                            }
                            else
                            {
                                var previewOpts = string.Join(", ", col.AllowedOptions.Take(6));
                                errors.Add($"{tabular.SheetName} (item #{rIdx + 1}): {col.Label} '{cellVal}' is not a valid option. Allowed: {previewOpts}.");
                            }
                        }

                        var colType = (col.ColumnType ?? "text").Trim().ToLowerInvariant();
                        if (colType is "number" or "numeric" or "integer" or "decimal")
                        {
                            if (!double.TryParse(cellVal.Replace(",", string.Empty), NumberStyles.Float, CultureInfo.InvariantCulture, out _))
                            {
                                errors.Add($"{tabular.SheetName} (item #{rIdx + 1}): {col.Label} '{cellVal}' must be a valid number.");
                            }
                        }
                        else if (colType == "date")
                        {
                            if (LegacyImportFormSchemaResolver.TryParseFlexibleDateValue(cellVal, out var colDt))
                            {
                                cellVal = colDt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                            }
                            else
                            {
                                errors.Add($"{tabular.SheetName} (item #{rIdx + 1}): {col.Label} '{cellVal}' is not a valid date.");
                            }
                        }

                        normalizedChild[col.Key] = cellVal;
                    }

                    // Preserve any non-empty unmapped properties
                    foreach (var kvp in childRow)
                    {
                        if (!normalizedChild.ContainsKey(kvp.Key) && !string.IsNullOrWhiteSpace(kvp.Value))
                        {
                            normalizedChild[kvp.Key] = kvp.Value.Trim();
                        }
                    }

                    cleanedRows.Add(normalizedChild);
                }

                resolvedTabularValues[tabular.FieldId] = cleanedRows;
                childEquipmentRowCount += cleanedRows.Count;
                tabularSummaries.Add($"{tabular.Label}: {cleanedRows.Count} {(cleanedRows.Count == 1 ? "row" : "rows")}");
            }

            // 7. Derive CallSign / StationClass / FrequencyBand from Form Builder fields when not directly on row
            var derivedCallSign = !string.IsNullOrWhiteSpace(row.CallSign)
                ? row.CallSign.Trim()
                : FindScalarValueByKeywords(schema.ScalarFields, resolvedScalarValues, "call sign", "callsign");

            var derivedStationClass = !string.IsNullOrWhiteSpace(row.StationClass)
                ? row.StationClass.Trim()
                : FindScalarValueByKeywords(schema.ScalarFields, resolvedScalarValues, "class of station", "station class", "amateur class");

            var derivedFrequencyBand = !string.IsNullOrWhiteSpace(row.FrequencyBand)
                ? row.FrequencyBand.Trim()
                : FindScalarValueByKeywords(schema.ScalarFields, resolvedScalarValues, "frequency band", "assigned frequency", "frequency");

            if (string.IsNullOrWhiteSpace(derivedFrequencyBand) && resolvedTabularValues.Count > 0)
            {
                var freqValues = CollectTabularFrequencies(schema.TabularFields, resolvedTabularValues);
                if (freqValues.Count > 0)
                {
                    derivedFrequencyBand = TabularFieldPayloadHelper.JoinWithOverflowSummary(
                        freqValues,
                        separator: ", ",
                        maxInlineItems: 10,
                        totalRowCountOverride: freqValues.Count,
                        itemNoun: "frequencies");
                }
            }

            // 8. Client Account Email Match
            Guid? matchedUserId = null;
            string? matchedUserEmail = null;
            if (!string.IsNullOrWhiteSpace(row.Email) &&
                usersByEmail.TryGetValue(row.Email.Trim().ToLowerInvariant(), out var matchedUser))
            {
                matchedUserId = matchedUser.Id;
                matchedUserEmail = matchedUser.Email;
            }

            // 9. Duplicate Check (Database + Within Same File)
            string? duplicateSummary = null;
            var checkKeys = new[] { cleanForm, cleanLicense }
                .Where(k => !string.IsNullOrWhiteSpace(k))
                .Select(k => k!.ToLowerInvariant())
                .Distinct()
                .ToList();

            foreach (var key in checkKeys)
            {
                if (existingDocMap.TryGetValue(key, out var existingSummary))
                {
                    duplicateSummary = $"Already exists in EDGE: {existingSummary}";
                    break;
                }
                if (seenNumbersInBatch.TryGetValue(key, out var prevRowNo))
                {
                    duplicateSummary = $"Duplicate number within uploaded file (matches row #{prevRowNo}).";
                    break;
                }
            }

            if (errors.Count == 0 && duplicateSummary == null)
            {
                foreach (var key in checkKeys)
                {
                    seenNumbersInBatch[key] = rowNo;
                }
            }

            var status = errors.Count > 0
                ? "Error"
                : (duplicateSummary != null ? "Duplicate" : "Valid");

            if (duplicateSummary != null)
            {
                warnings.Add(duplicateSummary);
            }
            if (matchedUserId.HasValue)
            {
                warnings.Add($"Will link to existing Client Portal account ({matchedUserEmail}).");
            }

            evaluated.Add(new EvaluatedRow(
                row,
                new LegacyImportRowValidationDto
                {
                    RowNumber = rowNo,
                    RecordKey = effectiveRecordKey,
                    Status = status,
                    ResolvedServiceId = service.Id,
                    ResolvedServiceName = service.Name,
                    ResolvedServiceVariantId = rowVariant?.Id,
                    ResolvedTransactionType = variantLabel,
                    ResolvedDocumentType = resolvedDocType,
                    ResolvedFieldOffice = resolvedOffice,
                    PrimaryNumber = primaryNumber,
                    GranteeName = string.IsNullOrWhiteSpace(granteeName) ? null : granteeName,
                    ParsedIssueDate = parsedIssue,
                    ParsedExpiryDate = parsedExpiry,
                    MatchedClientUserId = matchedUserId,
                    MatchedClientEmail = matchedUserEmail,
                    DuplicateExistingRecordSummary = duplicateSummary,
                    ScalarFieldsCapturedCount = resolvedScalarValues.Count,
                    ChildEquipmentRowCount = childEquipmentRowCount,
                    TabularSummaries = tabularSummaries,
                    Errors = errors,
                    Warnings = warnings
                },
                resolvedScalarValues,
                resolvedTabularValues,
                derivedCallSign,
                derivedStationClass,
                derivedFrequencyBand));
        }

        return new BatchEvaluationContext(schema, applicantSyncFields, orphanList, evaluated);
    }

    private void AddSyncFieldIfPresent(
        Guid formSubmissionId,
        Dictionary<string, Guid> syncFields,
        HashSet<Guid> persistedFieldIds,
        string role,
        string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        if (!syncFields.TryGetValue(role, out var fieldId)) return;
        if (!persistedFieldIds.Add(fieldId)) return;

        _context.FormFieldValues.Add(new FormFieldValue
        {
            Id = Guid.NewGuid(),
            FormSubmissionId = formSubmissionId,
            FieldId = fieldId,
            Value = value.Trim()
        });
    }

    private static LegacyImportValidationResultDto BuildValidationResult(BatchEvaluationContext eval)
    {
        var dtoRows = eval.Rows.Select(e => e.Validation).ToList();
        return new LegacyImportValidationResultDto
        {
            ServiceId = eval.Schema?.ServiceId,
            ServiceName = eval.Schema?.ServiceName,
            ServiceVariantId = eval.Schema?.SelectedVariantId,
            ServiceVariantName = eval.Schema?.SelectedVariantName,
            TotalRows = dtoRows.Count,
            ValidCount = dtoRows.Count(r => string.Equals(r.Status, "Valid", StringComparison.OrdinalIgnoreCase)),
            DuplicateCount = dtoRows.Count(r => string.Equals(r.Status, "Duplicate", StringComparison.OrdinalIgnoreCase)),
            ErrorCount = dtoRows.Count(r => string.Equals(r.Status, "Error", StringComparison.OrdinalIgnoreCase)),
            MatchedClientCount = dtoRows.Count(r => r.MatchedClientUserId.HasValue),
            TotalChildRows = dtoRows.Sum(r => r.ChildEquipmentRowCount),
            OrphanChildRows = eval.OrphanChildRows,
            Rows = dtoRows
        };
    }

    private static string? ReadSubmittedScalarValue(
        Dictionary<string, string>? submitted,
        LegacyImportScalarFieldSchemaDto scalar)
    {
        if (submitted == null || submitted.Count == 0) return null;

        var idKey = scalar.FieldId.ToString();
        if (submitted.TryGetValue(idKey, out var direct) && !string.IsNullOrWhiteSpace(direct))
        {
            return direct;
        }

        foreach (var kvp in submitted)
        {
            if (string.Equals(kvp.Key, idKey, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(kvp.Key, scalar.Key, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(kvp.Key, scalar.Label, StringComparison.OrdinalIgnoreCase) ||
                NormalizeToken(kvp.Key) == NormalizeToken(scalar.Label))
            {
                if (!string.IsNullOrWhiteSpace(kvp.Value))
                {
                    return kvp.Value;
                }
            }
        }

        return null;
    }

    private static List<Dictionary<string, string>> ReadSubmittedTabularRows(
        Dictionary<string, List<Dictionary<string, string>>>? submitted,
        LegacyImportTabularFieldSchemaDto tabular)
    {
        if (submitted == null || submitted.Count == 0) return new List<Dictionary<string, string>>();

        var idKey = tabular.FieldId.ToString();
        if (submitted.TryGetValue(idKey, out var direct) && direct != null)
        {
            return direct;
        }

        foreach (var kvp in submitted)
        {
            if (kvp.Value == null) continue;
            if (string.Equals(kvp.Key, idKey, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(kvp.Key, tabular.SheetName, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(kvp.Key, tabular.Key, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(kvp.Key, tabular.Label, StringComparison.OrdinalIgnoreCase) ||
                NormalizeToken(kvp.Key) == NormalizeToken(tabular.SheetName) ||
                NormalizeToken(kvp.Key) == NormalizeToken(tabular.Label))
            {
                return kvp.Value;
            }
        }

        return new List<Dictionary<string, string>>();
    }

    private static string? FindScalarValueByKeywords(
        List<LegacyImportScalarFieldSchemaDto> scalars,
        Dictionary<Guid, string> values,
        params string[] keywords)
    {
        foreach (var scalar in scalars)
        {
            if (!values.TryGetValue(scalar.FieldId, out var val) || string.IsNullOrWhiteSpace(val))
            {
                continue;
            }

            var labelLower = scalar.Label.ToLowerInvariant();
            if (keywords.Any(kw => labelLower.Contains(kw, StringComparison.Ordinal)))
            {
                return val.Trim();
            }
        }

        return null;
    }

    private static List<string> CollectTabularFrequencies(
        List<LegacyImportTabularFieldSchemaDto> tabularFields,
        Dictionary<Guid, List<Dictionary<string, string>>> resolvedTabularValues)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<string>();

        foreach (var tab in tabularFields)
        {
            if (!resolvedTabularValues.TryGetValue(tab.FieldId, out var rows) || rows.Count == 0)
            {
                continue;
            }

            var freqCols = tab.Columns.Where(c =>
            {
                var l = $"{c.Key} {c.Label}".ToLowerInvariant();
                return l.Contains("freq", StringComparison.Ordinal) &&
                       !l.Contains("tolerance", StringComparison.Ordinal) &&
                       !l.Contains("power", StringComparison.Ordinal);
            }).ToList();

            if (freqCols.Count == 0) continue;

            foreach (var row in rows)
            {
                foreach (var col in freqCols)
                {
                    var val = LegacyImportFormSchemaResolver.ReadCellValue(row, col);
                    if (!string.IsNullOrWhiteSpace(val) && seen.Add(val))
                    {
                        list.Add(val);
                    }
                }
            }
        }

        return list;
    }

    private async Task<List<Form>> LoadVariantCustomFormsAsync(
        Service service,
        Guid? baseFormId,
        CancellationToken cancellationToken)
    {
        var activeVariantIds = (service.ServiceVariants ?? Array.Empty<ServiceVariant>())
            .Where(v => !v.IsDeleted)
            .Select(v => v.Id)
            .ToList();

        if (activeVariantIds.Count == 0)
        {
            return new List<Form>();
        }

        var result = new List<Form>();
        var seenFormIds = new HashSet<Guid>();
        if (baseFormId.HasValue && baseFormId.Value != Guid.Empty)
        {
            seenFormIds.Add(baseFormId.Value);
        }

        foreach (var variantId in activeVariantIds)
        {
            var variantForm = await _formRepository.GetFormByServiceIdAsync(
                service.Id,
                variantId,
                null,
                cancellationToken);

            if (variantForm != null &&
                variantForm.ServiceVariantId == variantId &&
                variantForm.IsActive &&
                seenFormIds.Add(variantForm.Id))
            {
                result.Add(variantForm);
            }
        }

        return result;
    }

    private static ServiceVariant? ResolveExplicitVariant(
        ICollection<ServiceVariant>? variants,
        Guid? explicitVariantId)
    {
        if (!explicitVariantId.HasValue || explicitVariantId.Value == Guid.Empty) return null;
        if (variants == null || variants.Count == 0) return null;

        return variants.FirstOrDefault(v => !v.IsDeleted && v.Id == explicitVariantId.Value);
    }

    private static ServiceVariant? MatchVariant(IReadOnlyList<ServiceVariant> active, string transactionType)
    {
        if (active.Count == 0 || string.IsNullOrWhiteSpace(transactionType)) return null;

        var trimmed = transactionType.Trim();

        // 1. Exact case-insensitive match on formatted dropdown display name (e.g. "Class A (New)" or "Renewal")
        var byDisplay = active.FirstOrDefault(v =>
            string.Equals(LegacyImportFormSchemaResolver.FormatVariantDisplayName(v), trimmed, StringComparison.OrdinalIgnoreCase));
        if (byDisplay != null) return byDisplay;

        // 2. Exact case-insensitive match on raw Description
        var byDesc = active.Where(v =>
            !string.IsNullOrWhiteSpace(v.Description) &&
            string.Equals(v.Description.Trim(), trimmed, StringComparison.OrdinalIgnoreCase)).ToList();
        if (byDesc.Count == 1) return byDesc[0];

        // 3. Exact case-insensitive match on ServiceVariantType enum / friendly label (only when unambiguous)
        static string GetFriendlyTypeLabel(ServiceVariantType t) => t switch
        {
            ServiceVariantType.NA => string.Empty,
            ServiceVariantType.FirstTaker => "First Taker",
            ServiceVariantType.CivicActionGroup => "Civic Action Group",
            _ => t.ToString()
        };

        var byType = active.Where(v =>
            v.Type != ServiceVariantType.NA &&
            (string.Equals(v.Type.ToString(), trimmed, StringComparison.OrdinalIgnoreCase) ||
             string.Equals(GetFriendlyTypeLabel(v.Type), trimmed, StringComparison.OrdinalIgnoreCase))).ToList();
        if (byType.Count == 1) return byType[0];

        // 4. Normalized alphanumeric match (ignores spacing/punctuation differences) when unambiguous
        var targetNorm = NormalizeToken(trimmed);
        if (targetNorm.Length > 0)
        {
            var byNorm = active.Where(v =>
                NormalizeToken(LegacyImportFormSchemaResolver.FormatVariantDisplayName(v)) == targetNorm ||
                (!string.IsNullOrWhiteSpace(v.Description) && NormalizeToken(v.Description) == targetNorm)).ToList();
            if (byNorm.Count == 1) return byNorm[0];
        }

        return null;
    }

    private static bool TryParseFlexibleDate(string? raw, out DateTime parsed)
    {
        parsed = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var trimmed = raw.Trim();

        // Excel numeric serial date support (e.g., 45292 -> 2024-01-01)
        if (double.TryParse(trimmed, NumberStyles.Float, CultureInfo.InvariantCulture, out var serial) &&
            serial >= 20000 && serial <= 80000)
        {
            parsed = new DateTime(1899, 12, 30, 0, 0, 0, DateTimeKind.Utc).AddDays(Math.Floor(serial));
            return true;
        }

        if (DateTime.TryParseExact(trimmed, DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var exact))
        {
            parsed = DateTime.SpecifyKind(exact.Date, DateTimeKind.Utc);
            return true;
        }

        if (DateTime.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var general))
        {
            parsed = DateTime.SpecifyKind(general.Date, DateTimeKind.Utc);
            return true;
        }

        return false;
    }

    private static string ComposeFullAddress(LegacyImportRowInputDto row)
    {
        var street = row.StreetAddress?.Trim();
        var barangay = row.Barangay?.Trim();
        var city = row.CityMunicipality?.Trim();
        var province = row.Province?.Trim();
        var region = row.Region?.Trim();
        var zip = row.ZipCode?.Trim();

        var parts = new List<string>();
        if (!string.IsNullOrWhiteSpace(street)) parts.Add(street);
        if (!string.IsNullOrWhiteSpace(barangay))
        {
            var hasPrefix = barangay.StartsWith("Brgy", StringComparison.OrdinalIgnoreCase)
                || barangay.StartsWith("Barangay", StringComparison.OrdinalIgnoreCase);
            parts.Add(hasPrefix ? barangay : $"Brgy. {barangay}");
        }
        if (!string.IsNullOrWhiteSpace(city)) parts.Add(city);
        if (!string.IsNullOrWhiteSpace(province)) parts.Add(province);
        if (!string.IsNullOrWhiteSpace(region)) parts.Add(region);
        if (!string.IsNullOrWhiteSpace(zip)) parts.Add(zip);

        if (parts.Count > 0)
        {
            return string.Join(", ", parts);
        }

        return (row.Address ?? string.Empty).Trim();
    }

    private static string NormalizeBarangayLookupName(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var s = raw.Trim();
        if (s.StartsWith("Barangay ", StringComparison.OrdinalIgnoreCase))
        {
            s = s[9..].Trim();
        }
        else if (s.StartsWith("Brgy. ", StringComparison.OrdinalIgnoreCase))
        {
            s = s[6..].Trim();
        }
        else if (s.StartsWith("Brgy ", StringComparison.OrdinalIgnoreCase))
        {
            s = s[5..].Trim();
        }
        return s.ToLowerInvariant();
    }

    private static Guid? MatchBarangayId(
        IReadOnlyList<Barangay> candidates,
        string? barangay,
        string? city,
        string? province,
        string? region)
    {
        var normBrgy = NormalizeBarangayLookupName(barangay);
        if (string.IsNullOrEmpty(normBrgy) || candidates.Count == 0) return null;

        var matching = candidates
            .Where(b => string.Equals(b.Name.Trim(), normBrgy, StringComparison.OrdinalIgnoreCase))
            .ToList();

        if (matching.Count == 0) return null;
        if (matching.Count == 1) return matching[0].Id;

        if (!string.IsNullOrWhiteSpace(city))
        {
            var cityNorm = NormalizeToken(city);
            var byCity = matching.Where(b =>
                b.Municipality != null &&
                (NormalizeToken(b.Municipality.Name) == cityNorm ||
                 NormalizeToken(b.Municipality.Name).Contains(cityNorm, StringComparison.Ordinal) ||
                 cityNorm.Contains(NormalizeToken(b.Municipality.Name), StringComparison.Ordinal))).ToList();
            if (byCity.Count == 1) return byCity[0].Id;
            if (byCity.Count > 1) matching = byCity;
        }

        if (!string.IsNullOrWhiteSpace(province))
        {
            var provNorm = NormalizeToken(province);
            var byProv = matching.Where(b =>
                b.Municipality?.Province != null &&
                NormalizeToken(b.Municipality.Province.Name) == provNorm).ToList();
            if (byProv.Count == 1) return byProv[0].Id;
            if (byProv.Count > 1) matching = byProv;
        }

        if (!string.IsNullOrWhiteSpace(region))
        {
            var regNorm = NormalizeToken(region);
            var byReg = matching.Where(b =>
                b.Municipality?.Province?.Region != null &&
                (NormalizeToken(b.Municipality.Province.Region.Name) == regNorm ||
                 NormalizeToken(b.Municipality.Province.Region.Code) == regNorm)).ToList();
            if (byReg.Count > 0) return byReg[0].Id;
        }

        return matching[0].Id;
    }

    private static string NormalizeToken(string s)
    {
        return new string((s ?? string.Empty).Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
    }

    private static string SanitizeCodeSegment(string raw)
    {
        var clean = new string(raw.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        return string.IsNullOrWhiteSpace(clean) ? "REG" : (clean.Length > 8 ? clean[..8] : clean);
    }

    private static string Truncate(string value, int maxLength)
    {
        return value.Length <= maxLength ? value : value[..maxLength];
    }

    private static BatchAuditMetadata? TryDeserializeBatchMeta(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            return JsonSerializer.Deserialize<BatchAuditMetadata>(json);
        }
        catch
        {
            return null;
        }
    }

    private sealed class BatchAuditMetadata
    {
        public string BatchCode { get; set; } = string.Empty;
        public string SourceSystem { get; set; } = string.Empty;
        public int ImportedCount { get; set; }
        public int SkippedDuplicateCount { get; set; }
        public int FailedCount { get; set; }
        public int LinkedClientCount { get; set; }
        public Dictionary<string, int> Services { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    }
}

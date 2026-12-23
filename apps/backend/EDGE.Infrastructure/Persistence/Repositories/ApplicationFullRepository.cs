using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Domain.Authorization;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Persistence.Repositories;

public class ApplicationFullRepository : IApplicationFullRepository
{
    private readonly ApplicationDbContext _context;

    public ApplicationFullRepository(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(Domain.Entities.Application application, CancellationToken cancellationToken = default)
    {
        await _context.Applications.AddAsync(application, cancellationToken);
    }

    public async Task<Domain.Entities.Application?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.Applications
            .FirstOrDefaultAsync(a => a.Id == id, cancellationToken);
    }

    public Task<Domain.Entities.Application?> GetByIdWithDetailsAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return GetByIdWithDetailsAsync(id, false, cancellationToken);
    }

    public async Task<Domain.Entities.Application?> GetByIdWithDetailsAsync(Guid id, bool asNoTracking, CancellationToken cancellationToken = default)
    {
        var query = _context.Applications.AsQueryable();
        if (asNoTracking)
        {
            query = query.AsNoTrackingWithIdentityResolution();
        }

        return await query
            .AsSplitQuery()
            .Include(a => a.User)
                .ThenInclude(u => u!.CompanyDetail)
                    .ThenInclude(cd => cd!.Barangay)
                        .ThenInclude(b => b!.Municipality)
                            .ThenInclude(m => m!.Province)
                                .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
                        .ThenInclude(ad => ad!.CompanyDetail)
                            .ThenInclude(cd => cd!.Barangay)
                                .ThenInclude(b => b!.Municipality)
                                    .ThenInclude(m => m!.Province)
                                        .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
                        .ThenInclude(ad => ad!.Barangay)
                            .ThenInclude(b => b!.Municipality)
                                .ThenInclude(m => m!.Province)
                                    .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.CompanyDetail)
                        .ThenInclude(cd => cd!.Barangay)
                            .ThenInclude(b => b!.Municipality)
                                .ThenInclude(m => m!.Province)
                                    .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.CompanyDetail)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.Service)
                        .ThenInclude(s => s!.ServiceCategory)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ServiceVariant)
                        .ThenInclude(sv => sv!.ServiceVariantElements)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.SecondaryServiceVariant)
                        .ThenInclude(sv => sv!.ServiceVariantElements)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.FormSubmission)
                        .ThenInclude(fs => fs!.FieldValues)
                            .ThenInclude(fv => fv!.Field)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.FormSubmission)
                        .ThenInclude(fs => fs!.Form)
                            .ThenInclude(f => f!.Sections)
                                .ThenInclude(s => s.SectionFields)
                                    .ThenInclude(sf => sf.Field)
            .Include(a => a.ApplicationRequirements)
                .ThenInclude(ar => ar.StoredFile)
            .Include(a => a.ApplicationRequirements)
                .ThenInclude(ar => ar.Requirement)
            .Include(a => a.ApplicationRequirements)
                .ThenInclude(ar => ar.ServiceVariantRequirement)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues)
                    .ThenInclude(fv => fv.Field)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.Form)
                    .ThenInclude(f => f!.Sections)
                        .ThenInclude(s => s.SectionFields)
                            .ThenInclude(sf => sf.Field)
            .Include(a => a.StatementsOfAccount)
                .ThenInclude(s => s.LineItems)
            .Include(a => a.StatementsOfAccount)
                .ThenInclude(s => s.Histories)
            .Include(a => a.StatementsOfAccount)
                .ThenInclude(s => s.SoaNote)
            .Include(a => a.OrdersOfPayment)
                .ThenInclude(o => o.Histories)
            .Include(a => a.IssuedDocumentDetails)
            .Include(a => a.Renewals)
            .Include(a => a.RenewedFromApplication)
            .Include(a => a.Histories)
            .Include(a => a.CorrectionAuditTrails)
            .Include(a => a.Tenant)
                .ThenInclude(t => t!.Region)
            .Include(a => a.Region)
            .Include(a => a.Schedule)
            .FirstOrDefaultAsync(a => a.Id == id, cancellationToken);
    }

    public async Task<List<Domain.Entities.Application>> GetUserDraftsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await GetUserDraftsAsync(new List<Guid> { userId }, cancellationToken);
    }

    public async Task<List<Domain.Entities.Application>> GetUserDraftsAsync(List<Guid> userIds, CancellationToken cancellationToken = default)
    {
        if (userIds == null || userIds.Count == 0)
        {
            return new List<Domain.Entities.Application>();
        }

        return await _context.Applications
            .AsSplitQuery()
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.CompanyDetail)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.Service)
                        .ThenInclude(s => s!.ServiceCategory)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ServiceVariant)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.SecondaryServiceVariant)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues.Where(fv =>
                    fv.Field != null &&
                    fv.Field.FieldType != "spreadsheet" &&
                    fv.Field.FieldType != "repeater" &&
                    (fv.Field.Label.ToLower().Contains("element") ||
                     fv.Field.Label.ToLower().Contains("class option") ||
                     fv.Field.Label.ToLower().Contains("type of certificate"))))
                    .ThenInclude(fv => fv.Field)
            .Where(a => a.UserId.HasValue && userIds.Contains(a.UserId.Value) && a.Status == ApplicationStatus.Draft)
            .OrderByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<Domain.Entities.Application>> GetUserApplicationsAsync(Guid userId, ApplicationStatus? status = null, CancellationToken cancellationToken = default)
    {
        var query = _context.Applications
            .AsSplitQuery()
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues)
                    .ThenInclude(fv => fv.Field)
            .Where(a => a.UserId == userId);

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        return await query
            .OrderByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<Domain.Entities.Application>> GetAllApplicationsAsync(ApplicationStatus? status = null, string? queueTab = null, string? scope = null, CancellationToken cancellationToken = default)
    {
        var query = _context.Applications
            .AsSplitQuery()
            .Include(a => a.User)
                .ThenInclude(u => u!.CompanyDetail)
                    .ThenInclude(cd => cd!.Barangay)
                        .ThenInclude(b => b!.Municipality)
                            .ThenInclude(m => m!.Province)
                                .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
                        .ThenInclude(ad => ad!.CompanyDetail)
                            .ThenInclude(cd => cd!.Barangay)
                                .ThenInclude(b => b!.Municipality)
                                    .ThenInclude(m => m!.Province)
                                        .ThenInclude(p => p!.Region)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.CompanyDetail)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues)
                    .ThenInclude(fv => fv.Field)
            .Include(a => a.StatementsOfAccount)
                .ThenInclude(s => s.LineItems)
            .Include(a => a.StatementsOfAccount)
                .ThenInclude(s => s.SoaNote)
            .Include(a => a.OrdersOfPayment)
            .Include(a => a.Histories)
            .Include(a => a.CorrectionAuditTrails)
            .AsNoTracking()
            .AsQueryable();

        // Agency portal feed never shows unsubmitted client Drafts nor archived applications
        query = query.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(queueTab))
        {
            var tab = queueTab.Trim().ToLowerInvariant();
            if (tab == "issuance")
            {
                query = query.Where(a => a.Status == ApplicationStatus.ForIssuance);
            }
            else if (tab == "pending")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.PendingPayment || a.Status == ApplicationStatus.ForIssuance);
            }
            else if (tab == "history")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Returned || a.Status == ApplicationStatus.Completed);
            }
        }

        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = scope.Trim().ToLowerInvariant();
            if (s == "queue")
            {
                query = query.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);
            }
            else if (s == "office")
            {
                query = query.Where(a => !string.IsNullOrEmpty(a.Office));
            }
        }

        return await query
            .OrderByDescending(a => a.IsPinned)
            .ThenByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ThenByDescending(a => a.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>> GetApplicationSummaryDtosAsync(ApplicationStatus? status = null, string? queueTab = null, string? scope = null, Guid? userId = null, string? userEmail = null, CancellationToken cancellationToken = default)
    {
        var query = _context.Applications
            .AsNoTracking()
            .AsQueryable();

        // Agency portal feed never shows unsubmitted client Drafts nor archived applications
        query = query.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);

        if (userId.HasValue || !string.IsNullOrEmpty(userEmail))
        {
            var normalizedEmail = userEmail?.Trim().ToLowerInvariant();
            query = query.Where(a =>
                (userId.HasValue && a.UserId == userId.Value) ||
                (normalizedEmail != null && a.User != null && a.User.Email.ToLower() == normalizedEmail) ||
                (normalizedEmail != null && a.ApplicationApplicants.Any(aa => aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.EmailAddress != null && aa.Applicant.ApplicantDetail.EmailAddress.ToLower() == normalizedEmail)));
        }

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(queueTab))
        {
            var tab = queueTab.Trim().ToLowerInvariant();
            if (tab == "issuance")
            {
                query = query.Where(a => a.Status == ApplicationStatus.ForIssuance);
            }
            else if (tab == "pending")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.PendingPayment);
            }
            else if (tab == "history")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Returned || a.Status == ApplicationStatus.Completed);
            }
        }

        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = scope.Trim().ToLowerInvariant();
            if (s == "queue")
            {
                query = query.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);
            }
            else if (s == "office")
            {
                query = query.Where(a => !string.IsNullOrEmpty(a.Office));
            }
        }

        var elementFieldGuid = FormFieldConstants.ExamElements;
        var stationClassGuid1 = FormFieldConstants.ClassOfStation;
        var stationClassGuid2 = FormFieldConstants.StationClass;

        var orderedSummaryQuery = (userId.HasValue || !string.IsNullOrEmpty(userEmail))
            ? query
                .OrderByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
                .ThenByDescending(a => a.CreatedAt)
            : query
                .OrderByDescending(a => a.IsPinned)
                .ThenByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
                .ThenByDescending(a => a.CreatedAt);

        var results = await orderedSummaryQuery
            .Select(app => new EDGE.Application.Applications.Dtos.ApplicationSummaryDto
            {
                Id = app.Id,
                ApplicationNumber = app.ApplicationNumber,
                ReferenceNumber = app.ReferenceNumber,
                Status = app.Status.ToString(),
                SubmissionMode = app.SubmissionMode.ToString(),
                Office = app.Office ?? (app.Tenant != null ? app.Tenant.Name : null),
                Remarks = app.Remarks,
                IsGuest = app.IsGuest,
                IsPinned = app.IsPinned,
                IsArchived = app.IsArchived,
                CreatedAt = app.CreatedAt,
                LastModifiedAt = app.LastModifiedAt,
                UpdatedAt = app.LastModifiedAt ?? app.CreatedAt,
                ServiceId = app.ApplicationApplicants.Select(aa => aa.Applicant != null ? aa.Applicant.ServiceId : null).FirstOrDefault(),
                ServiceName = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.Service != null ? aa.Applicant.Service.Name : null).FirstOrDefault(),
                ServiceCategory = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.Service != null && aa.Applicant.Service.ServiceCategory != null ? aa.Applicant.Service.ServiceCategory.Name : null).FirstOrDefault(),
                ServiceVariantId = app.ApplicationApplicants.Select(aa => aa.Applicant != null ? aa.Applicant.ServiceVariantId : null).FirstOrDefault(),
                ServiceVariantName = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.ServiceVariant != null ? (aa.Applicant.ServiceVariant.Description ?? aa.Applicant.ServiceVariant.Type.ToString()) : null).FirstOrDefault(),
                ServiceVariantType = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.ServiceVariant != null && aa.Applicant.ServiceVariant.Type != ServiceVariantType.NA ? (aa.Applicant.ServiceVariant.Type == ServiceVariantType.FirstTaker ? "First Taker" : aa.Applicant.ServiceVariant.Type.ToString()) : null).FirstOrDefault(),
                SecondaryServiceVariantId = app.ApplicationApplicants.Select(aa => aa.Applicant != null ? aa.Applicant.SecondaryServiceVariantId : null).FirstOrDefault(),
                SecondaryServiceVariantName = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.SecondaryServiceVariant != null ? (aa.Applicant.SecondaryServiceVariant.Description ?? aa.Applicant.SecondaryServiceVariant.Type.ToString()) : null).FirstOrDefault(),
                IncludeModification = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.IncludeModification).FirstOrDefault(),
                IncludeDuplicate = app.ApplicationApplicants.Select(aa => aa.Applicant != null && aa.Applicant.IncludeDuplicate).FirstOrDefault(),
                Element = app.FormSubmissions
                    .SelectMany(fs => fs.FieldValues)
                    .Where(fv => fv.FieldId == elementFieldGuid || fv.FieldId == stationClassGuid1 || fv.FieldId == stationClassGuid2)
                    .Select(fv => fv.Value)
                    .FirstOrDefault(),
                OfficialReceiptNumber = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.OfficialReceiptNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                SoaNumber = app.StatementsOfAccount
                    .OrderByDescending(s => s.CreatedAt)
                    .Select(s => s.SoaNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                TotalAmountDue = app.StatementsOfAccount
                    .OrderByDescending(s => s.CreatedAt)
                    .Select(s => (decimal?)s.TotalAmount)
                    .FirstOrDefault(),
                AmountPaid = app.OrdersOfPayment
                    .Where(o => o.Status == Domain.Enums.OpStatus.Paid || !string.IsNullOrEmpty(o.OfficialReceiptNumber))
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => (decimal?)o.AmountReceived)
                    .FirstOrDefault(),
                PaidAt = app.OrdersOfPayment
                    .Where(o => o.Status == Domain.Enums.OpStatus.Paid || !string.IsNullOrEmpty(o.OfficialReceiptNumber))
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.PaidAt)
                    .FirstOrDefault(),
                PaymentMethod = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.PaymentMethod != null ? o.PaymentMethod.ToString() : null)
                    .FirstOrDefault(),
                CheckNumber = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.CheckNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckName = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.CheckName)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckBank = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.CheckBank)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckDate = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.CheckDate)
                    .FirstOrDefault(d => d != null),
                PayorName = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.CheckName)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                PaymentRemarks = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.Remarks)
                    .FirstOrDefault(r => !string.IsNullOrEmpty(r)),
                OrderOfPaymentId = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => (Guid?)o.Id)
                    .FirstOrDefault(),
                OpNumber = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.OpNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                OpStatus = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.Status.ToString())
                    .FirstOrDefault(),
                Histories = app.Histories.Select(h => new EDGE.Application.Applications.Dtos.ApplicationHistoryDto
                {
                    Id = h.Id,
                    Action = h.Action,
                    FromStatus = h.FromStatus != null ? h.FromStatus.Value.ToString() : null,
                    ToStatus = h.ToStatus.ToString(),
                    PerformedByUserId = h.PerformedByUserId,
                    StaffName = h.StaffName,
                    StaffRole = h.StaffRole,
                    Remarks = h.Remarks,
                    Timestamp = h.Timestamp
                }).ToList(),
                FilingUser = app.User != null ? new EDGE.Application.Applications.Dtos.FilingUserSummaryDto
                {
                    Id = app.User.Id,
                    Name = (app.User.FirstName + " " + app.User.LastName).Trim(),
                    Email = app.User.Email,
                    AccountType = app.User.AccountType.ToString(),
                    Company = app.User.CompanyDetail != null ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                    {
                        Id = app.User.CompanyDetail.Id,
                        BarangayId = app.User.CompanyDetail.BarangayId,
                        Address = app.User.CompanyDetail.Address,
                        Name = app.User.CompanyDetail.Name,
                        RegistrationNumber = app.User.CompanyDetail.RegistrationNumber,
                        ContactNumber = app.User.CompanyDetail.ContactNumber,
                        Email = app.User.CompanyDetail.Email,
                        EntityType = app.User.CompanyDetail.EntityType != null ? app.User.CompanyDetail.EntityType.Value.ToString() : null
                    } : null
                } : null,
                Applicants = app.ApplicationApplicants.Select(aa => new EDGE.Application.Applications.Dtos.ApplicantSummaryDto
                {
                    Id = aa.Applicant != null ? aa.Applicant.Id : Guid.Empty,
                    ServiceId = aa.Applicant != null ? aa.Applicant.ServiceId : null,
                    ServiceName = aa.Applicant != null && aa.Applicant.Service != null ? aa.Applicant.Service.Name : null,
                    ServiceVariantId = aa.Applicant != null ? aa.Applicant.ServiceVariantId : null,
                    ServiceVariantName = aa.Applicant != null && aa.Applicant.ServiceVariant != null ? (aa.Applicant.ServiceVariant.Description ?? aa.Applicant.ServiceVariant.Type.ToString()) : null,
                    SecondaryServiceVariantId = aa.Applicant != null ? aa.Applicant.SecondaryServiceVariantId : null,
                    SecondaryServiceVariantName = aa.Applicant != null && aa.Applicant.SecondaryServiceVariant != null ? (aa.Applicant.SecondaryServiceVariant.Description ?? aa.Applicant.SecondaryServiceVariant.Type.ToString()) : null,
                    IncludeModification = aa.Applicant != null && aa.Applicant.IncludeModification,
                    IncludeDuplicate = aa.Applicant != null && aa.Applicant.IncludeDuplicate,
                    ApplicationType = aa.Applicant != null && aa.Applicant.ServiceVariant != null && aa.Applicant.ServiceVariant.Type != ServiceVariantType.NA ? (aa.Applicant.ServiceVariant.Type == ServiceVariantType.FirstTaker ? "First Taker" : aa.Applicant.ServiceVariant.Type.ToString()) : null,
                    Element = (aa.Applicant != null && aa.Applicant.FormSubmission != null && aa.Applicant.FormSubmission.FieldValues != null)
                        ? aa.Applicant.FormSubmission.FieldValues
                            .Where(fv => fv != null && (fv.FieldId == elementFieldGuid || fv.FieldId == stationClassGuid1 || fv.FieldId == stationClassGuid2))
                            .Select(fv => fv.Value)
                            .FirstOrDefault()
                        : null,
                    SubmissionId = aa.Applicant != null && aa.Applicant.FormSubmission != null
                        ? (Guid?)aa.Applicant.FormSubmission.Id
                        : null,
                    ApplicantType = aa.Applicant != null ? aa.Applicant.ApplicantType.ToString() : "Individual",
                    Status = aa.Applicant != null
                        ? (app.Status != ApplicationStatus.Draft && aa.Applicant.Status == ApplicantStatus.Incomplete && string.IsNullOrWhiteSpace(aa.Applicant.EvaluationRemarks)
                            ? ApplicantStatus.Complete.ToString()
                            : aa.Applicant.Status.ToString())
                        : "Incomplete",
                    Name = aa.Applicant != null && aa.Applicant.ApplicantDetail != null
                        ? (aa.Applicant.ApplicantDetail.FirstName + " " + aa.Applicant.ApplicantDetail.LastName).Trim()
                        : (aa.Applicant != null && aa.Applicant.CompanyDetail != null ? aa.Applicant.CompanyDetail.Name : "Applicant"),
                    Company = (aa.Applicant != null && aa.Applicant.CompanyDetail != null)
                        ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                        {
                            Id = aa.Applicant.CompanyDetail.Id,
                            BarangayId = aa.Applicant.CompanyDetail.BarangayId,
                            Address = aa.Applicant.CompanyDetail.Address,
                            Name = aa.Applicant.CompanyDetail.Name,
                            RegistrationNumber = aa.Applicant.CompanyDetail.RegistrationNumber,
                            ContactNumber = aa.Applicant.CompanyDetail.ContactNumber,
                            Email = aa.Applicant.CompanyDetail.Email,
                            EntityType = aa.Applicant.CompanyDetail.EntityType != null ? aa.Applicant.CompanyDetail.EntityType.Value.ToString() : null
                        }
                        : (aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.CompanyDetail != null)
                        ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                        {
                            Id = aa.Applicant.ApplicantDetail.CompanyDetail.Id,
                            BarangayId = aa.Applicant.ApplicantDetail.CompanyDetail.BarangayId,
                            Address = aa.Applicant.ApplicantDetail.CompanyDetail.Address,
                            Name = aa.Applicant.ApplicantDetail.CompanyDetail.Name,
                            RegistrationNumber = aa.Applicant.ApplicantDetail.CompanyDetail.RegistrationNumber,
                            ContactNumber = aa.Applicant.ApplicantDetail.CompanyDetail.ContactNumber,
                            Email = aa.Applicant.ApplicantDetail.CompanyDetail.Email,
                            EntityType = aa.Applicant.ApplicantDetail.CompanyDetail.EntityType != null ? aa.Applicant.ApplicantDetail.CompanyDetail.EntityType.Value.ToString() : null
                        }
                        : null
                }).ToList()
            })
            .ToListAsync(cancellationToken);

        var referencedElemGuids527 = EDGE.Application.Applications.Common.ElementDisplayResolver.ExtractReferencedGuids(
            results.Select(r => r.Element).Concat(results.SelectMany(r => r.Applicants.Select(a => a.Element))));
        var summaryVariantElements = referencedElemGuids527.Count > 0
            ? await _context.Set<ServiceVariantElement>()
                .AsNoTracking()
                .Where(e => referencedElemGuids527.Contains(e.Id))
                .ToListAsync(cancellationToken)
            : new List<ServiceVariantElement>();

        foreach (var item in results)
        {
            foreach (var applicant in item.Applicants)
            {
                applicant.Element = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(applicant.Element, summaryVariantElements);
            }
            item.Element = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(item.Element, summaryVariantElements)
                ?? item.Applicants.FirstOrDefault(a => !string.IsNullOrWhiteSpace(a.Element))?.Element;
            PopulateSummaryOfficers(item);
        }

        return results;
    }

    public async Task<EDGE.Application.Applications.Dtos.PagedApplicationListDto> GetPagedApplicationSummaryDtosAsync(
        ApplicationStatus? status = null,
        string? queueTab = null,
        string? scope = null,
        Guid? userId = null,
        string? userEmail = null,
        int pageNumber = 1,
        int pageSize = 10,
        string? searchTerm = null,
        string? mode = null,
        Guid? tenantId = null,
        List<Guid>? tenantIds = null,
        string? fieldOffice = null,
        string? assignedTo = null,
        string? role = null,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.Applications
            .AsNoTracking()
            .Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            baseQuery = baseQuery.Where(a => a.TenantId == tenantId.Value);
        }
        else if (tenantIds != null && tenantIds.Count > 0)
        {
            baseQuery = baseQuery.Where(a => tenantIds.Contains(a.TenantId));
        }

        HashSet<Guid>? ownedAppIds = null;
        if (userId.HasValue || !string.IsNullOrEmpty(userEmail))
        {
            ownedAppIds = new HashSet<Guid>();
            var normalizedEmail = userEmail?.Trim().ToLowerInvariant();

            if (userId.HasValue)
            {
                var byUserId = await _context.Applications
                    .AsNoTracking()
                    .Where(a => a.UserId == userId.Value && a.Status != ApplicationStatus.Draft && !a.IsArchived)
                    .Select(a => a.Id)
                    .ToListAsync(cancellationToken);
                foreach (var id in byUserId) ownedAppIds.Add(id);
            }

            if (!string.IsNullOrEmpty(normalizedEmail))
            {
                var emailUserIds = await _context.Users
                    .AsNoTracking()
                    .Where(u => u.Email != null && u.Email.ToLower() == normalizedEmail)
                    .Select(u => u.Id)
                    .ToListAsync(cancellationToken);

                if (emailUserIds.Count > 0)
                {
                    var byEmailUser = await _context.Applications
                        .AsNoTracking()
                        .Where(a => a.UserId.HasValue && emailUserIds.Contains(a.UserId.Value) && a.Status != ApplicationStatus.Draft && !a.IsArchived)
                        .Select(a => a.Id)
                        .ToListAsync(cancellationToken);
                    foreach (var id in byEmailUser) ownedAppIds.Add(id);
                }

                var byApplicantEmail = await _context.ApplicationApplicants
                    .AsNoTracking()
                    .Where(aa =>
                        aa.Applicant != null &&
                        aa.Applicant.ApplicantDetail != null &&
                        aa.Applicant.ApplicantDetail.EmailAddress != null &&
                        aa.Applicant.ApplicantDetail.EmailAddress.ToLower() == normalizedEmail &&
                        aa.Application != null &&
                        aa.Application.Status != ApplicationStatus.Draft &&
                        !aa.Application.IsArchived)
                    .Select(aa => aa.ApplicationId)
                    .Distinct()
                    .ToListAsync(cancellationToken);
                foreach (var id in byApplicantEmail) ownedAppIds.Add(id);
            }

            if (ownedAppIds.Count == 0)
            {
                return new EDGE.Application.Applications.Dtos.PagedApplicationListDto
                {
                    Items = new List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>(),
                    PageNumber = pageNumber < 1 ? 1 : pageNumber,
                    PageSize = pageSize <= 0 ? 10 : pageSize,
                    TotalCount = 0,
                    Statistics = new EDGE.Application.Applications.Dtos.ApplicationStatisticsDto()
                };
            }

            var ownedIdsList = ownedAppIds.ToList();
            baseQuery = baseQuery.Where(a => ownedIdsList.Contains(a.Id));
        }

        if (!string.IsNullOrWhiteSpace(fieldOffice))
        {
            var fo = fieldOffice.Trim().ToLowerInvariant();
            baseQuery = baseQuery.Where(a => a.Office != null && (a.Office.ToLower().Contains(fo) || fo.Contains(a.Office.ToLower())));
        }

        // Single-pass grouped statistics instead of 7 separate sequential COUNT(*) round-trips
        var statusModeGroups = await baseQuery
            .GroupBy(a => new { a.Status, a.SubmissionMode })
            .Select(g => new { g.Key.Status, g.Key.SubmissionMode, Count = g.Count() })
            .ToListAsync(cancellationToken);

        int totalCount = 0;
        int singleCount = 0;
        int bulkCount = 0;
        int evaluatingCount = 0;
        int approvedCount = 0;
        int completedCount = 0;
        int returnedCount = 0;

        foreach (var grp in statusModeGroups)
        {
            totalCount += grp.Count;
            if (grp.SubmissionMode == SubmissionMode.Single) singleCount += grp.Count;
            else if (grp.SubmissionMode == SubmissionMode.Bulk) bulkCount += grp.Count;

            if (grp.Status == ApplicationStatus.Evaluating ||
                grp.Status == ApplicationStatus.Submitted ||
                grp.Status == ApplicationStatus.ForAccountant ||
                grp.Status == ApplicationStatus.PendingPayment ||
                ((userId.HasValue || !string.IsNullOrWhiteSpace(userEmail)) &&
                 (grp.Status == ApplicationStatus.ReturnedForEvaluation || grp.Status == ApplicationStatus.ReturnedForOp)))
            {
                evaluatingCount += grp.Count;
            }
            else if (grp.Status == ApplicationStatus.Approved)
            {
                approvedCount += grp.Count;
            }
            else if (grp.Status == ApplicationStatus.Completed)
            {
                completedCount += grp.Count;
            }
            else if (grp.Status == ApplicationStatus.Returned ||
                     (!(userId.HasValue || !string.IsNullOrWhiteSpace(userEmail)) &&
                      (grp.Status == ApplicationStatus.ReturnedForEvaluation || grp.Status == ApplicationStatus.ReturnedForOp)))
            {
                returnedCount += grp.Count;
            }
        }

        if (totalCount == 0)
        {
            return new EDGE.Application.Applications.Dtos.PagedApplicationListDto
            {
                Items = new List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>(),
                PageNumber = pageNumber < 1 ? 1 : pageNumber,
                PageSize = pageSize <= 0 ? 10 : pageSize,
                TotalCount = 0,
                Statistics = new EDGE.Application.Applications.Dtos.ApplicationStatisticsDto()
            };
        }

        bool canUseDirectOwnedIdsForStats =
            ownedAppIds != null &&
            (!tenantId.HasValue || tenantId.Value == Guid.Empty) &&
            (tenantIds == null || tenantIds.Count == 0) &&
            string.IsNullOrWhiteSpace(fieldOffice);

        int paymentRequiredCount;
        int readyDocsCount;
        if (canUseDirectOwnedIdsForStats)
        {
            var directIds = ownedAppIds!.ToList();
            paymentRequiredCount = await _context.StatementsOfAccount
                .AsNoTracking()
                .Where(s => directIds.Contains(s.ApplicationId) && s.Status == SoaStatus.Approved)
                .CountAsync(cancellationToken);
            readyDocsCount = await _context.ApplicationRequirements
                .AsNoTracking()
                .Where(r => directIds.Contains(r.ApplicationId) && r.IsApproved)
                .CountAsync(cancellationToken);
        }
        else
        {
            paymentRequiredCount = await _context.StatementsOfAccount
                .AsNoTracking()
                .Where(s => baseQuery.Select(a => a.Id).Contains(s.ApplicationId) && s.Status == SoaStatus.Approved)
                .CountAsync(cancellationToken);
            readyDocsCount = await _context.ApplicationRequirements
                .AsNoTracking()
                .Where(r => baseQuery.Select(a => a.Id).Contains(r.ApplicationId) && r.IsApproved)
                .CountAsync(cancellationToken);
        }

        var filteredQuery = baseQuery;

        if (status.HasValue)
        {
            filteredQuery = filteredQuery.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(mode))
        {
            if (Enum.TryParse<SubmissionMode>(mode.Trim(), true, out var parsedMode))
            {
                filteredQuery = filteredQuery.Where(a => a.SubmissionMode == parsedMode);
            }
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLowerInvariant();
            filteredQuery = filteredQuery.Where(a =>
                (a.ReferenceNumber != null && a.ReferenceNumber.ToLower().Contains(term)) ||
                (a.ApplicationNumber != null && a.ApplicationNumber.ToLower().Contains(term)) ||
                (a.Office != null && a.Office.ToLower().Contains(term)) ||
                (a.User != null &&
                    (((a.User.FirstName ?? "") + " " + (a.User.LastName ?? "")).ToLower().Contains(term) ||
                     (a.User.Email != null && a.User.Email.ToLower().Contains(term)) ||
                     (a.User.CompanyDetail != null && a.User.CompanyDetail.Name != null && a.User.CompanyDetail.Name.ToLower().Contains(term)))) ||
                a.ApplicationApplicants.Any(aa => aa.Applicant != null &&
                    ((aa.Applicant.ApplicantDetail != null &&
                        (((aa.Applicant.ApplicantDetail.FirstName ?? "") + " " + (aa.Applicant.ApplicantDetail.LastName ?? "")).ToLower().Contains(term) ||
                         (aa.Applicant.ApplicantDetail.EmailAddress != null && aa.Applicant.ApplicantDetail.EmailAddress.ToLower().Contains(term)))) ||
                     (aa.Applicant.CompanyDetail != null && aa.Applicant.CompanyDetail.Name != null && aa.Applicant.CompanyDetail.Name.ToLower().Contains(term)) ||
                     (aa.Applicant.Service != null && aa.Applicant.Service.Name.ToLower().Contains(term)) ||
                     (aa.Applicant.ServiceVariant != null && aa.Applicant.ServiceVariant.Description != null && aa.Applicant.ServiceVariant.Description.ToLower().Contains(term)))) ||
                a.OrdersOfPayment.Any(op =>
                    (op.OfficialReceiptNumber != null && op.OfficialReceiptNumber.ToLower().Contains(term)) ||
                    (op.OpNumber != null && op.OpNumber.ToLower().Contains(term)) ||
                    (op.CheckName != null && op.CheckName.ToLower().Contains(term))) ||
                a.StatementsOfAccount.Any(soa =>
                    soa.SoaNumber != null && soa.SoaNumber.ToLower().Contains(term)) ||
                a.Histories.Any(h =>
                    (h.StaffName != null && h.StaffName.ToLower().Contains(term)) ||
                    (h.StaffRole != null && h.StaffRole.ToLower().Contains(term))));
        }

        if (!string.IsNullOrWhiteSpace(queueTab))
        {
            var tab = queueTab.Trim().ToLowerInvariant();

            if (tab == "issuance")
            {
                filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForIssuance);
            }
            else if (ApplicationStatusHelper.TryParseMultiStageRole(role, out var multiEval, out var multiAcc, out var multiCash))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        (multiEval && (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned)) ||
                        (multiAcc && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp)) ||
                        (multiCash && a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing))
                    );
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        !(
                            (multiEval && (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned)) ||
                            (multiAcc && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp)) ||
                            (multiCash && a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing))
                        ) && (
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Approved ||
                            a.Status == ApplicationStatus.Completed ||
                            (multiEval && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp || a.Status == ApplicationStatus.PendingPayment)) ||
                            (multiAcc && (a.StatementsOfAccount.Any() || a.Status == ApplicationStatus.PendingPayment || a.Status == ApplicationStatus.ReturnedForEvaluation)) ||
                            (multiCash && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Paid || op.Status == OpStatus.Returned))
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsAccountantRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status != ApplicationStatus.ForAccountant &&
                        a.Status != ApplicationStatus.ReturnedForOp && (
                            a.StatementsOfAccount.Any() ||
                            a.Histories.Any(h => h.StaffRole == "Accountant" || (h.Action != null && h.Action.Contains("Accountant")) || (h.Remarks != null && h.Remarks.Contains("Accountant"))) ||
                            (a.Remarks != null && a.Remarks.Contains("Accountant")) ||
                            a.Status == ApplicationStatus.PendingPayment ||
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Approved ||
                            a.Status == ApplicationStatus.Completed ||
                            a.Status == ApplicationStatus.ReturnedForEvaluation
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsCashierRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing));
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status != ApplicationStatus.PendingPayment && (
                            a.OrdersOfPayment.Any(op => op.Status == OpStatus.Paid || op.Status == OpStatus.Returned) ||
                            a.Histories.Any(h => h.StaffRole == "Cashier" || (h.Action != null && h.Action.Contains("Cashier")) || (h.Remarks != null && h.Remarks.Contains("Cashier"))) ||
                            (a.Remarks != null && a.Remarks.Contains("Cashier")) ||
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Completed ||
                            a.Status == ApplicationStatus.Approved
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsEvaluatorRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp || a.Status == ApplicationStatus.PendingPayment || a.Status == ApplicationStatus.ForIssuance || a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Completed);
                }
            }
            else if (ApplicationStatusHelper.IsSupervisorOrDirectorRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForIssuance || a.Status == ApplicationStatus.Approved);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Completed);
                }
            }
            else if (ApplicationStatusHelper.IsLegalRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned) &&
                        (a.Remarks != null && (a.Remarks.Contains("Legal") || a.Remarks.Contains("Complaint") || a.Remarks.Contains("Request"))));
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Completed || a.Status == ApplicationStatus.Approved);
                }
            }
            else
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status == ApplicationStatus.Submitted ||
                        a.Status == ApplicationStatus.Evaluating ||
                        a.Status == ApplicationStatus.ReturnedForEvaluation ||
                        a.Status == ApplicationStatus.Returned ||
                        a.Status == ApplicationStatus.ForAccountant ||
                        a.Status == ApplicationStatus.ReturnedForOp ||
                        a.Status == ApplicationStatus.PendingPayment);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Completed);
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = scope.Trim().ToLowerInvariant();
            if (s == "queue")
            {
                filteredQuery = filteredQuery.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);
            }
            else if (s == "office")
            {
                filteredQuery = filteredQuery.Where(a => !string.IsNullOrEmpty(a.Office));
            }
        }

        if (!string.IsNullOrWhiteSpace(assignedTo))
        {
            var at = assignedTo.Trim().ToLowerInvariant();
            filteredQuery = filteredQuery.Where(a =>
                a.Remarks == null ||
                !a.Remarks.ToLower().Contains("endorsed to") ||
                a.Remarks.ToLower().Contains(at));
        }

        bool hasAdditionalFilters =
            status.HasValue ||
            (!string.IsNullOrWhiteSpace(mode) && Enum.TryParse<SubmissionMode>(mode.Trim(), true, out _)) ||
            !string.IsNullOrWhiteSpace(searchTerm) ||
            !string.IsNullOrWhiteSpace(queueTab) ||
            (!string.IsNullOrWhiteSpace(scope) &&
                (string.Equals(scope.Trim(), "queue", StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(scope.Trim(), "office", StringComparison.OrdinalIgnoreCase))) ||
            !string.IsNullOrWhiteSpace(assignedTo);

        var filteredTotal = hasAdditionalFilters
            ? await filteredQuery.CountAsync(cancellationToken)
            : totalCount;

        var page = pageNumber < 1 ? 1 : pageNumber;
        var size = pageSize <= 0 ? 10 : pageSize;

        var statisticsDto = new EDGE.Application.Applications.Dtos.ApplicationStatisticsDto
        {
            TotalCount = totalCount,
            SingleCount = singleCount,
            BulkCount = bulkCount,
            EvaluatingCount = evaluatingCount,
            ApprovedCount = approvedCount,
            PaymentRequiredCount = paymentRequiredCount,
            CompletedCount = completedCount,
            ReturnedCount = returnedCount,
            ReadyDocumentsCount = readyDocsCount
        };

        if (filteredTotal == 0)
        {
            return new EDGE.Application.Applications.Dtos.PagedApplicationListDto
            {
                Items = new List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>(),
                PageNumber = page,
                PageSize = size,
                TotalCount = 0,
                Statistics = statisticsDto
            };
        }

        // Step 1: Fetch ONLY the paged core Application rows (1-to-1 joins only, zero collections / correlated subqueries)
        var orderedPageQuery = (userId.HasValue || !string.IsNullOrWhiteSpace(userEmail))
            ? filteredQuery
                .OrderByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
                .ThenByDescending(a => a.CreatedAt)
            : filteredQuery
                .OrderByDescending(a => a.IsPinned)
                .ThenByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
                .ThenByDescending(a => a.CreatedAt);

        var pageApps = await orderedPageQuery
            .Skip((page - 1) * size)
            .Take(size)
            .Select(app => new
            {
                app.Id,
                app.TenantId,
                app.ApplicationNumber,
                app.ReferenceNumber,
                app.Status,
                app.Intent,
                app.SubmissionMode,
                Office = app.Office ?? (app.Tenant != null ? app.Tenant.Name : null),
                app.Remarks,
                app.IsGuest,
                app.IsPinned,
                app.IsArchived,
                app.AssessedAt,
                app.ConvertedToRegularAt,
                app.AssessmentVersion,
                app.AssessmentRemarks,
                app.CreatedAt,
                app.LastModifiedAt,
                app.RenewedFromApplicationId,
                FilingUser = app.User != null ? new EDGE.Application.Applications.Dtos.FilingUserSummaryDto
                {
                    Id = app.User.Id,
                    Name = (app.User.FirstName + " " + app.User.LastName).Trim(),
                    Email = app.User.Email,
                    AccountType = app.User.AccountType.ToString(),
                    Company = app.User.CompanyDetail != null ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                    {
                        Id = app.User.CompanyDetail.Id,
                        BarangayId = app.User.CompanyDetail.BarangayId,
                        Address = app.User.CompanyDetail.Address,
                        Name = app.User.CompanyDetail.Name,
                        RegistrationNumber = app.User.CompanyDetail.RegistrationNumber,
                        ContactNumber = app.User.CompanyDetail.ContactNumber,
                        Email = app.User.CompanyDetail.Email,
                        EntityType = app.User.CompanyDetail.EntityType != null ? app.User.CompanyDetail.EntityType.Value.ToString() : null
                    } : null
                } : null
            })
            .ToListAsync(cancellationToken);

        var pageAppIds = pageApps.Select(a => a.Id).ToList();
        if (pageAppIds.Count == 0)
        {
            return new EDGE.Application.Applications.Dtos.PagedApplicationListDto
            {
                Items = new List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>(),
                PageNumber = page,
                PageSize = size,
                TotalCount = filteredTotal,
                Statistics = statisticsDto
            };
        }

        // Step 2: Batch-load related child records ONLY for the paged Application IDs (eliminates Cartesian explosion & ~35 correlated subqueries)
        var elementFieldGuid = FormFieldConstants.ExamElements;
        var stationClassGuid1 = FormFieldConstants.ClassOfStation;
        var stationClassGuid2 = FormFieldConstants.StationClass;

        var pageApplicants = await _context.ApplicationApplicants
            .AsNoTracking()
            .Where(aa => pageAppIds.Contains(aa.ApplicationId))
            .Select(aa => new
            {
                aa.ApplicationId,
                ApplicantId = aa.Applicant != null ? aa.Applicant.Id : Guid.Empty,
                ServiceId = aa.Applicant != null ? aa.Applicant.ServiceId : null,
                ServiceName = aa.Applicant != null && aa.Applicant.Service != null ? aa.Applicant.Service.Name : null,
                ServiceCategory = aa.Applicant != null && aa.Applicant.Service != null && aa.Applicant.Service.ServiceCategory != null ? aa.Applicant.Service.ServiceCategory.Name : null,
                ServiceVariantId = aa.Applicant != null ? aa.Applicant.ServiceVariantId : null,
                ServiceVariantName = aa.Applicant != null && aa.Applicant.ServiceVariant != null ? (aa.Applicant.ServiceVariant.Description ?? aa.Applicant.ServiceVariant.Type.ToString()) : null,
                ServiceVariantType = aa.Applicant != null && aa.Applicant.ServiceVariant != null && aa.Applicant.ServiceVariant.Type != ServiceVariantType.NA ? (aa.Applicant.ServiceVariant.Type == ServiceVariantType.FirstTaker ? "First Taker" : aa.Applicant.ServiceVariant.Type.ToString()) : null,
                SecondaryServiceVariantId = aa.Applicant != null ? aa.Applicant.SecondaryServiceVariantId : null,
                SecondaryServiceVariantName = aa.Applicant != null && aa.Applicant.SecondaryServiceVariant != null ? (aa.Applicant.SecondaryServiceVariant.Description ?? aa.Applicant.SecondaryServiceVariant.Type.ToString()) : null,
                IncludeModification = aa.Applicant != null && aa.Applicant.IncludeModification,
                IncludeDuplicate = aa.Applicant != null && aa.Applicant.IncludeDuplicate,
                SubmissionId = aa.Applicant != null && aa.Applicant.FormSubmission != null ? (Guid?)aa.Applicant.FormSubmission.Id : null,
                ApplicantType = aa.Applicant != null ? aa.Applicant.ApplicantType.ToString() : "Individual",
                ApplicantStatus = aa.Applicant != null ? (ApplicantStatus?)aa.Applicant.Status : null,
                EvaluationRemarks = aa.Applicant != null ? aa.Applicant.EvaluationRemarks : null,
                Name = aa.Applicant != null && aa.Applicant.ApplicantDetail != null
                    ? (aa.Applicant.ApplicantDetail.FirstName + " " + aa.Applicant.ApplicantDetail.LastName).Trim()
                    : (aa.Applicant != null && aa.Applicant.CompanyDetail != null ? aa.Applicant.CompanyDetail.Name : "Applicant"),
                Company = (aa.Applicant != null && aa.Applicant.CompanyDetail != null)
                    ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                    {
                        Id = aa.Applicant.CompanyDetail.Id,
                        BarangayId = aa.Applicant.CompanyDetail.BarangayId,
                        Address = aa.Applicant.CompanyDetail.Address,
                        Name = aa.Applicant.CompanyDetail.Name,
                        RegistrationNumber = aa.Applicant.CompanyDetail.RegistrationNumber,
                        ContactNumber = aa.Applicant.CompanyDetail.ContactNumber,
                        Email = aa.Applicant.CompanyDetail.Email,
                        EntityType = aa.Applicant.CompanyDetail.EntityType != null ? aa.Applicant.CompanyDetail.EntityType.Value.ToString() : null
                    }
                    : (aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.CompanyDetail != null)
                    ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                    {
                        Id = aa.Applicant.ApplicantDetail.CompanyDetail.Id,
                        BarangayId = aa.Applicant.ApplicantDetail.CompanyDetail.BarangayId,
                        Address = aa.Applicant.ApplicantDetail.CompanyDetail.Address,
                        Name = aa.Applicant.ApplicantDetail.CompanyDetail.Name,
                        RegistrationNumber = aa.Applicant.ApplicantDetail.CompanyDetail.RegistrationNumber,
                        ContactNumber = aa.Applicant.ApplicantDetail.CompanyDetail.ContactNumber,
                        Email = aa.Applicant.ApplicantDetail.CompanyDetail.Email,
                        EntityType = aa.Applicant.ApplicantDetail.CompanyDetail.EntityType != null ? aa.Applicant.ApplicantDetail.CompanyDetail.EntityType.Value.ToString() : null
                    }
                    : null
            })
            .ToListAsync(cancellationToken);

        var pageOrdersOfPayment = await _context.OrdersOfPayment
            .AsNoTracking()
            .Where(o => pageAppIds.Contains(o.ApplicationId))
            .Select(o => new
            {
                o.Id,
                o.ApplicationId,
                o.Status,
                o.PaidAt,
                o.CreatedAt,
                o.OfficialReceiptNumber,
                o.AmountReceived,
                o.AmountDue,
                o.PaymentMethod,
                o.CheckNumber,
                o.CheckName,
                o.CheckBank,
                o.CheckDate,
                o.Remarks,
                o.OpNumber
            })
            .ToListAsync(cancellationToken);

        var pageSoas = await _context.StatementsOfAccount
            .AsNoTracking()
            .Where(s => pageAppIds.Contains(s.ApplicationId))
            .Select(s => new
            {
                s.ApplicationId,
                s.SoaNumber,
                s.TotalAmount,
                s.IsDeleted,
                s.CreatedAt
            })
            .ToListAsync(cancellationToken);

        var pageHistories = await _context.ApplicationHistories
            .AsNoTracking()
            .Where(h => pageAppIds.Contains(h.ApplicationId))
            .Select(h => new
            {
                h.ApplicationId,
                Dto = new EDGE.Application.Applications.Dtos.ApplicationHistoryDto
                {
                    Id = h.Id,
                    Action = h.Action,
                    FromStatus = h.FromStatus != null ? h.FromStatus.Value.ToString() : null,
                    ToStatus = h.ToStatus.ToString(),
                    PerformedByUserId = h.PerformedByUserId,
                    StaffName = h.StaffName,
                    StaffRole = h.StaffRole,
                    Remarks = h.Remarks,
                    Timestamp = h.Timestamp
                }
            })
            .ToListAsync(cancellationToken);

        var pageIssuedDocs = await _context.IssuedDocumentDetails
            .AsNoTracking()
            .Where(d => pageAppIds.Contains(d.ApplicationId))
            .Select(d => new EDGE.Application.Applications.Dtos.IssuedDocumentDetailSummaryDto
            {
                Id = d.Id,
                ApplicationId = d.ApplicationId,
                ApplicantId = d.ApplicantId,
                DocumentType = d.DocumentType,
                FormNumber = d.FormNumber,
                LicenseNumber = d.LicenseNumber,
                CallSign = d.CallSign,
                StationClass = d.StationClass,
                FrequencyBand = d.FrequencyBand,
                IssueDate = d.IssueDate,
                ExpiryDate = d.ExpiryDate,
                OriginalEvaluatorUserId = d.OriginalEvaluatorUserId,
                OriginalEvaluatorName = d.OriginalEvaluatorName,
                IssuedByUserId = d.IssuedByUserId,
                IssuedByStaffName = d.IssuedByStaffName,
                IsAlternateIssuer = d.IsAlternateIssuer,
                OfficialReceiptNumber = d.OfficialReceiptNumber,
                Remarks = d.Remarks,
                ApprovalStage = d.ApprovalStage.ToString(),
                PreparedByUserId = d.PreparedByUserId,
                PreparedByStaffName = d.PreparedByStaffName,
                PreparedAt = d.PreparedAt,
                EndorsedToUserId = d.EndorsedToUserId,
                EndorsedToName = d.EndorsedToName,
                EndorsedToRole = d.EndorsedToRole,
                ChiefApprovedByUserId = d.ChiefApprovedByUserId,
                ChiefApprovedByName = d.ChiefApprovedByName,
                ChiefApprovedAt = d.ChiefApprovedAt,
                RdApprovedByUserId = d.RdApprovedByUserId,
                RdApprovedByName = d.RdApprovedByName,
                RdApprovedAt = d.RdApprovedAt,
                IssuanceReturnRemarks = d.IssuanceReturnRemarks
            })
            .ToListAsync(cancellationToken);

        var pageRenewals = await _context.Applications
            .AsNoTracking()
            .Where(r => r.RenewedFromApplicationId.HasValue &&
                        pageAppIds.Contains(r.RenewedFromApplicationId.Value) &&
                        r.Status != ApplicationStatus.Draft &&
                        r.Status != ApplicationStatus.Returned)
            .Select(r => new
            {
                r.Id,
                RenewedFromApplicationId = r.RenewedFromApplicationId!.Value,
                r.ReferenceNumber
            })
            .ToListAsync(cancellationToken);

        var pageElementValues = await _context.FormFieldValues
            .AsNoTracking()
            .Where(fv => fv.FormSubmission != null &&
                         pageAppIds.Contains(fv.FormSubmission.ApplicationId) &&
                         (fv.FieldId == elementFieldGuid || fv.FieldId == stationClassGuid1 || fv.FieldId == stationClassGuid2))
            .Select(fv => new
            {
                fv.FormSubmission!.ApplicationId,
                fv.FormSubmissionId,
                fv.Value
            })
            .ToListAsync(cancellationToken);

        // Index batched results by ApplicationId / FormSubmissionId for O(1) in-memory assembly
        var applicantsByAppId = pageApplicants.ToLookup(x => x.ApplicationId);
        var opsByAppId = pageOrdersOfPayment.ToLookup(x => x.ApplicationId);
        var soasByAppId = pageSoas.ToLookup(x => x.ApplicationId);
        var historiesByAppId = pageHistories.ToLookup(x => x.ApplicationId, x => x.Dto);
        var issuedDocsByAppId = pageIssuedDocs.ToLookup(x => x.ApplicationId);
        var renewalsByOriginAppId = pageRenewals.ToLookup(x => x.RenewedFromApplicationId);
        var elementByAppId = pageElementValues
            .GroupBy(x => x.ApplicationId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Value).FirstOrDefault());
        var elementBySubmissionId = pageElementValues
            .GroupBy(x => x.FormSubmissionId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Value).FirstOrDefault());

        static int GetOpPriority(Domain.Enums.OpStatus s) =>
            s == Domain.Enums.OpStatus.Processing ? 0 : (s == Domain.Enums.OpStatus.Billed ? 1 : 2);

        var items = new List<EDGE.Application.Applications.Dtos.ApplicationSummaryDto>(pageApps.Count);
        foreach (var app in pageApps)
        {
            var appApplicants = applicantsByAppId[app.Id].ToList();
            var primaryAppApplicant = appApplicants.FirstOrDefault();
            var appOps = opsByAppId[app.Id].ToList();
            var appSoas = soasByAppId[app.Id].ToList();
            var appHistories = historiesByAppId[app.Id].ToList();
            var appIssuedDocs = issuedDocsByAppId[app.Id].ToList();
            var appRenewals = renewalsByOriginAppId[app.Id].ToList();
            var firstRenewal = appRenewals.FirstOrDefault();

            var paidOps = appOps
                .Where(o => o.Status == Domain.Enums.OpStatus.Paid || !string.IsNullOrEmpty(o.OfficialReceiptNumber))
                .ToList();
            var opsByPaidDesc = appOps
                .OrderBy(o => GetOpPriority(o.Status))
                .ThenByDescending(o => o.PaidAt ?? o.CreatedAt)
                .ToList();
            var opsByCreatedAsc = appOps
                .OrderBy(o => GetOpPriority(o.Status))
                .ThenBy(o => o.CreatedAt)
                .ToList();

            var activeSoas = appSoas.Where(s => !s.IsDeleted).ToList();
            decimal? totalAmountDue = activeSoas.Count > 0
                ? (decimal?)activeSoas.Sum(s => s.TotalAmount)
                : appSoas.OrderByDescending(s => s.CreatedAt).Select(s => (decimal?)s.TotalAmount).FirstOrDefault();

            var referencedPagedGuids = EDGE.Application.Applications.Common.ElementDisplayResolver.ExtractReferencedGuids(
                appApplicants.Select(aa => aa.SubmissionId.HasValue && elementBySubmissionId.TryGetValue(aa.SubmissionId.Value, out var se) ? se : null)
                    .Append(elementByAppId.TryGetValue(app.Id, out var ae) ? ae : null));
            var pagedVariantElements = referencedPagedGuids.Count > 0
                ? await _context.Set<ServiceVariantElement>()
                    .AsNoTracking()
                    .Where(e => referencedPagedGuids.Contains(e.Id))
                    .ToListAsync(cancellationToken)
                : null;

            var mappedApplicants = appApplicants.Select(aa =>
            {
                string? appElem = null;
                if (aa.SubmissionId.HasValue && elementBySubmissionId.TryGetValue(aa.SubmissionId.Value, out var subElem))
                {
                    appElem = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(subElem, pagedVariantElements);
                }

                string applicantStatus = aa.ApplicantStatus.HasValue
                    ? (app.Status != ApplicationStatus.Draft &&
                       aa.ApplicantStatus.Value == ApplicantStatus.Incomplete &&
                       string.IsNullOrWhiteSpace(aa.EvaluationRemarks)
                        ? ApplicantStatus.Complete.ToString()
                        : aa.ApplicantStatus.Value.ToString())
                    : "Incomplete";

                return new EDGE.Application.Applications.Dtos.ApplicantSummaryDto
                {
                    Id = aa.ApplicantId,
                    ServiceId = aa.ServiceId,
                    ServiceName = aa.ServiceName,
                    ServiceVariantId = aa.ServiceVariantId,
                    ServiceVariantName = aa.ServiceVariantName,
                    SecondaryServiceVariantId = aa.SecondaryServiceVariantId,
                    SecondaryServiceVariantName = aa.SecondaryServiceVariantName,
                    IncludeModification = aa.IncludeModification,
                    IncludeDuplicate = aa.IncludeDuplicate,
                    ApplicationType = aa.ServiceVariantType,
                    Element = appElem,
                    SubmissionId = aa.SubmissionId,
                    ApplicantType = aa.ApplicantType,
                    Status = applicantStatus,
                    Name = aa.Name,
                    Company = aa.Company
                };
            }).ToList();

            elementByAppId.TryGetValue(app.Id, out var rawResolvedAppElement);
            var resolvedAppElement = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(rawResolvedAppElement, pagedVariantElements)
                ?? mappedApplicants.FirstOrDefault(a => !string.IsNullOrWhiteSpace(a.Element))?.Element;

            var dto = new EDGE.Application.Applications.Dtos.ApplicationSummaryDto
            {
                Id = app.Id,
                TenantId = app.TenantId,
                ApplicationNumber = app.ApplicationNumber,
                ReferenceNumber = app.ReferenceNumber,
                Status = app.Status.ToString(),
                Intent = app.Intent.ToString(),
                SubmissionMode = app.SubmissionMode.ToString(),
                Office = app.Office,
                Remarks = app.Remarks,
                IsGuest = app.IsGuest,
                IsPinned = app.IsPinned,
                IsArchived = app.IsArchived,
                AssessedAt = app.AssessedAt,
                ConvertedToRegularAt = app.ConvertedToRegularAt,
                AssessmentVersion = app.AssessmentVersion,
                AssessmentRemarks = app.AssessmentRemarks,
                CreatedAt = app.CreatedAt,
                LastModifiedAt = app.LastModifiedAt,
                UpdatedAt = app.LastModifiedAt ?? app.CreatedAt,
                ServiceId = primaryAppApplicant?.ServiceId,
                ServiceName = primaryAppApplicant?.ServiceName,
                ServiceCategory = primaryAppApplicant?.ServiceCategory,
                ServiceVariantId = primaryAppApplicant?.ServiceVariantId,
                ServiceVariantName = primaryAppApplicant?.ServiceVariantName,
                ServiceVariantType = primaryAppApplicant?.ServiceVariantType,
                SecondaryServiceVariantId = primaryAppApplicant?.SecondaryServiceVariantId,
                SecondaryServiceVariantName = primaryAppApplicant?.SecondaryServiceVariantName,
                IncludeModification = primaryAppApplicant?.IncludeModification ?? false,
                IncludeDuplicate = primaryAppApplicant?.IncludeDuplicate ?? false,
                Element = resolvedAppElement,
                RenewedFromApplicationId = app.RenewedFromApplicationId,
                HasActiveRenewal = appRenewals.Count > 0,
                ActiveRenewalApplicationId = firstRenewal?.Id,
                ActiveRenewalReferenceNumber = firstRenewal?.ReferenceNumber,
                IssuanceApprovalStage = appIssuedDocs.FirstOrDefault()?.ApprovalStage,
                IssuanceEndorsedToUserId = appIssuedDocs.FirstOrDefault()?.EndorsedToUserId,
                IssuanceEndorsedToName = appIssuedDocs.FirstOrDefault()?.EndorsedToName,
                IssuanceEndorsedToRole = appIssuedDocs.FirstOrDefault()?.EndorsedToRole,
                IssuedDocumentDetails = appIssuedDocs,
                OfficialReceiptNumber = appOps.Any(o => o.Status == Domain.Enums.OpStatus.Billed || o.Status == Domain.Enums.OpStatus.Processing)
                    ? null
                    : appOps
                        .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                        .Select(o => o.OfficialReceiptNumber)
                        .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                SoaNumber = appSoas
                    .OrderByDescending(s => s.CreatedAt)
                    .Select(s => s.SoaNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                AmountPaid = paidOps.Count > 0
                    ? paidOps.Sum(o => o.AmountReceived > 0 ? o.AmountReceived : o.AmountDue)
                    : (decimal?)null,
                PaidAt = paidOps
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.PaidAt)
                    .FirstOrDefault(),
                TotalAmountDue = totalAmountDue,
                PaymentMethod = opsByPaidDesc
                    .Select(o => o.PaymentMethod != null ? o.PaymentMethod.ToString() : null)
                    .FirstOrDefault(),
                CheckNumber = opsByPaidDesc
                    .Select(o => o.CheckNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckName = opsByPaidDesc
                    .Select(o => o.CheckName)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckBank = opsByPaidDesc
                    .Select(o => o.CheckBank)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                CheckDate = opsByPaidDesc
                    .Select(o => o.CheckDate)
                    .FirstOrDefault(d => d != null),
                PayorName = opsByPaidDesc
                    .Select(o => o.CheckName)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                PaymentRemarks = opsByPaidDesc
                    .Select(o => o.Remarks)
                    .FirstOrDefault(r => !string.IsNullOrEmpty(r)),
                OrderOfPaymentId = opsByCreatedAsc
                    .Select(o => (Guid?)o.Id)
                    .FirstOrDefault(),
                OpNumber = opsByCreatedAsc
                    .Select(o => o.OpNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                OpStatus = opsByCreatedAsc
                    .Select(o => o.Status.ToString())
                    .FirstOrDefault(),
                Histories = appHistories,
                FilingUser = app.FilingUser,
                Applicants = mappedApplicants
            };

            PopulateSummaryOfficers(dto);

            bool hasAccountantHistory = appHistories.Any(h =>
                h.StaffRole == "Accountant" ||
                (h.Action != null && h.Action.Contains("Accountant") &&
                 !h.Action.Contains("Forwarded") &&
                 !h.Action.Contains("Forward") &&
                 !h.Action.Contains("Status updated to ForAccountant")) ||
                (h.Remarks != null && h.Remarks.Contains("Accountant") &&
                 !h.Remarks.Contains("Forwarded") &&
                 !h.Remarks.Contains("Forward")));
            bool hasCashierHistory = appHistories.Any(h =>
                h.StaffRole == "Cashier" ||
                (h.Action != null && h.Action.Contains("Cashier")) ||
                (h.Remarks != null && h.Remarks.Contains("Cashier")));

            dto.QueueTab = ApplicationStatusHelper.DetermineQueueTab(
                app.Status,
                role,
                hasSoa: appSoas.Count > 0,
                hasOp: appOps.Count > 0,
                remarks: dto.Remarks,
                hasAccountantHistory: hasAccountantHistory,
                hasCashierHistory: hasCashierHistory);

            items.Add(dto);
        }

        return new EDGE.Application.Applications.Dtos.PagedApplicationListDto
        {
            Items = items,
            PageNumber = page,
            PageSize = size,
            TotalCount = filteredTotal,
            Statistics = statisticsDto
        };
    }

    public async Task<EDGE.Application.Applications.Dtos.PagedApplicationActivitiesDto> GetApplicationActivitiesPagedAsync(
        ApplicationStatus? status = null,
        string? queueTab = null,
        string? scope = null,
        Guid? userId = null,
        string? userEmail = null,
        int pageNumber = 1,
        int pageSize = 15,
        string? searchTerm = null,
        string? mode = null,
        Guid? tenantId = null,
        List<Guid>? tenantIds = null,
        string? fieldOffice = null,
        string? assignedTo = null,
        string? role = null,
        CancellationToken cancellationToken = default)
    {
        var baseQuery = _context.Applications
            .AsNoTracking()
            .Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            baseQuery = baseQuery.Where(a => a.TenantId == tenantId.Value);
        }
        else if (tenantIds != null && tenantIds.Count > 0)
        {
            baseQuery = baseQuery.Where(a => tenantIds.Contains(a.TenantId));
        }

        if (userId.HasValue || !string.IsNullOrEmpty(userEmail))
        {
            var normalizedEmail = userEmail?.Trim().ToLowerInvariant();
            baseQuery = baseQuery.Where(a =>
                (userId.HasValue && a.UserId == userId.Value) ||
                (normalizedEmail != null && a.User != null && a.User.Email.ToLower() == normalizedEmail) ||
                (normalizedEmail != null && a.ApplicationApplicants.Any(aa => aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.EmailAddress != null && aa.Applicant.ApplicantDetail.EmailAddress.ToLower() == normalizedEmail)));
        }

        if (!string.IsNullOrWhiteSpace(fieldOffice))
        {
            var fo = fieldOffice.Trim().ToLowerInvariant();
            baseQuery = baseQuery.Where(a => a.Office != null && (a.Office.ToLower().Contains(fo) || fo.Contains(a.Office.ToLower())));
        }

        var filteredQuery = baseQuery;

        if (status.HasValue)
        {
            filteredQuery = filteredQuery.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(mode))
        {
            if (Enum.TryParse<SubmissionMode>(mode.Trim(), true, out var parsedMode))
            {
                filteredQuery = filteredQuery.Where(a => a.SubmissionMode == parsedMode);
            }
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLowerInvariant();
            filteredQuery = filteredQuery.Where(a =>
                (a.ReferenceNumber != null && a.ReferenceNumber.ToLower().Contains(term)) ||
                (a.ApplicationNumber != null && a.ApplicationNumber.ToLower().Contains(term)) ||
                (a.Office != null && a.Office.ToLower().Contains(term)) ||
                (a.User != null &&
                    (((a.User.FirstName ?? "") + " " + (a.User.LastName ?? "")).ToLower().Contains(term) ||
                     (a.User.Email != null && a.User.Email.ToLower().Contains(term)) ||
                     (a.User.CompanyDetail != null && a.User.CompanyDetail.Name != null && a.User.CompanyDetail.Name.ToLower().Contains(term)))) ||
                a.ApplicationApplicants.Any(aa => aa.Applicant != null &&
                    ((aa.Applicant.ApplicantDetail != null &&
                        (((aa.Applicant.ApplicantDetail.FirstName ?? "") + " " + (aa.Applicant.ApplicantDetail.LastName ?? "")).ToLower().Contains(term) ||
                         (aa.Applicant.ApplicantDetail.EmailAddress != null && aa.Applicant.ApplicantDetail.EmailAddress.ToLower().Contains(term)))) ||
                     (aa.Applicant.CompanyDetail != null && aa.Applicant.CompanyDetail.Name != null && aa.Applicant.CompanyDetail.Name.ToLower().Contains(term)) ||
                     (aa.Applicant.Service != null && aa.Applicant.Service.Name.ToLower().Contains(term)) ||
                     (aa.Applicant.ServiceVariant != null && aa.Applicant.ServiceVariant.Description != null && aa.Applicant.ServiceVariant.Description.ToLower().Contains(term)))) ||
                a.OrdersOfPayment.Any(op =>
                    (op.OfficialReceiptNumber != null && op.OfficialReceiptNumber.ToLower().Contains(term)) ||
                    (op.OpNumber != null && op.OpNumber.ToLower().Contains(term)) ||
                    (op.CheckName != null && op.CheckName.ToLower().Contains(term))) ||
                a.StatementsOfAccount.Any(soa =>
                    soa.SoaNumber != null && soa.SoaNumber.ToLower().Contains(term)) ||
                a.Histories.Any(h =>
                    (h.StaffName != null && h.StaffName.ToLower().Contains(term)) ||
                    (h.StaffRole != null && h.StaffRole.ToLower().Contains(term))));
        }

        if (!string.IsNullOrWhiteSpace(queueTab))
        {
            var tab = queueTab.Trim().ToLowerInvariant();

            if (tab == "issuance")
            {
                filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForIssuance);
            }
            else if (ApplicationStatusHelper.TryParseMultiStageRole(role, out var multiEval, out var multiAcc, out var multiCash))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        (multiEval && (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned)) ||
                        (multiAcc && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp)) ||
                        (multiCash && a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing))
                    );
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        !(
                            (multiEval && (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned)) ||
                            (multiAcc && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp)) ||
                            (multiCash && a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing))
                        ) && (
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Approved ||
                            a.Status == ApplicationStatus.Completed ||
                            (multiEval && (a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp || a.Status == ApplicationStatus.PendingPayment)) ||
                            (multiAcc && (a.StatementsOfAccount.Any() || a.Status == ApplicationStatus.PendingPayment || a.Status == ApplicationStatus.ReturnedForEvaluation)) ||
                            (multiCash && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Paid || op.Status == OpStatus.Returned))
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsAccountantRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status != ApplicationStatus.ForAccountant &&
                        a.Status != ApplicationStatus.ReturnedForOp && (
                            a.StatementsOfAccount.Any() ||
                            a.Histories.Any(h => h.StaffRole == "Accountant" || (h.Action != null && h.Action.Contains("Accountant")) || (h.Remarks != null && h.Remarks.Contains("Accountant"))) ||
                            (a.Remarks != null && a.Remarks.Contains("Accountant")) ||
                            a.Status == ApplicationStatus.PendingPayment ||
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Approved ||
                            a.Status == ApplicationStatus.Completed ||
                            a.Status == ApplicationStatus.ReturnedForEvaluation
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsCashierRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.PendingPayment && a.OrdersOfPayment.Any(op => op.Status == OpStatus.Billed || op.Status == OpStatus.Processing));
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status != ApplicationStatus.PendingPayment && (
                            a.OrdersOfPayment.Any(op => op.Status == OpStatus.Paid || op.Status == OpStatus.Returned) ||
                            a.Histories.Any(h => h.StaffRole == "Cashier" || (h.Action != null && h.Action.Contains("Cashier")) || (h.Remarks != null && h.Remarks.Contains("Cashier"))) ||
                            (a.Remarks != null && a.Remarks.Contains("Cashier")) ||
                            a.Status == ApplicationStatus.ForIssuance ||
                            a.Status == ApplicationStatus.Completed ||
                            a.Status == ApplicationStatus.Approved
                        )
                    );
                }
            }
            else if (ApplicationStatusHelper.IsEvaluatorRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.ReturnedForOp || a.Status == ApplicationStatus.PendingPayment || a.Status == ApplicationStatus.ForIssuance || a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Completed);
                }
            }
            else if (ApplicationStatusHelper.IsSupervisorOrDirectorRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.ForIssuance || a.Status == ApplicationStatus.Approved);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Completed);
                }
            }
            else if (ApplicationStatusHelper.IsLegalRole(role))
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a => (a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ReturnedForEvaluation || a.Status == ApplicationStatus.Returned) &&
                        (a.Remarks != null && (a.Remarks.Contains("Legal") || a.Remarks.Contains("Complaint") || a.Remarks.Contains("Request"))));
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Completed || a.Status == ApplicationStatus.Approved);
                }
            }
            else
            {
                if (tab == "pending")
                {
                    filteredQuery = filteredQuery.Where(a =>
                        a.Status == ApplicationStatus.Submitted ||
                        a.Status == ApplicationStatus.Evaluating ||
                        a.Status == ApplicationStatus.ReturnedForEvaluation ||
                        a.Status == ApplicationStatus.Returned ||
                        a.Status == ApplicationStatus.ForAccountant ||
                        a.Status == ApplicationStatus.ReturnedForOp ||
                        a.Status == ApplicationStatus.PendingPayment);
                }
                else if (tab == "history" || tab == "archived")
                {
                    filteredQuery = filteredQuery.Where(a => a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Completed);
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = scope.Trim().ToLowerInvariant();
            if (s == "queue")
            {
                filteredQuery = filteredQuery.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);
            }
            else if (s == "office")
            {
                filteredQuery = filteredQuery.Where(a => !string.IsNullOrEmpty(a.Office));
            }
        }

        if (!string.IsNullOrWhiteSpace(assignedTo))
        {
            var at = assignedTo.Trim().ToLowerInvariant();
            filteredQuery = filteredQuery.Where(a =>
                a.Remarks == null ||
                !a.Remarks.ToLower().Contains("endorsed to") ||
                a.Remarks.ToLower().Contains(at));
        }

        var filteredTotal = await filteredQuery.CountAsync(cancellationToken);

        var page = pageNumber < 1 ? 1 : pageNumber;
        var size = pageSize <= 0 ? 15 : pageSize;

        var elementFieldGuid = FormFieldConstants.ExamElements;
        var stationClassGuid1 = FormFieldConstants.ClassOfStation;
        var stationClassGuid2 = FormFieldConstants.StationClass;

        var rawList = await filteredQuery
            .OrderByDescending(a => a.IsPinned)
            .ThenByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ThenByDescending(a => a.CreatedAt)
            .Skip((page - 1) * size)
            .Take(size)
            .Select(app => new
            {
                app.Id,
                app.ReferenceNumber,
                app.ApplicationNumber,
                app.Status,
                app.Remarks,
                app.SubmissionMode,
                app.IsPinned,
                app.IsArchived,
                FieldOffice = app.Office ?? (app.Tenant != null ? app.Tenant.Name : null),
                SubmittedAt = app.CreatedAt,
                UpdatedAt = app.LastModifiedAt ?? app.CreatedAt,
                UserFirstName = app.User != null ? app.User.FirstName : null,
                UserLastName = app.User != null ? app.User.LastName : null,
                UserCompanyName = (app.User != null && app.User.CompanyDetail != null) ? app.User.CompanyDetail.Name : null,
                UserAccountType = app.User != null ? (Domain.Enums.ApplicantType?)app.User.AccountType : null,
                ApplicantCount = app.ApplicationApplicants.Count,
                AnyApplicantCompanyName = app.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Where(aa => aa.Applicant != null && aa.Applicant.CompanyDetail != null && !string.IsNullOrEmpty(aa.Applicant.CompanyDetail.Name))
                    .Select(aa => aa.Applicant!.CompanyDetail!.Name)
                    .FirstOrDefault(),
                AnyApplicantPersonalCompanyName = app.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Where(aa => aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.CompanyDetail != null && !string.IsNullOrEmpty(aa.Applicant.ApplicantDetail.CompanyDetail.Name))
                    .Select(aa => aa.Applicant!.ApplicantDetail!.CompanyDetail!.Name)
                    .FirstOrDefault(),
                PrimaryApplicant = app.ApplicationApplicants
                    .OrderBy(aa => aa.SequenceOrder)
                    .Select(aa => new
                {
                    ApplicantType = aa.Applicant != null ? (Domain.Enums.ApplicantType?)aa.Applicant.ApplicantType : null,
                    FirstName = (aa.Applicant != null && aa.Applicant.ApplicantDetail != null) ? aa.Applicant.ApplicantDetail.FirstName : null,
                    LastName = (aa.Applicant != null && aa.Applicant.ApplicantDetail != null) ? aa.Applicant.ApplicantDetail.LastName : null,
                    CompanyName = (aa.Applicant != null && aa.Applicant.CompanyDetail != null) ? aa.Applicant.CompanyDetail.Name : null,
                    ServiceName = (aa.Applicant != null && aa.Applicant.Service != null) ? aa.Applicant.Service.Name : null,
                    ServiceCode = (aa.Applicant != null && aa.Applicant.Service != null) ? aa.Applicant.Service.Code : null,
                    ServiceCategory = (aa.Applicant != null && aa.Applicant.Service != null && aa.Applicant.Service.ServiceCategory != null) ? aa.Applicant.Service.ServiceCategory.Name : null,
                    ServiceCategoryType = (aa.Applicant != null && aa.Applicant.Service != null && aa.Applicant.Service.ServiceCategory != null) ? (ServiceCategoryType?)aa.Applicant.Service.ServiceCategory.Type : null,
                    ServiceVariantName = (aa.Applicant != null && aa.Applicant.ServiceVariant != null) ? (aa.Applicant.ServiceVariant.Description ?? aa.Applicant.ServiceVariant.Type.ToString()) : null,
                    ServiceVariantType = (aa.Applicant != null && aa.Applicant.ServiceVariant != null) ? (ServiceVariantType?)aa.Applicant.ServiceVariant.Type : null,
                    SecondaryServiceVariantId = aa.Applicant != null ? aa.Applicant.SecondaryServiceVariantId : null,
                    SecondaryServiceVariantName = (aa.Applicant != null && aa.Applicant.SecondaryServiceVariant != null) ? (aa.Applicant.SecondaryServiceVariant.Description ?? aa.Applicant.SecondaryServiceVariant.Type.ToString()) : null,
                    IncludeModification = aa.Applicant != null && aa.Applicant.IncludeModification,
                    IncludeDuplicate = aa.Applicant != null && aa.Applicant.IncludeDuplicate,
                    Element = (aa.Applicant != null && aa.Applicant.FormSubmission != null && aa.Applicant.FormSubmission.FieldValues != null)
                        ? aa.Applicant.FormSubmission.FieldValues
                            .Where(fv => fv != null && (fv.FieldId == elementFieldGuid || fv.FieldId == stationClassGuid1 || fv.FieldId == stationClassGuid2))
                            .Select(fv => fv.Value)
                            .FirstOrDefault()
                        : null
                }).FirstOrDefault(),
                TopElement = app.FormSubmissions
                    .SelectMany(fs => fs.FieldValues)
                    .Where(fv => fv.FieldId == elementFieldGuid || fv.FieldId == stationClassGuid1 || fv.FieldId == stationClassGuid2)
                    .Select(fv => fv.Value)
                    .FirstOrDefault(),
                OfficialReceiptNumber = app.OrdersOfPayment
                    .OrderByDescending(o => o.PaidAt ?? o.CreatedAt)
                    .Select(o => o.OfficialReceiptNumber)
                    .FirstOrDefault(n => !string.IsNullOrEmpty(n)),
                HasSoa = app.StatementsOfAccount.Any(),
                HasOp = app.OrdersOfPayment.Any(),
                HasAccountantHistory = app.Histories.Any(h =>
                    h.StaffRole == "Accountant" ||
                    (h.Action != null && h.Action.Contains("Accountant") &&
                     !h.Action.Contains("Forwarded") &&
                     !h.Action.Contains("Forward") &&
                     !h.Action.Contains("Status updated to ForAccountant")) ||
                    (h.Remarks != null && h.Remarks.Contains("Accountant") &&
                     !h.Remarks.Contains("Forwarded") &&
                     !h.Remarks.Contains("Forward"))),
                HasCashierHistory = app.Histories.Any(h => h.StaffRole == "Cashier" || (h.Action != null && h.Action.Contains("Cashier")) || (h.Remarks != null && h.Remarks.Contains("Cashier"))),
                LatestIssuedDoc = app.IssuedDocumentDetails
                    .Where(d => !d.IsDeleted)
                    .OrderByDescending(d => d.LastModifiedAt ?? d.CreatedAt)
                    .Select(d => new
                    {
                        ApprovalStage = d.ApprovalStage.ToString(),
                        d.EndorsedToName,
                        d.EndorsedToRole
                    })
                    .FirstOrDefault(),
                RecentHistories = app.Histories
                    .OrderByDescending(h => h.Timestamp)
                    .Take(10)
                    .Select(h => new
                    {
                        h.PerformedByUserId,
                        h.StaffName,
                        h.StaffRole,
                        h.Action,
                        h.Remarks,
                        ToStatus = h.ToStatus.ToString(),
                        h.Timestamp
                    })
                    .ToList()
            })
            .ToListAsync(cancellationToken);

        var items = rawList.Select(x =>
        {
            var isBulkOrMulti = x.SubmissionMode == SubmissionMode.Bulk || x.ApplicantCount > 1;
            var resolvedCompanyName = !string.IsNullOrWhiteSpace(x.UserCompanyName)
                ? x.UserCompanyName.Trim()
                : (!string.IsNullOrWhiteSpace(x.PrimaryApplicant?.CompanyName)
                    ? x.PrimaryApplicant.CompanyName.Trim()
                    : (!string.IsNullOrWhiteSpace(x.AnyApplicantCompanyName)
                        ? x.AnyApplicantCompanyName.Trim()
                        : (!string.IsNullOrWhiteSpace(x.AnyApplicantPersonalCompanyName)
                            ? x.AnyApplicantPersonalCompanyName.Trim()
                            : null)));

            string applicantName = "Applicant";
            if ((isBulkOrMulti || x.UserAccountType == Domain.Enums.ApplicantType.Company || x.PrimaryApplicant?.ApplicantType == Domain.Enums.ApplicantType.Company) &&
                !string.IsNullOrWhiteSpace(resolvedCompanyName))
            {
                applicantName = resolvedCompanyName;
            }
            else if (!string.IsNullOrWhiteSpace(x.PrimaryApplicant?.CompanyName))
            {
                applicantName = x.PrimaryApplicant.CompanyName.Trim();
            }
            else if (!string.IsNullOrWhiteSpace(x.PrimaryApplicant?.FirstName) || !string.IsNullOrWhiteSpace(x.PrimaryApplicant?.LastName))
            {
                applicantName = $"{x.PrimaryApplicant?.FirstName} {x.PrimaryApplicant?.LastName}".Trim();
            }
            else if (!string.IsNullOrWhiteSpace(x.UserFirstName) || !string.IsNullOrWhiteSpace(x.UserLastName))
            {
                applicantName = $"{x.UserFirstName} {x.UserLastName}".Trim();
            }
            else if (!string.IsNullOrWhiteSpace(resolvedCompanyName))
            {
                applicantName = resolvedCompanyName;
            }

            string applicantType = !string.IsNullOrWhiteSpace(resolvedCompanyName) && isBulkOrMulti
                ? Domain.Enums.ApplicantType.Company.ToString()
                : (x.PrimaryApplicant?.ApplicantType?.ToString()
                    ?? x.UserAccountType?.ToString()
                    ?? "Individual");

            string serviceName = x.PrimaryApplicant?.ServiceName ?? "Application";
            string? element = EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(x.PrimaryApplicant?.Element)
                ?? EDGE.Application.Applications.Common.ElementDisplayResolver.Resolve(x.TopElement);

            var accountingHistoryEntry = x.RecentHistories
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            (h.StaffRole == null || (!h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Engineer", StringComparison.OrdinalIgnoreCase))) &&
                            (h.Action == null || (!h.Action.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Approved & Forwarded", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Re-submitted to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Status updated to ForAccountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Order of Payment initialized", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Assessment approved by Evaluator", StringComparison.OrdinalIgnoreCase))) &&
                            (h.Remarks == null || (!h.Remarks.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Remarks.Contains("Endorsed for Order of Payment review", StringComparison.OrdinalIgnoreCase))) &&
                            ((h.StaffRole != null && h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase)) ||
                             (h.Action != null && (h.Action.Contains("Financial Review", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("SOA Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.ForAccountant), StringComparison.OrdinalIgnoreCase)))) ||
                             (h.Remarks != null && (h.Remarks.Contains("Financial review", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase)))))
                .FirstOrDefault();
            string? accountingOfficer = accountingHistoryEntry?.StaffName?.Trim();
            Guid? accountingOfficerId = accountingHistoryEntry?.PerformedByUserId;

            var cashierHistoryEntry = x.RecentHistories
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            (h.StaffRole == null || (!h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))) &&
                            (h.Action == null || (!h.Action.Contains("Forwarded to Cashier", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Cashier", StringComparison.OrdinalIgnoreCase))) &&
                            (h.Remarks == null || !h.Remarks.Contains("Forwarded to Cashier", StringComparison.OrdinalIgnoreCase)) &&
                            ((h.StaffRole != null && h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase)) ||
                             (h.Action != null && (h.Action.Contains("Payment Verification", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Official Receipt", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("OR Issued", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.PendingPayment), StringComparison.OrdinalIgnoreCase)))) ||
                             (h.Remarks != null && (h.Remarks.Contains("Payment verification", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Official receipt", StringComparison.OrdinalIgnoreCase)))))
                .FirstOrDefault();
            string? cashierOfficer = cashierHistoryEntry?.StaffName?.Trim();
            Guid? cashierOfficerId = cashierHistoryEntry?.PerformedByUserId;

            var issuingHistoryEntry = x.RecentHistories
                .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                            ((h.Action != null && (h.Action.Contains("Document Issuance", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Issuance Started", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Document & License", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("License Issued", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Document Release", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("issued by", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.ForIssuance), StringComparison.OrdinalIgnoreCase)))) ||
                             (h.Remarks != null && h.Remarks.Contains("Document release process", StringComparison.OrdinalIgnoreCase)) ||
                             string.Equals(h.ToStatus, nameof(ApplicationStatus.Completed), StringComparison.OrdinalIgnoreCase)))
                .FirstOrDefault();
            string? issuingOfficer = issuingHistoryEntry?.StaffName?.Trim();
            Guid? issuingOfficerId = issuingHistoryEntry?.PerformedByUserId;

            string? evaluatingOfficer = null;
            Guid? evaluatingOfficerId = null;
            foreach (var h in x.RecentHistories)
            {
                var act = h.Action ?? string.Empty;
                var rem = h.Remarks ?? string.Empty;
                var role = h.StaffRole ?? string.Empty;

                bool isNonWorkflowUtility =
                    act.Contains("Pinned", StringComparison.OrdinalIgnoreCase) ||
                    act.Contains("Unpinned", StringComparison.OrdinalIgnoreCase) ||
                    act.Contains("Archived", StringComparison.OrdinalIgnoreCase) ||
                    act.Contains("Unarchived", StringComparison.OrdinalIgnoreCase) ||
                    act.Equals("Application Record Edited", StringComparison.OrdinalIgnoreCase);
                if (isNonWorkflowUtility)
                {
                    continue;
                }

                bool isRelease = act.Contains("Released", StringComparison.OrdinalIgnoreCase) ||
                                 act.Contains("Returned to Queue", StringComparison.OrdinalIgnoreCase) ||
                                 rem.Contains("Released by", StringComparison.OrdinalIgnoreCase) ||
                                 rem.Contains("Returned to queue", StringComparison.OrdinalIgnoreCase);
                if (isRelease && !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase))
                {
                    break;
                }

                bool isEvalTouch =
                    !string.IsNullOrWhiteSpace(h.StaffName) &&
                    !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) &&
                    !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase) &&
                    !role.Contains("Applicant", StringComparison.OrdinalIgnoreCase) &&
                    (role.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) ||
                     role.Contains("Engineer", StringComparison.OrdinalIgnoreCase) ||
                     role.Contains("Return Officer", StringComparison.OrdinalIgnoreCase) ||
                     act.Contains("Evaluation", StringComparison.OrdinalIgnoreCase) ||
                     act.Contains("Returned with Notice", StringComparison.OrdinalIgnoreCase) ||
                     act.Contains("Evaluated by", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(h.ToStatus, nameof(ApplicationStatus.Evaluating), StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(h.ToStatus, nameof(ApplicationStatus.ForAccountant), StringComparison.OrdinalIgnoreCase) ||
                     (act.Contains("Take Application", StringComparison.OrdinalIgnoreCase) &&
                      (string.Equals(h.ToStatus, nameof(ApplicationStatus.Evaluating), StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(h.ToStatus, nameof(ApplicationStatus.Submitted), StringComparison.OrdinalIgnoreCase))));

                if (isEvalTouch)
                {
                    evaluatingOfficer = h.StaffName!.Trim();
                    evaluatingOfficerId = h.PerformedByUserId;
                    break;
                }
            }

            string? assignedTo = null;
            if (!string.IsNullOrWhiteSpace(x.Remarks) && x.Remarks.Contains("endorsed to", StringComparison.OrdinalIgnoreCase))
            {
                var idx = x.Remarks.IndexOf("endorsed to", StringComparison.OrdinalIgnoreCase);
                var sub = x.Remarks.Substring(idx + 11).Trim(' ', ':', '-', '.');
                if (!string.IsNullOrWhiteSpace(sub))
                {
                    assignedTo = sub.Split(new[] { ',', '.', ';', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim();
                }
            }

            string? officerInCharge = x.Status switch
            {
                ApplicationStatus.Evaluating => evaluatingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.Returned => evaluatingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.ReturnedForEvaluation => evaluatingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.ForAccountant => accountingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.ReturnedForOp => accountingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.PendingPayment => cashierOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.ForIssuance => (!string.IsNullOrWhiteSpace(x.LatestIssuedDoc?.EndorsedToName) ? x.LatestIssuedDoc.EndorsedToName : null) ?? issuingOfficer ?? assignedTo ?? "Unassigned",
                ApplicationStatus.Completed or ApplicationStatus.Approved => issuingOfficer ?? evaluatingOfficer ?? assignedTo ?? "Authorized Officer",
                _ => assignedTo ?? evaluatingOfficer ?? "Unassigned"
            };

            string queueTabResult = ApplicationStatusHelper.DetermineQueueTab(
                x.Status,
                role,
                hasSoa: x.HasSoa,
                hasOp: x.HasOp,
                remarks: x.Remarks,
                hasAccountantHistory: x.HasAccountantHistory,
                hasCashierHistory: x.HasCashierHistory);

            return new EDGE.Application.Applications.Dtos.ApplicationActivityDto
            {
                Id = x.Id,
                ReferenceNumber = string.IsNullOrWhiteSpace(x.ReferenceNumber) ? string.Empty : x.ReferenceNumber.Trim(),
                ApplicationNumber = string.IsNullOrWhiteSpace(x.ApplicationNumber) ? null : x.ApplicationNumber.Trim(),
                ApplicantName = applicantName,
                ApplicantType = applicantType,
                SubmissionMode = x.SubmissionMode.ToString(),
                ApplicantCount = x.ApplicantCount > 0 ? x.ApplicantCount : 1,
                ServiceName = serviceName,
                ServiceCategory = string.IsNullOrWhiteSpace(x.PrimaryApplicant?.ServiceCategory) ? null : x.PrimaryApplicant.ServiceCategory.Trim(),
                ServiceVariantName = string.IsNullOrWhiteSpace(x.PrimaryApplicant?.ServiceVariantName) ? null : x.PrimaryApplicant.ServiceVariantName.Trim(),
                SecondaryServiceVariantId = x.PrimaryApplicant?.SecondaryServiceVariantId,
                SecondaryServiceVariantName = string.IsNullOrWhiteSpace(x.PrimaryApplicant?.SecondaryServiceVariantName) ? null : x.PrimaryApplicant.SecondaryServiceVariantName.Trim(),
                IncludeModification = x.PrimaryApplicant?.IncludeModification ?? false,
                IncludeDuplicate = x.PrimaryApplicant?.IncludeDuplicate ?? false,
                CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
                    x.PrimaryApplicant?.ServiceVariantType,
                    x.PrimaryApplicant?.IncludeModification ?? false,
                    x.PrimaryApplicant?.IncludeDuplicate ?? false,
                    x.PrimaryApplicant?.ServiceVariantName),
                ArtaProcessingTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
                    x.PrimaryApplicant?.ServiceCategoryType,
                    x.PrimaryApplicant?.ServiceCode,
                    x.PrimaryApplicant?.ServiceName,
                    x.PrimaryApplicant?.ServiceVariantType,
                    x.PrimaryApplicant?.IncludeModification ?? false,
                    x.PrimaryApplicant?.IncludeDuplicate ?? false),
                Element = string.IsNullOrWhiteSpace(element) ? null : element.Trim(),
                Status = x.Status.ToString(),
                QueueTab = queueTabResult,
                FieldOffice = string.IsNullOrWhiteSpace(x.FieldOffice) ? null : x.FieldOffice.Trim(),
                OfficerInCharge = string.IsNullOrWhiteSpace(officerInCharge) ? null : officerInCharge.Trim(),
                AssignedTo = string.IsNullOrWhiteSpace(assignedTo) ? null : assignedTo.Trim(),
                EvaluatingOfficer = string.IsNullOrWhiteSpace(evaluatingOfficer) ? null : evaluatingOfficer.Trim(),
                EvaluatingOfficerId = evaluatingOfficerId,
                AccountingOfficer = string.IsNullOrWhiteSpace(accountingOfficer) ? null : accountingOfficer.Trim(),
                AccountingOfficerId = accountingOfficerId,
                CashierOfficer = string.IsNullOrWhiteSpace(cashierOfficer) ? null : cashierOfficer.Trim(),
                CashierOfficerId = cashierOfficerId,
                IssuingOfficer = string.IsNullOrWhiteSpace(issuingOfficer) ? null : issuingOfficer.Trim(),
                IssuingOfficerId = issuingOfficerId,
                EndorsedTo = string.IsNullOrWhiteSpace(assignedTo) ? null : assignedTo.Trim(),
                SubmittedAt = x.SubmittedAt,
                UpdatedAt = x.UpdatedAt,
                IsPinned = x.IsPinned,
                IsArchived = x.IsArchived,
                OfficialReceiptNumber = string.IsNullOrWhiteSpace(x.OfficialReceiptNumber) ? null : x.OfficialReceiptNumber.Trim(),
                IssuanceApprovalStage = x.LatestIssuedDoc?.ApprovalStage,
                IssuanceEndorsedToName = x.LatestIssuedDoc?.EndorsedToName,
                IssuanceEndorsedToRole = x.LatestIssuedDoc?.EndorsedToRole
            };
        }).ToList();

        return new EDGE.Application.Applications.Dtos.PagedApplicationActivitiesDto
        {
            Items = items,
            PageNumber = page,
            PageSize = size,
            TotalCount = filteredTotal
        };
    }

    public async Task<List<EDGE.Application.Applications.Dtos.ApplicationDto>> GetApplicationDtosAsync(ApplicationStatus? status = null, string? queueTab = null, string? scope = null, CancellationToken cancellationToken = default)
    {
        var query = _context.Applications
            .AsNoTracking()
            .AsQueryable();

        // Agency portal feed never shows unsubmitted client Drafts nor archived applications
        query = query.Where(a => a.Status != ApplicationStatus.Draft && !a.IsArchived);

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(queueTab))
        {
            var tab = queueTab.Trim().ToLowerInvariant();
            if (tab == "pending")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Submitted || a.Status == ApplicationStatus.Evaluating || a.Status == ApplicationStatus.ForAccountant || a.Status == ApplicationStatus.PendingPayment);
            }
            else if (tab == "history")
            {
                query = query.Where(a => a.Status == ApplicationStatus.Approved || a.Status == ApplicationStatus.Returned || a.Status == ApplicationStatus.Completed);
            }
        }

        return await query
            .OrderByDescending(a => a.IsPinned)
            .ThenByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ThenByDescending(a => a.CreatedAt)
            .Select(app => new EDGE.Application.Applications.Dtos.ApplicationDto
            {
                Id = app.Id,
                TenantId = app.TenantId,
                ScheduleId = app.ScheduleId,
                RegionId = app.RegionId,
                Office = app.Office ?? (app.Tenant != null ? app.Tenant.Name : null),
                ApplicationNumber = app.ApplicationNumber,
                ReferenceNumber = app.ReferenceNumber,
                Status = app.Status.ToString(),
                SubmissionMode = app.SubmissionMode.ToString(),
                DataEntryMethod = app.DataEntryMethod != null ? app.DataEntryMethod.Value.ToString() : null,
                Remarks = app.Remarks,
                UserId = app.UserId,
                IsGuest = app.IsGuest,
                IsPinned = app.IsPinned,
                IsArchived = app.IsArchived,
                CreatedAt = app.CreatedAt,
                LastModifiedAt = app.LastModifiedAt,
                UpdatedAt = app.LastModifiedAt ?? app.CreatedAt,
                FilingUser = app.User != null ? new EDGE.Application.Applications.Dtos.FilingUserDto
                {
                    Id = app.User.Id,
                    Name = (app.User.FirstName + " " + app.User.LastName).Trim(),
                    Email = app.User.Email,
                    AccountType = app.User.AccountType.ToString(),
                    Company = app.User.CompanyDetail != null ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                    {
                        Id = app.User.CompanyDetail.Id,
                        BarangayId = app.User.CompanyDetail.BarangayId,
                        Address = app.User.CompanyDetail.Address,
                        Name = app.User.CompanyDetail.Name,
                        RegistrationNumber = app.User.CompanyDetail.RegistrationNumber,
                        ContactNumber = app.User.CompanyDetail.ContactNumber,
                        Email = app.User.CompanyDetail.Email,
                        EntityType = app.User.CompanyDetail.EntityType != null ? app.User.CompanyDetail.EntityType.Value.ToString() : null
                    } : null
                } : null,
                Applicants = app.ApplicationApplicants.Select(aa => new EDGE.Application.Applicants.Dtos.ApplicantDto
                {
                    Id = aa.Applicant != null ? aa.Applicant.Id : Guid.Empty,
                    TenantId = aa.Applicant != null ? aa.Applicant.TenantId : Guid.Empty,
                    UserId = aa.Applicant != null ? aa.Applicant.UserId : null,
                    IsGuest = aa.Applicant != null ? aa.Applicant.IsGuest : true,
                    ApplicantType = aa.Applicant != null ? aa.Applicant.ApplicantType.ToString() : "Individual",
                    Status = aa.Applicant != null
                        ? (app.Status != ApplicationStatus.Draft && aa.Applicant.Status == ApplicantStatus.Incomplete && string.IsNullOrWhiteSpace(aa.Applicant.EvaluationRemarks)
                            ? ApplicantStatus.Complete.ToString()
                            : aa.Applicant.Status.ToString())
                        : "Incomplete",
                    EvaluationRemarks = aa.Applicant != null ? aa.Applicant.EvaluationRemarks : null,
                    ServiceId = aa.Applicant != null ? aa.Applicant.ServiceId : null,
                    ServiceVariantId = aa.Applicant != null ? aa.Applicant.ServiceVariantId : null,
                    SecondaryServiceVariantId = aa.Applicant != null ? aa.Applicant.SecondaryServiceVariantId : null,
                    IncludeModification = aa.Applicant != null && aa.Applicant.IncludeModification,
                    IncludeDuplicate = aa.Applicant != null && aa.Applicant.IncludeDuplicate,
                    SubmissionId = aa.Applicant != null
                        ? (aa.Applicant.FormSubmission != null
                            ? (Guid?)aa.Applicant.FormSubmission.Id
                            : (app.FormSubmissions != null
                                ? app.FormSubmissions.Where(fs => fs != null && fs.ApplicantId == aa.Applicant.Id).Select(fs => (Guid?)fs.Id).FirstOrDefault()
                                : null))
                        : null,
                    Company = (aa.Applicant != null && aa.Applicant.CompanyDetail != null)
                        ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                        {
                            Id = aa.Applicant.CompanyDetail.Id,
                            BarangayId = aa.Applicant.CompanyDetail.BarangayId,
                            Address = aa.Applicant.CompanyDetail.Address,
                            Name = aa.Applicant.CompanyDetail.Name,
                            RegistrationNumber = aa.Applicant.CompanyDetail.RegistrationNumber,
                            ContactNumber = aa.Applicant.CompanyDetail.ContactNumber,
                            Email = aa.Applicant.CompanyDetail.Email,
                            EntityType = aa.Applicant.CompanyDetail.EntityType != null ? aa.Applicant.CompanyDetail.EntityType.Value.ToString() : null
                        }
                        : (aa.Applicant != null && aa.Applicant.ApplicantDetail != null && aa.Applicant.ApplicantDetail.CompanyDetail != null)
                        ? new EDGE.Application.Applicants.Dtos.CompanyDetailDto
                        {
                            Id = aa.Applicant.ApplicantDetail.CompanyDetail.Id,
                            BarangayId = aa.Applicant.ApplicantDetail.CompanyDetail.BarangayId,
                            Address = aa.Applicant.ApplicantDetail.CompanyDetail.Address,
                            Name = aa.Applicant.ApplicantDetail.CompanyDetail.Name,
                            RegistrationNumber = aa.Applicant.ApplicantDetail.CompanyDetail.RegistrationNumber,
                            ContactNumber = aa.Applicant.ApplicantDetail.ContactNumber,
                            Email = aa.Applicant.ApplicantDetail.CompanyDetail.Email,
                            EntityType = aa.Applicant.ApplicantDetail.CompanyDetail.EntityType != null ? aa.Applicant.ApplicantDetail.CompanyDetail.EntityType.Value.ToString() : null
                        }
                        : null,
                    Details = aa.Applicant != null && aa.Applicant.ApplicantDetail != null ? new EDGE.Application.Applicants.Dtos.ApplicantDetailDto
                    {
                        Id = aa.Applicant.ApplicantDetail.Id,
                        BarangayId = aa.Applicant.ApplicantDetail.BarangayId ?? Guid.Empty,
                        Address = aa.Applicant.ApplicantDetail.Address,
                        FirstName = aa.Applicant.ApplicantDetail.FirstName,
                        MiddleName = aa.Applicant.ApplicantDetail.MiddleName,
                        LastName = aa.Applicant.ApplicantDetail.LastName,
                        Suffix = aa.Applicant.ApplicantDetail.Suffix,
                        Nationality = aa.Applicant.ApplicantDetail.Nationality,
                        Sex = aa.Applicant.ApplicantDetail.Sex,
                        Height = aa.Applicant.ApplicantDetail.Height,
                        Weight = aa.Applicant.ApplicantDetail.Weight,
                        BirthDate = aa.Applicant.ApplicantDetail.BirthDate,
                        ContactNumber = aa.Applicant.ApplicantDetail.ContactNumber,
                        EmailAddress = aa.Applicant.ApplicantDetail.EmailAddress,
                        ZipCode = aa.Applicant.ApplicantDetail.ZipCode,
                        SchoolAttended = aa.Applicant.ApplicantDetail.SchoolAttended,
                        CourseTaken = aa.Applicant.ApplicantDetail.CourseTaken,
                        YearGraduated = aa.Applicant.ApplicantDetail.YearGraduated,
                        ESignature = aa.Applicant.ApplicantDetail.ESignature
                    } : null,
                    FormFieldValues = (app.FormSubmissions ?? Enumerable.Empty<Domain.Entities.FormSubmission>())
                        .Where(fs => fs != null && aa.Applicant != null && (fs.ApplicantId == aa.Applicant.Id || (app.ApplicationApplicants != null && app.ApplicationApplicants.Count == 1 && (fs.ApplicantId == Guid.Empty || fs.ApplicantId == app.Id))))
                        .Where(fs => fs.FieldValues != null)
                        .SelectMany(fs => fs.FieldValues)
                        .Where(fv => fv != null)
                        .Select(fv => new EDGE.Application.Applicants.Dtos.FormFieldValueDto
                        {
                            FieldId = fv.FieldId,
                            FieldLabel = fv.Field != null ? fv.Field.Label : (fv.CustomLabel ?? "Field"),
                            Value = fv.Value
                        }).ToList()
                }).ToList(),
                StatementsOfAccount = app.StatementsOfAccount.Where(s => !s.IsDeleted).Select(s => new EDGE.Application.Applications.Dtos.StatementOfAccountDto
                {
                    Id = s.Id,
                    ApplicationId = s.ApplicationId,
                    ApplicantId = s.ApplicantId,
                    SoaNumber = s.SoaNumber,
                    Status = s.Status.ToString(),
                    IssuedToType = s.IssuedToType.ToString(),
                    IssuedToName = s.IssuedToName,
                    IssuedToAddress = s.IssuedToAddress,
                    TotalAmount = s.TotalAmount,
                    DueDate = s.DueDate,
                    CreatedAt = s.CreatedAt,
                    PreparedByUserId = s.PreparedByUserId,
                    ApprovedByUserId = s.ApprovedByUserId,
                    Remarks = s.Remarks,
                    SoaNoteId = s.SoaNoteId,
                    SoaNoteText = s.SoaNote != null ? s.SoaNote.Notes : null,
                    PreparedByName = s.Histories.Where(h => h.StaffRole != null && h.StaffRole.Contains("Evaluator")).OrderByDescending(h => h.Timestamp).Select(h => h.StaffName).FirstOrDefault()
                                     ?? app.Histories.Where(h => h.StaffRole != null && h.StaffRole.Contains("Evaluator")).OrderByDescending(h => h.Timestamp).Select(h => h.StaffName).FirstOrDefault() ?? "EVALUATOR",
                    ApprovedByName = s.Histories.Where(h => h.StaffRole != null && (h.StaffRole.Contains("Chief") || h.StaffRole.Contains("Director"))).OrderByDescending(h => h.Timestamp).Select(h => h.StaffName).FirstOrDefault()
                                     ?? app.Histories.Where(h => h.StaffRole != null && (h.StaffRole.Contains("Chief") || h.StaffRole.Contains("Director"))).OrderByDescending(h => h.Timestamp).Select(h => h.StaffName).FirstOrDefault() ?? "CHIEF, EOD",
                    LineItems = s.LineItems.Select(li => new EDGE.Application.Applications.Dtos.SoaLineItemDto
                    {
                        Id = li.Id,
                        Particular = li.Particular,
                        ItemCode = li.ItemCode,
                        Description = li.Description,
                        PeriodOfCoverageStart = li.PeriodOfCoverageStart,
                        PeriodOfCoverageEnd = li.PeriodOfCoverageEnd,
                        ValidityYears = li.ValidityYears,
                        NoOfUnits = li.NoOfUnits,
                        FeeRate = li.FeeRate,
                        Amount = li.Amount
                    }).ToList(),
                    Histories = s.Histories.Select(sh => new EDGE.Application.Applications.Dtos.SoaHistoryDto
                    {
                        Id = sh.Id,
                        Action = sh.Action,
                        FromStatus = sh.FromStatus != null ? sh.FromStatus.Value.ToString() : null,
                        ToStatus = sh.ToStatus.ToString(),
                        PerformedByUserId = sh.PerformedByUserId,
                        StaffName = sh.StaffName,
                        StaffRole = sh.StaffRole,
                        Remarks = sh.Remarks,
                        Timestamp = sh.Timestamp
                    }).ToList()
                }).ToList(),
                OrdersOfPayment = app.OrdersOfPayment.Select(op => new EDGE.Application.Applications.Dtos.OrderOfPaymentDto
                {
                    Id = op.Id,
                    ApplicationId = op.ApplicationId,
                    StatementOfAccountId = op.StatementOfAccountId,
                    OpNumber = op.OpNumber,
                    Status = op.Status.ToString(),
                    AmountDue = op.AmountDue,
                    AmountReceived = op.AmountReceived,
                    PaymentMethod = op.PaymentMethod != null ? op.PaymentMethod.Value.ToString() : null,
                    OfficialReceiptNumber = op.OfficialReceiptNumber,
                    CheckNumber = op.CheckNumber,
                    CheckName = op.CheckName,
                    CheckBank = op.CheckBank,
                    CheckDate = op.CheckDate,
                    VerifiedByCashierId = op.VerifiedByCashierId,
                    PaidAt = op.PaidAt,
                    Remarks = op.Remarks,
                    Histories = op.Histories.Select(oph => new EDGE.Application.Applications.Dtos.OpHistoryDto
                    {
                        Id = oph.Id,
                        Action = oph.Action,
                        FromStatus = oph.FromStatus != null ? oph.FromStatus.Value.ToString() : null,
                        ToStatus = oph.ToStatus.ToString(),
                        PerformedByUserId = oph.PerformedByUserId,
                        StaffName = oph.StaffName,
                        StaffRole = oph.StaffRole,
                        OfficialReceiptNumber = oph.OfficialReceiptNumber,
                        Remarks = oph.Remarks,
                        Timestamp = oph.Timestamp
                    }).ToList()
                }).ToList(),
                Histories = app.Histories.Select(h => new EDGE.Application.Applications.Dtos.ApplicationHistoryDto
                {
                    Id = h.Id,
                    Action = h.Action,
                    FromStatus = h.FromStatus != null ? h.FromStatus.Value.ToString() : null,
                    ToStatus = h.ToStatus.ToString(),
                    PerformedByUserId = h.PerformedByUserId,
                    StaffName = h.StaffName,
                    StaffRole = h.StaffRole,
                    Remarks = h.Remarks,
                    Timestamp = h.Timestamp
                }).ToList(),
                CorrectionAuditTrails = app.CorrectionAuditTrails.Select(c => new EDGE.Application.Applications.Dtos.CorrectionAuditTrailDto
                {
                    Id = c.Id,
                    Category = c.Category,
                    FieldName = c.FieldName,
                    OldValue = c.OldValue,
                    NewValue = c.NewValue,
                    CorrectedByStaff = c.CorrectedByStaff,
                    CorrectedAt = c.CorrectedAt
                }).ToList()
            })
            .ToListAsync(cancellationToken);
    }

    public async Task<List<Domain.Entities.Application>> GetByApplicantIdAsync(Guid applicantId, CancellationToken cancellationToken = default)
    {
        return await _context.Applications
            .AsSplitQuery()
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
            .Include(a => a.ApplicationRequirements)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues)
                    .ThenInclude(fv => fv.Field)
            .Where(a => a.ApplicationApplicants.Any(aa => aa.ApplicantId == applicantId))
            .OrderByDescending(a => a.LastModifiedAt ?? a.CreatedAt)
            .ToListAsync(cancellationToken);
    }



    public Task UpdateAsync(Domain.Entities.Application application, CancellationToken cancellationToken = default)
    {
        var entry = _context.Entry(application);
        if (entry.State == EntityState.Detached)
        {
            _context.Applications.Update(application);
        }
        return Task.CompletedTask;
    }

    public Task DeleteAsync(Domain.Entities.Application application, CancellationToken cancellationToken = default)
    {
        _context.Applications.Remove(application);
        return Task.CompletedTask;
    }

    public async Task AddApplicationApplicantAsync(ApplicationApplicant appApplicant, CancellationToken cancellationToken = default)
    {
        await _context.ApplicationApplicants.AddAsync(appApplicant, cancellationToken);
    }

    public async Task AddApplicationRequirementAsync(ApplicationRequirement appRequirement, CancellationToken cancellationToken = default)
    {
        await _context.ApplicationRequirements.AddAsync(appRequirement, cancellationToken);
    }

    public Task UpdateApplicationRequirementAsync(ApplicationRequirement appRequirement, CancellationToken cancellationToken = default)
    {
        var entry = _context.Entry(appRequirement);
        if (entry.State == EntityState.Detached)
        {
            _context.ApplicationRequirements.Update(appRequirement);
        }
        return Task.CompletedTask;
    }

    public Task DeleteApplicationRequirementAsync(ApplicationRequirement appRequirement, CancellationToken cancellationToken = default)
    {
        _context.ApplicationRequirements.Remove(appRequirement);
        return Task.CompletedTask;
    }

    public async Task<List<ApplicationRequirement>> GetApplicantRequirementsAsync(Guid applicationId, Guid applicantId, CancellationToken cancellationToken = default)
    {
        var list = await _context.ApplicationRequirements
            .Include(r => r.StoredFile)
            .Include(r => r.Requirement)
            .Include(r => r.ServiceVariantRequirement)
            .Where(r => r.ApplicationId == applicationId && r.ApplicantId == applicantId)
            .ToListAsync(cancellationToken);

        if (list.Count == 0)
        {
            var applicantCount = await _context.ApplicationApplicants
                .CountAsync(aa => aa.ApplicationId == applicationId, cancellationToken);

            if (applicantCount <= 1)
            {
                var fallback = await _context.ApplicationRequirements
                    .Include(r => r.StoredFile)
                    .Include(r => r.Requirement)
                    .Include(r => r.ServiceVariantRequirement)
                    .Where(r => r.ApplicationId == applicationId && (r.ApplicantId == applicationId || r.ApplicantId == Guid.Empty))
                    .ToListAsync(cancellationToken);

                if (fallback.Count > 0)
                {
                    return fallback;
                }
            }
        }

        return list;
    }

    public async Task AddApplicationStatusHistoryAsync(ApplicationStatusHistory statusHistory, CancellationToken cancellationToken = default)
    {
        await _context.ApplicationStatusHistories.AddAsync(statusHistory, cancellationToken);
    }

    public async Task AddFormSubmissionAsync(FormSubmission formSubmission, CancellationToken cancellationToken = default)
    {
        await _context.FormSubmissions.AddAsync(formSubmission, cancellationToken);
    }

    public async Task AddFormFieldValueAsync(FormFieldValue fieldValue, CancellationToken cancellationToken = default)
    {
        await _context.FormFieldValues.AddAsync(fieldValue, cancellationToken);
    }

    public async Task<StatementOfAccount?> GetSoaByIdAsync(Guid soaId, CancellationToken cancellationToken = default)
    {
        return await _context.StatementsOfAccount
            .Include(s => s.Application)
            .Include(s => s.LineItems)
            .Include(s => s.Histories)
            .Include(s => s.SoaNote)
            .FirstOrDefaultAsync(s => s.Id == soaId, cancellationToken);
    }

    public async Task<bool> SoaNumberExistsAsync(Guid tenantId, string soaNumber, Guid? excludeSoaId = null, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(soaNumber)) return false;
        var clean = soaNumber.Trim().ToLowerInvariant();
        return await _context.StatementsOfAccount
            .IgnoreQueryFilters()
            .AnyAsync(s =>
                !s.IsDeleted &&
                (excludeSoaId == null || s.Id != excludeSoaId.Value) &&
                s.SoaNumber.ToLower() == clean &&
                (tenantId == Guid.Empty || (s.Application != null && s.Application.TenantId == tenantId)),
                cancellationToken);
    }

    public async Task AddSoaAsync(StatementOfAccount soa, CancellationToken cancellationToken = default)
    {
        await _context.StatementsOfAccount.AddAsync(soa, cancellationToken);
    }

    public async Task AddSoaLineItemAsync(SoaLineItem lineItem, CancellationToken cancellationToken = default)
    {
        await _context.Set<SoaLineItem>().AddAsync(lineItem, cancellationToken);
    }

    public async Task<OrderOfPayment?> GetOpByIdAsync(Guid opId, CancellationToken cancellationToken = default)
    {
        return await _context.OrdersOfPayment
            .Include(o => o.Application)
                .ThenInclude(a => a.OrdersOfPayment)
            .Include(o => o.Application)
                .ThenInclude(a => a.StatementsOfAccount)
            .Include(o => o.StatementOfAccount)
                .ThenInclude(s => s.LineItems)
            .Include(o => o.Histories)
            .FirstOrDefaultAsync(o => o.Id == opId, cancellationToken);
    }

    public async Task<bool> OpNumberExistsAsync(Guid tenantId, string opNumber, Guid? excludeOpId = null, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(opNumber)) return false;
        var clean = opNumber.Trim().ToLowerInvariant();
        return await _context.OrdersOfPayment
            .IgnoreQueryFilters()
            .AnyAsync(o =>
                !o.IsDeleted &&
                (excludeOpId == null || o.Id != excludeOpId.Value) &&
                o.OpNumber.ToLower() == clean &&
                (tenantId == Guid.Empty || (o.Application != null && o.Application.TenantId == tenantId)),
                cancellationToken);
    }

    public async Task AddOpAsync(OrderOfPayment op, CancellationToken cancellationToken = default)
    {
        await _context.OrdersOfPayment.AddAsync(op, cancellationToken);
    }

    public async Task AddApplicationHistoryAsync(ApplicationHistory history, CancellationToken cancellationToken = default)
    {
        await _context.ApplicationHistories.AddAsync(history, cancellationToken);
    }

    public async Task AddSoaHistoryAsync(SoaHistory history, CancellationToken cancellationToken = default)
    {
        await _context.SoaHistories.AddAsync(history, cancellationToken);
    }

    public async Task AddOpHistoryAsync(OpHistory history, CancellationToken cancellationToken = default)
    {
        await _context.OpHistories.AddAsync(history, cancellationToken);
    }

    public async Task AddCorrectionAuditTrailAsync(CorrectionAuditTrail trail, CancellationToken cancellationToken = default)
    {
        await _context.CorrectionAuditTrails.AddAsync(trail, cancellationToken);
    }

    public async Task AddCompanyDetailAsync(CompanyDetail companyDetail, CancellationToken cancellationToken = default)
    {
        await _context.CompanyDetails.AddAsync(companyDetail, cancellationToken);
    }

    public async Task AddIssuedDocumentDetailAsync(IssuedDocumentDetail issuedDoc, CancellationToken cancellationToken = default)
    {
        await _context.IssuedDocumentDetails.AddAsync(issuedDoc, cancellationToken);
    }

    public async Task<IssuedDocumentDetail?> GetIssuedDocumentByApplicationIdAsync(Guid applicationId, CancellationToken cancellationToken = default)
    {
        return await _context.IssuedDocumentDetails
            .Include(d => d.Application)
            .Include(d => d.Applicant)
            .OrderByDescending(d => d.CreatedAt)
            .FirstOrDefaultAsync(d => d.ApplicationId == applicationId, cancellationToken);
    }

    public async Task<Domain.Entities.Application?> FindExamApplicationByAdmissionCodeAsync(
        string code,
        Guid? tenantId = null,
        Guid? scheduleId = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        var cleanCode = code.Trim();
        if (cleanCode.Contains("code=", StringComparison.OrdinalIgnoreCase))
        {
            var idx = cleanCode.IndexOf("code=", StringComparison.OrdinalIgnoreCase);
            cleanCode = Uri.UnescapeDataString(cleanCode[(idx + 5)..].Split('&', '#', ' ')[0]).Trim();
        }

        var lowerCode = cleanCode.ToLowerInvariant();
        var upperCode = cleanCode.ToUpperInvariant();
        var strippedPrefix = upperCode.StartsWith("NTC-VERIFY-", StringComparison.OrdinalIgnoreCase)
            ? upperCode["NTC-VERIFY-".Length..].Trim()
            : upperCode;
        var lowerStripped = strippedPrefix.ToLowerInvariant();
        var isGuid = Guid.TryParse(cleanCode, out var parsedGuid) || Guid.TryParse(strippedPrefix, out parsedGuid);

        // 1. Direct match in IssuedDocumentDetails
        var docQuery = _context.IssuedDocumentDetails
            .AsNoTracking()
            .Where(d => !d.IsDeleted);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            docQuery = docQuery.Where(d => d.Application != null && d.Application.TenantId == tenantId.Value);
        }

        var matchedDocAppId = await docQuery
            .Where(d =>
                (d.QrVerificationCode != null && d.QrVerificationCode.ToLower() == lowerCode) ||
                d.FormNumber.ToLower() == lowerCode ||
                d.FormNumber.ToLower() == lowerStripped ||
                (d.LicenseNumber != null && (d.LicenseNumber.ToLower() == lowerCode || d.LicenseNumber.ToLower() == lowerStripped)) ||
                (isGuid && (d.Id == parsedGuid || d.ApplicationId == parsedGuid || d.ApplicantId == parsedGuid)))
            .OrderByDescending(d => d.IssueDate)
            .Select(d => (Guid?)d.ApplicationId)
            .FirstOrDefaultAsync(cancellationToken);

        if (matchedDocAppId.HasValue && matchedDocAppId.Value != Guid.Empty)
        {
            return await GetByIdWithDetailsAsync(matchedDocAppId.Value, cancellationToken);
        }

        // 2. Direct match in Applications by ReferenceNumber, ApplicationNumber, or GUID
        var appQuery = _context.Applications
            .AsNoTracking()
            .Where(a => !a.IsDeleted && a.Status != ApplicationStatus.Draft);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            appQuery = appQuery.Where(a => a.TenantId == tenantId.Value);
        }

        var matchedAppId = await appQuery
            .Where(a =>
                (a.ReferenceNumber != null && (a.ReferenceNumber.ToLower() == lowerCode || a.ReferenceNumber.ToLower() == lowerStripped)) ||
                (a.ApplicationNumber != null && (a.ApplicationNumber.ToLower() == lowerCode || a.ApplicationNumber.ToLower() == lowerStripped)) ||
                (isGuid && (a.Id == parsedGuid || a.ApplicationApplicants.Any(aa => aa.ApplicantId == parsedGuid))))
            .OrderByDescending(a => a.CreatedAt)
            .Select(a => (Guid?)a.Id)
            .FirstOrDefaultAsync(cancellationToken);

        if (matchedAppId.HasValue && matchedAppId.Value != Guid.Empty)
        {
            return await GetByIdWithDetailsAsync(matchedAppId.Value, cancellationToken);
        }

        // 3. Fallback match on deterministic 12-character hex prefix (NTC-VERIFY-<12chars>)
        if (strippedPrefix.Length >= 8)
        {
            var candidates = await GetExamApplicationsForAdmissionAsync(scheduleId, tenantId, cancellationToken);
            var matchedCandidate = candidates.FirstOrDefault(a =>
                a.Id.ToString("N").StartsWith(strippedPrefix, StringComparison.OrdinalIgnoreCase) ||
                a.IssuedDocumentDetails.Any(d =>
                    d.Id.ToString("N").StartsWith(strippedPrefix, StringComparison.OrdinalIgnoreCase) ||
                    (d.QrVerificationCode != null && d.QrVerificationCode.Contains(strippedPrefix, StringComparison.OrdinalIgnoreCase))) ||
                a.ApplicationApplicants.Any(aa =>
                    aa.ApplicantId.ToString("N").StartsWith(strippedPrefix, StringComparison.OrdinalIgnoreCase)));

            if (matchedCandidate != null)
            {
                return await GetByIdWithDetailsAsync(matchedCandidate.Id, cancellationToken);
            }
        }

        return null;
    }

    public async Task<List<Domain.Entities.Application>> GetExamApplicationsForAdmissionAsync(
        Guid? scheduleId = null,
        Guid? tenantId = null,
        CancellationToken cancellationToken = default)
    {
        var query = _context.Applications
            .AsNoTrackingWithIdentityResolution()
            .AsSplitQuery()
            .Include(a => a.Schedule)
            .Include(a => a.User)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ApplicantDetail)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.Service)
                        .ThenInclude(s => s!.ServiceCategory)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.ServiceVariant)
            .Include(a => a.ApplicationApplicants)
                .ThenInclude(aa => aa.Applicant)
                    .ThenInclude(app => app!.SecondaryServiceVariant)
            .Include(a => a.FormSubmissions)
                .ThenInclude(fs => fs.FieldValues)
                    .ThenInclude(fv => fv.Field)
            .Include(a => a.ApplicationRequirements)
                .ThenInclude(ar => ar.StoredFile)
            .Include(a => a.ApplicationRequirements)
                .ThenInclude(ar => ar.Requirement)
            .Include(a => a.OrdersOfPayment)
            .Include(a => a.IssuedDocumentDetails)
            .Include(a => a.Histories)
            .Where(a => !a.IsDeleted && !a.IsArchived && a.Intent == ApplicationIntent.Regular && a.Status != ApplicationStatus.Draft);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            query = query.Where(a => a.TenantId == tenantId.Value);
        }

        if (scheduleId.HasValue && scheduleId.Value != Guid.Empty)
        {
            query = query.Where(a => a.ScheduleId == scheduleId.Value);
        }
        else
        {
            query = query.Where(a =>
                a.ScheduleId != null ||
                a.IssuedDocumentDetails.Any(d => d.DocumentType.ToLower().Contains("admission")) ||
                a.ApplicationApplicants.Any(aa =>
                    aa.Applicant != null &&
                    aa.Applicant.Service != null &&
                    (aa.Applicant.Service.Code.StartsWith("NTC_1_01") ||
                     aa.Applicant.Service.Name.ToLower().Contains("admission slip") ||
                     aa.Applicant.Service.Name.ToLower().Contains("examination") ||
                     (aa.Applicant.Service.ServiceCategory != null &&
                      (aa.Applicant.Service.ServiceCategory.Type == ServiceCategoryType.Exam ||
                       aa.Applicant.Service.ServiceCategory.Name.ToLower().Contains("exam"))))));
        }

        return await query
            .OrderByDescending(a => a.CreatedAt)
            .Take(200)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> UserExistsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await _context.Users.AnyAsync(u => u.Id == userId, cancellationToken);
    }

    public async Task<EDGE.Application.Applications.Dtos.RegionalSignatoriesDto> GetRegionalSignatoriesAsync(Guid? tenantId, Guid? regionId, CancellationToken cancellationToken = default)
    {
        var dto = new EDGE.Application.Applications.Dtos.RegionalSignatoriesDto();

        Domain.Entities.Region? region = null;
        if (regionId.HasValue && regionId.Value != Guid.Empty)
        {
            region = await _context.Regions.AsNoTracking().FirstOrDefaultAsync(r => r.Id == regionId.Value, cancellationToken);
        }

        if (region == null && tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            var tenant = await _context.Tenants.AsNoTracking().Include(t => t.Region).FirstOrDefaultAsync(t => t.Id == tenantId.Value, cancellationToken);
            if (tenant != null)
            {
                region = tenant.Region;
                dto.OfficeName = tenant.Name;
                if (!regionId.HasValue) regionId = tenant.RegionId;
            }
        }

        if (region != null)
        {
            dto.RegionName = region.Name;
            dto.RegionCode = region.Code;
            if (string.IsNullOrWhiteSpace(dto.OfficeName))
            {
                dto.OfficeName = region.Name;
            }
        }

        var memberQuery = _context.TenantMembers
            .AsNoTracking()
            .Include(tm => tm.Role)
            .Include(tm => tm.User)
            .Include(tm => tm.Tenant)
                .ThenInclude(t => t.Region)
            .Where(tm => !tm.IsDeleted && !tm.IsVacant && tm.UserId != null && tm.User != null && !tm.User.IsDeleted);

        if (tenantId.HasValue && tenantId.Value != Guid.Empty)
        {
            memberQuery = memberQuery.Where(tm => tm.TenantId == tenantId.Value);
        }
        else if (regionId.HasValue && regionId.Value != Guid.Empty)
        {
            memberQuery = memberQuery.Where(tm => tm.Tenant != null && tm.Tenant.RegionId == regionId.Value);
        }

        var members = await memberQuery.ToListAsync(cancellationToken);

        // Fallback to default central tenant if no members found for this specific tenant/region
        if (members.Count == 0)
        {
            members = await _context.TenantMembers
                .AsNoTracking()
                .Include(tm => tm.Role)
                .Include(tm => tm.User)
                .Include(tm => tm.Tenant)
                    .ThenInclude(t => t.Region)
                .Where(tm => !tm.IsDeleted && !tm.IsVacant && tm.UserId != null && tm.User != null && !tm.User.IsDeleted && tm.TenantId == EDGE.Domain.Constants.SeedConstants.DefaultTenantId)
                .ToListAsync(cancellationToken);
        }

        // 1. Resolve Chief of EOD
        var chiefMember = members.FirstOrDefault(m =>
            (m.Role != null && (string.Equals(m.Role.Key, "chief_of_eod", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(m.Role.Key, "higherups", StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(m.Role.Name) && m.Role.Name.Contains("Chief", StringComparison.OrdinalIgnoreCase) && m.Role.Name.Contains("EOD", StringComparison.OrdinalIgnoreCase)))) ||
            (!string.IsNullOrWhiteSpace(m.Position) && m.Position.Contains("Chief", StringComparison.OrdinalIgnoreCase) && m.Position.Contains("EOD", StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(m.Designation) && m.Designation.Contains("Chief", StringComparison.OrdinalIgnoreCase) && m.Designation.Contains("EOD", StringComparison.OrdinalIgnoreCase)));

        if (chiefMember?.User != null)
        {
            var u = chiefMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.ChiefEodName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.ChiefEodTitle = !string.IsNullOrWhiteSpace(chiefMember.Designation)
                ? chiefMember.Designation
                : (!string.IsNullOrWhiteSpace(chiefMember.Position) ? chiefMember.Position : (!string.IsNullOrWhiteSpace(chiefMember.JobTitle) ? chiefMember.JobTitle : null));
            dto.ChiefEodSignature = u.ESignature;
        }

        // 2. Resolve Regional Director
        var rdMember = members.FirstOrDefault(m =>
            (m.Role != null && (string.Equals(m.Role.Key, "regional_director", StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(m.Role.Name) && m.Role.Name.Contains("Regional Director", StringComparison.OrdinalIgnoreCase)))) ||
            (!string.IsNullOrWhiteSpace(m.Position) && m.Position.Contains("Regional Director", StringComparison.OrdinalIgnoreCase)) ||
            (!string.IsNullOrWhiteSpace(m.Designation) && m.Designation.Contains("Regional Director", StringComparison.OrdinalIgnoreCase)));

        if (rdMember?.User != null)
        {
            var u = rdMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.RegionalDirectorName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.RegionalDirectorTitle = !string.IsNullOrWhiteSpace(rdMember.Designation)
                ? rdMember.Designation
                : (!string.IsNullOrWhiteSpace(rdMember.Position) ? rdMember.Position : (!string.IsNullOrWhiteSpace(rdMember.JobTitle) ? rdMember.JobTitle : null));
            dto.RegionalDirectorSignature = u.ESignature;
        }

        // 3. Resolve Regional Accountant / Collecting Officer (for Order of Payment signatory)
        var accountantMember = members.FirstOrDefault(m =>
            (m.Role != null && (string.Equals(m.Role.Key, "accountant", StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(m.Role.Name) && m.Role.Name.Contains("Accountant", StringComparison.OrdinalIgnoreCase)))) ||
            (!string.IsNullOrWhiteSpace(m.Position) && (m.Position.Contains("Accountant", StringComparison.OrdinalIgnoreCase) || m.Position.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase))) ||
            (!string.IsNullOrWhiteSpace(m.Designation) && (m.Designation.Contains("Accountant", StringComparison.OrdinalIgnoreCase) || m.Designation.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase))));

        if (accountantMember?.User != null)
        {
            var u = accountantMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.AccountantName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.AccountantTitle = !string.IsNullOrWhiteSpace(accountantMember.Designation)
                ? accountantMember.Designation
                : (!string.IsNullOrWhiteSpace(accountantMember.Position) ? accountantMember.Position : (!string.IsNullOrWhiteSpace(accountantMember.JobTitle) ? accountantMember.JobTitle : null));
            dto.AccountantSignature = u.ESignature;
        }

        // 4. Resolve Cashier / Special Collecting Officer
        var cashierMember = members.FirstOrDefault(m =>
            (m.Role != null && (string.Equals(m.Role.Key, "cashier", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(m.Role.Key, "collecting_officer", StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(m.Role.Name) && (m.Role.Name.Contains("Cashier", StringComparison.OrdinalIgnoreCase) || m.Role.Name.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase))))) ||
            (!string.IsNullOrWhiteSpace(m.Position) && (m.Position.Contains("Cashier", StringComparison.OrdinalIgnoreCase) || m.Position.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase))) ||
            (!string.IsNullOrWhiteSpace(m.Designation) && (m.Designation.Contains("Cashier", StringComparison.OrdinalIgnoreCase) || m.Designation.Contains("Collecting Officer", StringComparison.OrdinalIgnoreCase))));

        if (cashierMember?.User != null)
        {
            var u = cashierMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.CollectingOfficerName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.CollectingOfficerTitle = !string.IsNullOrWhiteSpace(cashierMember.Designation)
                ? cashierMember.Designation
                : (!string.IsNullOrWhiteSpace(cashierMember.Position) ? cashierMember.Position : (!string.IsNullOrWhiteSpace(cashierMember.JobTitle) ? cashierMember.JobTitle : null));
            dto.CollectingOfficerSignature = u.ESignature;
        }

        // 5. Resolve Examination Proctor / Authorized Examination Officer
        var proctorMember = members.FirstOrDefault(m =>
            (m.Role != null && (string.Equals(m.Role.Key, "exam_proctor", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(m.Role.Key, "proctor", StringComparison.OrdinalIgnoreCase) ||
                                (!string.IsNullOrWhiteSpace(m.Role.Name) && (m.Role.Name.Contains("Proctor", StringComparison.OrdinalIgnoreCase) || m.Role.Name.Contains("Examination", StringComparison.OrdinalIgnoreCase))))) ||
            (!string.IsNullOrWhiteSpace(m.Position) && (m.Position.Contains("Proctor", StringComparison.OrdinalIgnoreCase) || m.Position.Contains("Examination", StringComparison.OrdinalIgnoreCase))) ||
            (!string.IsNullOrWhiteSpace(m.Designation) && (m.Designation.Contains("Proctor", StringComparison.OrdinalIgnoreCase) || m.Designation.Contains("Examination", StringComparison.OrdinalIgnoreCase))));

        if (proctorMember?.User != null)
        {
            var u = proctorMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.ExamProctorName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.ExamProctorTitle = !string.IsNullOrWhiteSpace(proctorMember.Designation)
                ? proctorMember.Designation
                : (!string.IsNullOrWhiteSpace(proctorMember.Position) ? proctorMember.Position : (!string.IsNullOrWhiteSpace(proctorMember.JobTitle) ? proctorMember.JobTitle : null));
            dto.ExamProctorSignature = u.ESignature;
        }

        // 6. Resolve NTC Commissioner (check active tenant members first, then Central Office fallback)
        static bool IsCommissionerMember(Domain.Entities.TenantMember m)
        {
            static bool MatchesCommissionerText(string? text) =>
                !string.IsNullOrWhiteSpace(text) &&
                text.Contains("Commissioner", StringComparison.OrdinalIgnoreCase) &&
                !text.Contains("Deputy", StringComparison.OrdinalIgnoreCase);

            return (m.Role != null && (string.Equals(m.Role.Key, "commissioner", StringComparison.OrdinalIgnoreCase) ||
                                       MatchesCommissionerText(m.Role.Name))) ||
                   MatchesCommissionerText(m.Position) ||
                   MatchesCommissionerText(m.Designation) ||
                   MatchesCommissionerText(m.JobTitle);
        }

        var commissionerMember = members.FirstOrDefault(IsCommissionerMember);
        if (commissionerMember == null && tenantId != EDGE.Domain.Constants.SeedConstants.DefaultTenantId)
        {
            var centralMembers = await _context.TenantMembers
                .AsNoTracking()
                .Include(tm => tm.Role)
                .Include(tm => tm.User)
                .Where(tm => !tm.IsDeleted && !tm.IsVacant && tm.UserId != null && tm.User != null && !tm.User.IsDeleted && tm.TenantId == EDGE.Domain.Constants.SeedConstants.DefaultTenantId)
                .ToListAsync(cancellationToken);
            commissionerMember = centralMembers.FirstOrDefault(IsCommissionerMember);
        }

        if (commissionerMember?.User != null)
        {
            var u = commissionerMember.User;
            var middleInitial = !string.IsNullOrWhiteSpace(u.MiddleName) ? $" {u.MiddleName[0]}." : "";
            var suffix = !string.IsNullOrWhiteSpace(u.Suffix) ? $" {u.Suffix}" : "";
            dto.CommissionerName = $"{u.FirstName}{middleInitial} {u.LastName}{suffix}".Trim();
            dto.CommissionerTitle = !string.IsNullOrWhiteSpace(commissionerMember.Designation)
                ? commissionerMember.Designation
                : (!string.IsNullOrWhiteSpace(commissionerMember.Position) ? commissionerMember.Position : (!string.IsNullOrWhiteSpace(commissionerMember.JobTitle) ? commissionerMember.JobTitle : null));
            dto.CommissionerSignature = u.ESignature;
        }

        return dto;
    }

    private static void PopulateSummaryOfficers(EDGE.Application.Applications.Dtos.ApplicationSummaryDto item)
    {
        var reversedHistories = item.Histories.OrderByDescending(h => h.Timestamp).ToList();

        var accountingEntry = reversedHistories
            .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                        (h.StaffRole == null || (!h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Engineer", StringComparison.OrdinalIgnoreCase))) &&
                        (h.Action == null || (!h.Action.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Approved & Forwarded", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Re-submitted to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Status updated to ForAccountant", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Order of Payment initialized", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Assessment approved by Evaluator", StringComparison.OrdinalIgnoreCase))) &&
                        (h.Remarks == null || (!h.Remarks.Contains("Forwarded to Accountant", StringComparison.OrdinalIgnoreCase) && !h.Remarks.Contains("Endorsed for Order of Payment review", StringComparison.OrdinalIgnoreCase))) &&
                        ((h.StaffRole != null && h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase)) ||
                         (h.Action != null && (h.Action.Contains("Financial Review", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("SOA Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.ForAccountant), StringComparison.OrdinalIgnoreCase)))) ||
                         (h.Remarks != null && (h.Remarks.Contains("Financial review", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Approved by Accountant", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Returned by Accountant", StringComparison.OrdinalIgnoreCase)))))
            .FirstOrDefault();
        item.AccountingOfficer = accountingEntry?.StaffName.Trim();
        item.AccountingOfficerId = accountingEntry?.PerformedByUserId;

        var cashierEntry = reversedHistories
            .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                        (h.StaffRole == null || (!h.StaffRole.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase))) &&
                        (h.Action == null || (!h.Action.Contains("Forwarded to Cashier", StringComparison.OrdinalIgnoreCase) && !h.Action.Contains("Forward to Cashier", StringComparison.OrdinalIgnoreCase))) &&
                        (h.Remarks == null || !h.Remarks.Contains("Forwarded to Cashier", StringComparison.OrdinalIgnoreCase)) &&
                        ((h.StaffRole != null && h.StaffRole.Contains("Cashier", StringComparison.OrdinalIgnoreCase)) ||
                         (h.Action != null && (h.Action.Contains("Payment Verification", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Official Receipt", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("OR Issued", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.PendingPayment), StringComparison.OrdinalIgnoreCase)))) ||
                         (h.Remarks != null && (h.Remarks.Contains("Payment verification", StringComparison.OrdinalIgnoreCase) || h.Remarks.Contains("Official receipt", StringComparison.OrdinalIgnoreCase)))))
            .FirstOrDefault();
        item.CashierOfficer = cashierEntry?.StaffName.Trim();
        item.CashierOfficerId = cashierEntry?.PerformedByUserId;

        var issuingEntry = reversedHistories
            .Where(h => !string.IsNullOrWhiteSpace(h.StaffName) &&
                        ((h.Action != null && (h.Action.Contains("Document Issuance", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Issuance Started", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Document & License", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("License Issued", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("Document Release", StringComparison.OrdinalIgnoreCase) || h.Action.Contains("issued by", StringComparison.OrdinalIgnoreCase) || (h.Action.Contains("Take Application", StringComparison.OrdinalIgnoreCase) && string.Equals(h.ToStatus, nameof(ApplicationStatus.ForIssuance), StringComparison.OrdinalIgnoreCase)))) ||
                         (h.Remarks != null && h.Remarks.Contains("Document release process", StringComparison.OrdinalIgnoreCase)) ||
                         string.Equals(h.ToStatus, nameof(ApplicationStatus.Completed), StringComparison.OrdinalIgnoreCase)))
            .FirstOrDefault();
        item.IssuingOfficer = issuingEntry?.StaffName.Trim();
        item.IssuingOfficerId = issuingEntry?.PerformedByUserId;

        string? resolvedEval = null;
        Guid? resolvedEvalId = null;
        foreach (var h in reversedHistories)
        {
            var act = h.Action ?? string.Empty;
            var rem = h.Remarks ?? string.Empty;
            var role = h.StaffRole ?? string.Empty;

            bool isNonWorkflowUtility =
                act.Contains("Pinned", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Unpinned", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Archived", StringComparison.OrdinalIgnoreCase) ||
                act.Contains("Unarchived", StringComparison.OrdinalIgnoreCase) ||
                act.Equals("Application Record Edited", StringComparison.OrdinalIgnoreCase);
            if (isNonWorkflowUtility)
            {
                continue;
            }

            bool isRelease = act.Contains("Released", StringComparison.OrdinalIgnoreCase) ||
                             act.Contains("Returned to Queue", StringComparison.OrdinalIgnoreCase) ||
                             rem.Contains("Released by", StringComparison.OrdinalIgnoreCase) ||
                             rem.Contains("Returned to queue", StringComparison.OrdinalIgnoreCase);
            if (isRelease && !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) && !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase))
            {
                break;
            }

            bool isEvalTouch =
                !string.IsNullOrWhiteSpace(h.StaffName) &&
                !role.Contains("Accountant", StringComparison.OrdinalIgnoreCase) &&
                !role.Contains("Cashier", StringComparison.OrdinalIgnoreCase) &&
                !role.Contains("Applicant", StringComparison.OrdinalIgnoreCase) &&
                (role.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) ||
                 role.Contains("Engineer", StringComparison.OrdinalIgnoreCase) ||
                 role.Contains("Return Officer", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("Evaluation", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("Returned with Notice", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("Review Started", StringComparison.OrdinalIgnoreCase) ||
                 act.Contains("SOA Generated", StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(h.ToStatus, nameof(ApplicationStatus.Evaluating), StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(h.ToStatus, nameof(ApplicationStatus.ForAccountant), StringComparison.OrdinalIgnoreCase));

            if (isEvalTouch)
            {
                resolvedEval = h.StaffName.Trim();
                resolvedEvalId = h.PerformedByUserId;
                break;
            }
        }
        item.EvaluatingOfficer = resolvedEval;
        item.EvaluatingOfficerId = resolvedEvalId;

        item.AssignedOfficerName = Enum.TryParse<ApplicationStatus>(item.Status, true, out var currentStatus)
            ? currentStatus switch
            {
                ApplicationStatus.ForAccountant => item.AccountingOfficer,
                ApplicationStatus.ReturnedForOp => item.AccountingOfficer,
                ApplicationStatus.PendingPayment => item.CashierOfficer,
                ApplicationStatus.ForIssuance => item.IssuingOfficer,
                ApplicationStatus.Evaluating => item.EvaluatingOfficer,
                ApplicationStatus.Returned => item.EvaluatingOfficer,
                ApplicationStatus.ReturnedForEvaluation => item.EvaluatingOfficer,
                ApplicationStatus.Completed => item.IssuingOfficer ?? item.EvaluatingOfficer,
                ApplicationStatus.Approved => item.IssuingOfficer ?? item.EvaluatingOfficer,
                _ => null
            }
            : null;

        var parsedPrimaryVariantType = Enum.TryParse<ServiceVariantType>(item.ServiceVariantType?.Replace(" ", string.Empty), true, out var parsedVariant)
            ? (ServiceVariantType?)parsedVariant
            : null;
        var parsedCategoryType = Enum.TryParse<ServiceCategoryType>(item.ServiceCategory?.Replace(" ", string.Empty).Replace("&", "And"), true, out var parsedCategory)
            ? (ServiceCategoryType?)parsedCategory
            : null;

        item.CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
            parsedPrimaryVariantType,
            item.IncludeModification,
            item.IncludeDuplicate,
            item.ServiceVariantName);
        item.ArtaProcessingTier = CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
            parsedCategoryType,
            null,
            item.ServiceName,
            parsedPrimaryVariantType,
            item.IncludeModification,
            item.IncludeDuplicate);

        foreach (var applicantSummary in item.Applicants)
        {
            var appVariantType = Enum.TryParse<ServiceVariantType>(applicantSummary.ApplicationType?.Replace(" ", string.Empty), true, out var parsedAppVariant)
                ? (ServiceVariantType?)parsedAppVariant
                : null;
            applicantSummary.CombinationLabel = CombinationApplicationPolicyHelper.FormatCombinationLabel(
                appVariantType,
                applicantSummary.IncludeModification,
                applicantSummary.IncludeDuplicate,
                applicantSummary.ServiceVariantName);
        }
    }
}

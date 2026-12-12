using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Hubs;
using EDGE.Infrastructure.Options;

namespace EDGE.Infrastructure.Services;

public class ApplicationEmailNotificationService : IApplicationEmailNotificationService
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly INotificationTemplateRepository _templateRepository;
    private readonly IRegionalConfigurationService _regionalConfigService;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly IUserRepository _userRepository;
    private readonly IUserNotificationRepository _userNotificationRepository;
    private readonly IEmailService _emailService;
    private readonly EmailOptions _emailOptions;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IFeedbackRepository? _feedbackRepository;
    private readonly IHubContext<NotificationHub, INotificationClient>? _hubContext;
    private readonly IInAppNotificationDispatcher? _inAppDispatcher;
    private readonly ILogger<ApplicationEmailNotificationService> _logger;

    public ApplicationEmailNotificationService(
        IApplicationFullRepository applicationRepository,
        INotificationTemplateRepository templateRepository,
        IRegionalConfigurationService regionalConfigService,
        ITenantMemberRepository tenantMemberRepository,
        IUserRepository userRepository,
        IUserNotificationRepository userNotificationRepository,
        IEmailService emailService,
        IOptions<EmailOptions> emailOptions,
        ILogger<ApplicationEmailNotificationService> logger,
        IHubContext<NotificationHub, INotificationClient>? hubContext = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IFeedbackRepository? feedbackRepository = null,
        IInAppNotificationDispatcher? inAppDispatcher = null)
    {
        _applicationRepository = applicationRepository;
        _templateRepository = templateRepository;
        _regionalConfigService = regionalConfigService;
        _tenantMemberRepository = tenantMemberRepository;
        _userRepository = userRepository;
        _userNotificationRepository = userNotificationRepository;
        _emailService = emailService;
        _emailOptions = emailOptions.Value;
        _logger = logger;
        _hubContext = hubContext;
        _systemConfigRepository = systemConfigRepository;
        _feedbackRepository = feedbackRepository;
        _inAppDispatcher = inAppDispatcher;
    }

    public async Task SendApplicationSubmittedAsync(Guid applicationId, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);

            // 1. EXTERNAL CLIENT EMAIL (Always Sent)
            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                await DispatchTemplateEmailAsync(
                    "External_ApplicationSubmitted",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: $"Application Received – {context.ServiceName} ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Hello {Enc(context.ApplicantName)},</p><p>Your application <strong>{Enc(context.ReferenceNumber)}</strong> for <strong>{Enc(context.ServiceName)}</strong> has been received and queued for evaluation. No payment is required at this stage.</p>",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationStatusUpdate,
                $"Application Submitted ({context.ReferenceNumber})",
                $"Your application for {context.ServiceName} has been submitted and queued for evaluation. No payment is required yet.",
                $"/my-applications?applicationId={app.Id}",
                $"APP_SUBMITTED:{app.Id}",
                soundEvent: NotificationSoundEvents.None,
                cancellationToken: cancellationToken);

            // 2. INTERNAL OFFICER IN-APP (ALWAYS ROLE-SCOPED) & EMAIL (Gated by Regional Admin Prerogative)
            var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
            bool routeDirectToLegal = context.IsRequestOrComplaint &&
                string.Equals(regionalConfig.RequestAndComplaintRouting, "DirectToLegal", StringComparison.OrdinalIgnoreCase);

            var assignedEvaluatorUserId = ResolveAssignedEvaluatorUserId(app);
            bool isResubmission = app.Status == ApplicationStatus.Evaluating &&
                app.Histories != null &&
                app.Histories.Any(h => h.FromStatus == ApplicationStatus.Returned ||
                    (h.Action != null && h.Action.Contains("Resubmitted", StringComparison.OrdinalIgnoreCase)));

            if (_inAppDispatcher != null)
            {
                if (isResubmission && assignedEvaluatorUserId.HasValue)
                {
                    await _inAppDispatcher.DispatchToUsersAsync(
                        userIds: new[] { assignedEvaluatorUserId.Value },
                        tenantId: app.TenantId,
                        type: NotificationType.ApplicationReturned,
                        title: $"Returned Application Resubmitted ({context.ReferenceNumber})",
                        body: $"{context.ApplicantName} resubmitted {context.ServiceName} for your re-evaluation.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_RESUBMITTED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                        targetRole: routeDirectToLegal ? "legal" : "evaluator",
                        soundEvent: NotificationSoundEvents.ReturnedApplication,
                        excludeUserId: app.UserId,
                        cancellationToken: cancellationToken);
                }
                else
                {
                    var targetRoleKey = routeDirectToLegal ? "legal" : "evaluator";
                    await _inAppDispatcher.DispatchToTenantRolesAsync(
                        tenantId: app.TenantId,
                        roleKeywords: new[] { targetRoleKey },
                        type: NotificationType.ApplicationIncoming,
                        title: routeDirectToLegal
                            ? $"New Legal Request/Complaint ({context.ReferenceNumber})"
                            : $"New Application Received ({context.ReferenceNumber})",
                        body: $"{context.ApplicantName} applied for {context.ServiceName}.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_INCOMING:{app.Id}",
                        soundEvent: NotificationSoundEvents.IncomingApplication,
                        fieldOfficeId: null,
                        excludeUserId: app.UserId,
                        cancellationToken: cancellationToken);
                }
            }

            if (regionalConfig.EnableInternalEmailNotifications)
            {
                var targetOfficers = await ResolveTenantOfficersByRoleAsync(
                    app.TenantId,
                    routeDirectToLegal ? "legal" : "evaluator",
                    cancellationToken);

                foreach (var officer in targetOfficers)
                {
                    var internalPlaceholders = BuildBasePlaceholders(app, context);
                    internalPlaceholders["Evaluator Name"] = officer.Name;
                    internalPlaceholders["EvaluatorName"] = officer.Name;
                    internalPlaceholders["Application Link"] = $"{context.InternalPortalBaseUrl.TrimEnd('/')}/queue?applicationId={app.Id}";
                    internalPlaceholders["ApplicationLink"] = $"{context.InternalPortalBaseUrl.TrimEnd('/')}/queue?applicationId={app.Id}";

                    await DispatchTemplateEmailAsync(
                        "Internal_ApplicationSubmitted",
                        officer.Email,
                        officer.Name,
                        internalPlaceholders,
                        fallbackSubject: routeDirectToLegal
                            ? $"New Request/Complaint Assigned to Legal – {context.ReferenceNumber}"
                            : $"New Application for Evaluation – {context.ReferenceNumber}",
                        fallbackHtml: $"<p>Hello {Enc(officer.Name)},</p><p>A new application <strong>{Enc(context.ReferenceNumber)}</strong> ({Enc(context.ServiceName)}) from <strong>{Enc(context.ApplicantName)}</strong> has been assigned to your {(routeDirectToLegal ? "Legal Review" : "Evaluation")} queue.</p>",
                        cancellationToken);
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending ApplicationSubmitted email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendApplicationReturnedForComplianceAsync(Guid applicationId, string? remarks, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);
            var effectiveRemarks = !string.IsNullOrWhiteSpace(remarks)
                ? remarks.Trim()
                : (!string.IsNullOrWhiteSpace(app.Remarks) ? app.Remarks.Trim() : "Please review your application details and supporting documents for required corrections.");

            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                placeholders["Reasons / Remarks"] = effectiveRemarks;
                placeholders["Reasons"] = effectiveRemarks;
                placeholders["Remarks"] = effectiveRemarks;

                await DispatchTemplateEmailAsync(
                    "External_ApplicationReturnedForCompliance",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: $"Action Required: Compliance Requested – {context.ServiceName} ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Hello {Enc(context.ApplicantName)},</p><p>Your application <strong>{Enc(context.ReferenceNumber)}</strong> requires compliance updates:</p><pre>{Enc(effectiveRemarks)}</pre><p>Next Step: Open your application in the NTC EDGE Client Portal and click <strong>Edit Application</strong> to update your details or replace attachments.</p>",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationReturned,
                $"Action Required: Application Returned ({context.ReferenceNumber})",
                $"Your application for {context.ServiceName} was returned for compliance: {effectiveRemarks}",
                $"/my-applications?applicationId={app.Id}",
                $"APP_RETURNED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                soundEvent: NotificationSoundEvents.ReturnedApplication,
                cancellationToken: cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending ApplicationReturnedForCompliance email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendApplicationUnderAccountingReviewAsync(Guid applicationId, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);
            var isAssessmentOnly = app.Intent == ApplicationIntent.AssessmentOnly;

            // 1. EXTERNAL CLIENT EMAIL (Always Sent)
            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                placeholders["Next Step Notice"] = isAssessmentOnly
                    ? "Your Pre-Assessment Statement of Account (SOA) has been approved and is ready to view in your portal. You may now convert this Pre-Assessment into an Official Application to proceed with payment."
                    : "Your application has passed technical evaluation and is now with the Regional Accountant for Statement of Account (SOA) and Order of Payment (OP) generation. No payment is required yet—you will receive another email as soon as your Order of Payment is ready.";

                await DispatchTemplateEmailAsync(
                    "External_ApplicationUnderAccountingReview",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: isAssessmentOnly
                        ? $"Pre-Assessment Completed – Statement of Account Ready ({context.ReferenceNumber})"
                        : $"Technical Evaluation Approved – Fee Assessment in Progress ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Hello {Enc(context.ApplicantName)},</p><p>{Enc(placeholders["Next Step Notice"])}</p>",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationStatusUpdate,
                isAssessmentOnly
                    ? $"Pre-Assessment Completed ({context.ReferenceNumber})"
                    : $"Technical Evaluation Approved ({context.ReferenceNumber})",
                isAssessmentOnly
                    ? $"Your Pre-Assessment Statement of Account for {context.ServiceName} is now available."
                    : $"Your application for {context.ServiceName} passed technical evaluation and is with Accounting for Order of Payment generation. Do not pay yet.",
                $"/my-applications?applicationId={app.Id}",
                $"APP_ACCOUNTING:{app.Id}",
                soundEvent: NotificationSoundEvents.General,
                cancellationToken: cancellationToken);

            // 2. INTERNAL ACCOUNTANT IN-APP (ALWAYS ROLE-SCOPED) & EMAIL
            if (!isAssessmentOnly)
            {
                if (_inAppDispatcher != null)
                {
                    await _inAppDispatcher.DispatchToTenantRolesAsync(
                        tenantId: app.TenantId,
                        roleKeywords: new[] { "accountant" },
                        type: NotificationType.ApplicationEndorsed,
                        title: $"Application Endorsed for SOA / OP ({context.ReferenceNumber})",
                        body: $"{context.ServiceName} for {context.ApplicantName} passed evaluation and awaits Accounting review.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_FOR_ACCOUNTANT:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                        soundEvent: NotificationSoundEvents.EndorsedApplication,
                        fieldOfficeId: null,
                        cancellationToken: cancellationToken);
                }

                var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
                if (regionalConfig.EnableInternalEmailNotifications)
                {
                    var accountants = await ResolveTenantOfficersByRoleAsync(app.TenantId, "accountant", cancellationToken);
                    foreach (var accountant in accountants)
                    {
                        var internalPlaceholders = BuildBasePlaceholders(app, context);
                        internalPlaceholders["Accountant Name"] = accountant.Name;
                        internalPlaceholders["AccountantName"] = accountant.Name;
                        internalPlaceholders["Approving Personnel Name"] = context.LastStaffName;
                        internalPlaceholders["Approval Date"] = DateTime.UtcNow.ToString("MMMM dd, yyyy", CultureInfo.InvariantCulture);
                        internalPlaceholders["Application Link"] = $"{context.InternalPortalBaseUrl.TrimEnd('/')}/queue?applicationId={app.Id}";

                        await DispatchTemplateEmailAsync(
                            "Internal_ApplicationApproved",
                            accountant.Email,
                            accountant.Name,
                            internalPlaceholders,
                            fallbackSubject: $"Action Required: Generate SOA & OP – {context.ReferenceNumber}",
                            fallbackHtml: $"<p>Hello {Enc(accountant.Name)},</p><p>Application <strong>{Enc(context.ReferenceNumber)}</strong> ({Enc(context.ServiceName)}) for <strong>{Enc(context.ApplicantName)}</strong> has been approved by the Evaluator and is ready for SOA/OP approval.</p>",
                            cancellationToken);
                    }
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending ApplicationUnderAccountingReview email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendApplicationReadyForPaymentAsync(Guid applicationId, Guid? orderOfPaymentId = null, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);

            // 1. EXTERNAL CLIENT EMAIL (Always Sent — notifies client that payment is now required)
            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                await DispatchTemplateEmailAsync(
                    "External_ApplicationApprovedReadyForPayment",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: $"Approved & Ready for Payment – {context.ServiceName} ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Congratulations {Enc(context.ApplicantName)}!</p><p>Your Order of Payment for <strong>{Enc(context.ServiceName)}</strong> ({Enc(context.ReferenceNumber)}) has been issued. Total Amount Due: <strong>₱{Enc(context.TotalAmountFormatted)}</strong>. Please log in to the NTC EDGE Portal to submit your payment details.</p>",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationStatusUpdate,
                $"Order of Payment Ready – Payment Required ({context.ReferenceNumber})",
                $"Your application for {context.ServiceName} is approved for payment (Total Due: ₱{context.TotalAmountFormatted}). Please proceed to payment.",
                $"/my-applications?applicationId={app.Id}",
                $"APP_READY_FOR_PAYMENT:{app.Id}",
                soundEvent: NotificationSoundEvents.General,
                cancellationToken: cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending ApplicationReadyForPayment email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendPaymentSubmittedToCashierAsync(Guid applicationId, string? paymentMethod, string? paymentReference, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);

            // Always notify Cashiers in-app + sound regardless of SMTP toggle
            if (_inAppDispatcher != null)
            {
                var methodLabel = !string.IsNullOrWhiteSpace(paymentMethod) ? paymentMethod : "Portal Payment";
                await _inAppDispatcher.DispatchToTenantRolesAsync(
                    tenantId: app.TenantId,
                    roleKeywords: new[] { "cashier" },
                    type: NotificationType.ApplicationEndorsed,
                    title: $"Payment Submitted for Verification ({context.ReferenceNumber})",
                    body: $"{context.ApplicantName} submitted payment ({methodLabel}) for {context.ServiceName}.",
                    actionUrl: $"/queue?applicationId={app.Id}",
                    referenceId: $"APP_PAYMENT_SUBMITTED:{app.Id}:{DateTime.UtcNow:yyyyMMddHHmm}",
                    soundEvent: NotificationSoundEvents.EndorsedApplication,
                    fieldOfficeId: null,
                    excludeUserId: app.UserId,
                    cancellationToken: cancellationToken);
            }

            var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
            if (!regionalConfig.EnableInternalEmailNotifications)
            {
                return;
            }

            var cashiers = await ResolveTenantOfficersByRoleAsync(app.TenantId, "cashier", cancellationToken);

            foreach (var cashier in cashiers)
            {
                var internalPlaceholders = BuildBasePlaceholders(app, context);
                internalPlaceholders["Cashier Name"] = cashier.Name;
                internalPlaceholders["CashierName"] = cashier.Name;
                internalPlaceholders["Payment Method"] = !string.IsNullOrWhiteSpace(paymentMethod) ? paymentMethod : "Portal Payment";
                internalPlaceholders["Payment Submission Date"] = DateTime.UtcNow.ToString("MMMM dd, yyyy", CultureInfo.InvariantCulture);
                internalPlaceholders["Application Link"] = $"{context.InternalPortalBaseUrl.TrimEnd('/')}/queue?applicationId={app.Id}";

                await DispatchTemplateEmailAsync(
                    "Internal_ApplicationProceededToPayment",
                    cashier.Email,
                    cashier.Name,
                    internalPlaceholders,
                    fallbackSubject: $"Payment Verification Queue – {context.ReferenceNumber}",
                    fallbackHtml: $"<p>Hello {Enc(cashier.Name)},</p><p>Applicant <strong>{Enc(context.ApplicantName)}</strong> submitted payment via <strong>{Enc(internalPlaceholders["Payment Method"])}</strong> (Ref: {Enc(paymentReference ?? "N/A")}) for application <strong>{Enc(context.ReferenceNumber)}</strong>. Please verify payment and issue the Official Receipt (OR).</p>",
                    cancellationToken);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending PaymentSubmittedToCashier email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendPaymentConfirmedForIssuanceAsync(Guid applicationId, string? officialReceiptNumber, decimal amountPaid, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);
            var orNumber = !string.IsNullOrWhiteSpace(officialReceiptNumber) ? officialReceiptNumber.Trim() : "Issued";
            var amountFormatted = amountPaid > 0
                ? amountPaid.ToString("N2", CultureInfo.InvariantCulture)
                : context.TotalAmountFormatted;

            var isFeedbackPending = await IsPreReleaseFeedbackPendingAsync(app, cancellationToken);
            var csmPostPaymentHtml = isFeedbackPending
                ? "<p>Complete the short ARTA Client Satisfaction survey in your portal so your document unlocks immediately upon release.</p>"
                : string.Empty;
            var csmPostPaymentInApp = isFeedbackPending
                ? " Complete the short ARTA Client Satisfaction survey in your portal so your document unlocks once released."
                : string.Empty;

            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                placeholders["OR Number"] = orNumber;
                placeholders["Official Receipt Number"] = orNumber;
                placeholders["Amount Paid"] = amountFormatted;
                placeholders["Total"] = amountFormatted;

                await DispatchTemplateEmailAsync(
                    "External_PaymentConfirmedForIssuance",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: $"Payment Confirmed (OR #{orNumber}) – Processing Official Document ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Hello {Enc(context.ApplicantName)},</p><p>Your payment of <strong>₱{Enc(amountFormatted)}</strong> for application <strong>{Enc(context.ReferenceNumber)}</strong> ({Enc(context.ServiceName)}) has been verified under Official Receipt <strong>#{Enc(orNumber)}</strong>. No further payment is required. Your official document is now being finalized for release.</p>{csmPostPaymentHtml}",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationStatusUpdate,
                $"Payment Verified – OR #{orNumber} ({context.ReferenceNumber})",
                $"Your payment of ₱{amountFormatted} has been verified. Your application is now in the Document & License Issuance stage.{csmPostPaymentInApp}",
                $"/my-applications?applicationId={app.Id}",
                $"APP_PAYMENT_CONFIRMED:{app.Id}:{orNumber}",
                soundEvent: NotificationSoundEvents.General,
                cancellationToken: cancellationToken);

            // Notify Issuance Officers / Assigned Evaluator that payment is verified and ready for issuance
            if (_inAppDispatcher != null)
            {
                var assignedEvaluatorId = ResolveAssignedEvaluatorUserId(app);
                if (assignedEvaluatorId.HasValue)
                {
                    await _inAppDispatcher.DispatchToUsersAsync(
                        userIds: new[] { assignedEvaluatorId.Value },
                        tenantId: app.TenantId,
                        type: NotificationType.ApplicationEndorsed,
                        title: $"Ready for Issuance – OR #{orNumber} ({context.ReferenceNumber})",
                        body: $"Payment verified for {context.ApplicantName} ({context.ServiceName}). Ready for document release.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_FOR_ISSUANCE:{app.Id}:{orNumber}",
                        targetRole: "evaluator",
                        soundEvent: NotificationSoundEvents.EndorsedApplication,
                        excludeUserId: app.UserId,
                        cancellationToken: cancellationToken);
                }
                else
                {
                    await _inAppDispatcher.DispatchToTenantRolesAsync(
                        tenantId: app.TenantId,
                        roleKeywords: new[] { "evaluator", "chief_eod", "regional_director" },
                        type: NotificationType.ApplicationEndorsed,
                        title: $"Ready for Issuance – OR #{orNumber} ({context.ReferenceNumber})",
                        body: $"Payment verified for {context.ApplicantName} ({context.ServiceName}). Ready for document release.",
                        actionUrl: $"/queue?applicationId={app.Id}",
                        referenceId: $"APP_FOR_ISSUANCE:{app.Id}:{orNumber}",
                        soundEvent: NotificationSoundEvents.EndorsedApplication,
                        fieldOfficeId: null,
                        excludeUserId: app.UserId,
                        cancellationToken: cancellationToken);
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending PaymentConfirmedForIssuance email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    public async Task SendApplicationCompletedAsync(Guid applicationId, string? issuedDocumentSummary = null, CancellationToken cancellationToken = default)
    {
        try
        {
            var app = await _applicationRepository.GetByIdWithDetailsAsync(applicationId, cancellationToken);
            if (app == null) return;

            var context = await ResolveApplicationContextAsync(app, cancellationToken);
            var latestDoc = app.IssuedDocumentDetails?.OrderByDescending(d => d.CreatedAt).FirstOrDefault();
            var docLabel = !string.IsNullOrWhiteSpace(issuedDocumentSummary)
                ? issuedDocumentSummary.Trim()
                : (latestDoc != null
                    ? $"{latestDoc.DocumentType} #{latestDoc.LicenseNumber ?? latestDoc.FormNumber}"
                    : $"{context.ServiceName} Official Document");

            var isFeedbackPending = await IsPreReleaseFeedbackPendingAsync(app, cancellationToken);
            var csmUnlockHtml = isFeedbackPending
                ? "<p>Complete the short ARTA Client Satisfaction survey in your portal to unlock and download your official document.</p>"
                : string.Empty;
            var csmUnlockInApp = isFeedbackPending
                ? " Complete the short ARTA Client Satisfaction survey in your portal to unlock and download your document."
                : " It is now ready for download.";

            if (!string.IsNullOrWhiteSpace(context.ClientEmail))
            {
                var placeholders = BuildBasePlaceholders(app, context);
                placeholders["License / Permit / Certificate"] = docLabel;
                placeholders["Issued Document"] = docLabel;

                await DispatchTemplateEmailAsync(
                    "External_ApplicationComplete",
                    context.ClientEmail,
                    context.ApplicantName,
                    placeholders,
                    fallbackSubject: $"Application Completed – Official Documents Ready ({context.ReferenceNumber})",
                    fallbackHtml: $"<p>Congratulations {Enc(context.ApplicantName)}!</p><p>Your application <strong>{Enc(context.ReferenceNumber)}</strong> for <strong>{Enc(context.ServiceName)}</strong> is complete. Your official document (<strong>{Enc(docLabel)}</strong>) and Official Receipt are now ready in the NTC EDGE Portal.</p>{csmUnlockHtml}",
                    cancellationToken);
            }

            await CreateInAppNotificationAsync(
                app.UserId,
                app.TenantId,
                NotificationType.ApplicationStatusUpdate,
                $"Application Completed – Documents Ready ({context.ReferenceNumber})",
                $"Your official {docLabel} for {context.ServiceName} has been issued.{csmUnlockInApp}",
                $"/my-applications?applicationId={app.Id}",
                $"APP_COMPLETED:{app.Id}",
                soundEvent: NotificationSoundEvents.General,
                cancellationToken: cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Non-fatal error sending ApplicationCompleted email notification for ApplicationId '{ApplicationId}'.", applicationId);
        }
    }

    private async Task<bool> IsPreReleaseFeedbackPendingAsync(
        EDGE.Domain.Entities.Application app,
        CancellationToken cancellationToken)
    {
        if (app.TenantId == Guid.Empty)
        {
            return false;
        }

        var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
        if (!regionalConfig.RequireFeedbackBeforeRelease)
        {
            return false;
        }

        if (_feedbackRepository == null)
        {
            return true;
        }

        var existingFeedback =
            await _feedbackRepository.GetByApplicationIdAsync(app.Id, "PreRelease", cancellationToken)
            ?? await _feedbackRepository.GetByApplicationIdAsync(app.Id, null, cancellationToken);

        return existingFeedback == null;
    }

    private async Task DispatchTemplateEmailAsync(
        string eventKey,
        string toEmail,
        string toName,
        Dictionary<string, string> placeholders,
        string fallbackSubject,
        string fallbackHtml,
        CancellationToken cancellationToken)
    {
        var template = await _templateRepository.GetByEventKeyAsync(eventKey, cancellationToken);
        if (template != null && !template.IsActive)
        {
            _logger.LogInformation("Notification template '{EventKey}' is marked inactive in NotificationTemplates. Skipping email to '{ToEmail}'.", eventKey, toEmail);
            return;
        }

        var rawSubject = !string.IsNullOrWhiteSpace(template?.Subject) ? template!.Subject : fallbackSubject;
        var rawBody = !string.IsNullOrWhiteSpace(template?.BodyHtml) ? template!.BodyHtml : fallbackHtml;

        var renderedSubject = RenderPlaceholders(rawSubject, placeholders, htmlEncodeValues: false);
        var renderedBody = RenderPlaceholders(rawBody, placeholders, htmlEncodeValues: true);

        await _emailService.SendEmailAsync(toEmail, toName, renderedSubject, renderedBody, cancellationToken);
    }

    private static string Enc(string? value) =>
        System.Net.WebUtility.HtmlEncode(value ?? string.Empty);

    private static readonly HashSet<string> RawHtmlPlaceholderKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "Fee Breakdown Rows",
        "FeeBreakdownRows",
        "Fee Breakdown",
        "FeeBreakdown"
    };

    public static string RenderPlaceholders(
        string templateText,
        Dictionary<string, string> placeholders,
        bool htmlEncodeValues = false)
    {
        if (string.IsNullOrEmpty(templateText))
        {
            return templateText;
        }

        var result = templateText.Replace("/ntc-seal.png", $"cid:{SmtpEmailService.NtcLogoContentId}", StringComparison.OrdinalIgnoreCase);
        if (placeholders.Count == 0)
        {
            return result;
        }

        // If a template uses a table row with a placeholder whose actual value is empty (e.g. {Fee 2}, {OP Number}, {SOA Number}, {Due Date}),
        // remove that table row so we never display fields that are not present in the actual SOA/OP data.
        var optionalRowKeys = new[] { "Fee 1", "Fee 2", "SOA Number", "SoaNumber", "OP Number", "OpNumber", "Due Date", "DueDate", "Exam Date" };
        foreach (var optKey in optionalRowKeys)
        {
            if (placeholders.TryGetValue(optKey, out var optVal) && string.IsNullOrWhiteSpace(optVal))
            {
                var escapedOpt = Regex.Escape(optKey);
                result = Regex.Replace(
                    result,
                    @"<tr[^>]*>(?:(?!</tr)[\s\S])*?\{\{?\s*" + escapedOpt + @"\s*\}?\}(?:(?!</tr)[\s\S])*?</tr>",
                    string.Empty,
                    RegexOptions.IgnoreCase);
            }
        }

        foreach (var kvp in placeholders)
        {
            var key = Regex.Escape(kvp.Key);
            var rawVal = kvp.Value ?? string.Empty;
            var safeVal = htmlEncodeValues && !RawHtmlPlaceholderKeys.Contains(kvp.Key)
                ? System.Net.WebUtility.HtmlEncode(rawVal)
                : rawVal;

            // Replace both {{Key}} and {Key} case-insensitively using a MatchEvaluator so '$' in values is never misinterpreted as a regex substitution token.
            result = Regex.Replace(result, @"\{\{\s*" + key + @"\s*\}\}", _ => safeVal, RegexOptions.IgnoreCase);
            result = Regex.Replace(result, @"\{\s*" + key + @"\s*\}", _ => safeVal, RegexOptions.IgnoreCase);
        }

        return result;
    }

    private Dictionary<string, string> BuildBasePlaceholders(Domain.Entities.Application app, ResolvedApplicationContext ctx)
    {
        var clientLink = $"{ctx.ClientPortalBaseUrl.TrimEnd('/')}/my-applications?applicationId={app.Id}";
        var submissionDate = app.CreatedAt.ToString("MMMM dd, yyyy", CultureInfo.InvariantCulture);

        return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Applicant Name"] = ctx.ApplicantName,
            ["ApplicantName"] = ctx.ApplicantName,
            ["User Name"] = ctx.ApplicantName,
            ["UserName"] = ctx.ApplicantName,
            ["Reference Number"] = ctx.ReferenceNumber,
            ["ReferenceNumber"] = ctx.ReferenceNumber,
            ["ApplicationNumber"] = app.ApplicationNumber ?? ctx.ReferenceNumber,
            ["Service Name"] = ctx.ServiceName,
            ["ServiceName"] = ctx.ServiceName,
            ["Service Variant"] = ctx.ServiceVariantName,
            ["ServiceVariant"] = ctx.ServiceVariantName,
            ["Submission Date"] = submissionDate,
            ["SubmissionDate"] = submissionDate,
            ["Exam Date"] = ctx.ExamDateFormatted,
            ["SOA Number"] = ctx.SoaNumber,
            ["SoaNumber"] = ctx.SoaNumber,
            ["OP Number"] = ctx.OpNumber,
            ["OpNumber"] = ctx.OpNumber,
            ["Due Date"] = ctx.DueDateFormatted,
            ["DueDate"] = ctx.DueDateFormatted,
            ["Fee Breakdown Rows"] = ctx.FeeBreakdownRowsHtml,
            ["FeeBreakdownRows"] = ctx.FeeBreakdownRowsHtml,
            ["Fee Breakdown"] = ctx.FeeBreakdownRowsHtml,
            ["FeeBreakdown"] = ctx.FeeBreakdownRowsHtml,
            ["Fee 1"] = ctx.Fee1Name,
            ["Fee 1 Amount"] = ctx.Fee1AmountFormatted,
            ["Fee 2"] = ctx.Fee2Name,
            ["Fee 2 Amount"] = ctx.Fee2AmountFormatted,
            ["Amount"] = ctx.Fee1AmountFormatted,
            ["Total"] = ctx.TotalAmountFormatted,
            ["OR Number"] = ctx.OrNumber,
            ["Official Receipt Number"] = ctx.OrNumber,
            ["License / Permit / Certificate"] = ctx.IssuedDocSummary,
            ["Issued Document"] = ctx.IssuedDocSummary,
            ["Reasons / Remarks"] = app.Remarks ?? "Please check the portal for details.",
            ["Application Link"] = clientLink,
            ["ApplicationLink"] = clientLink,
            ["System Name"] = ctx.SystemName,
            ["SystemName"] = ctx.SystemName,
            ["Tenant Name"] = ctx.TenantName,
            ["TenantName"] = ctx.TenantName,
            ["Tenant Email"] = ctx.TenantEmail,
            ["TenantEmail"] = ctx.TenantEmail,
            ["Support Email"] = ctx.TenantEmail,
            ["SupportEmail"] = ctx.TenantEmail,
            ["NTC Logo"] = $"cid:{SmtpEmailService.NtcLogoContentId}",
            ["NtcLogo"] = $"cid:{SmtpEmailService.NtcLogoContentId}"
        };
    }

    private async Task<ResolvedApplicationContext> ResolveApplicationContextAsync(
        Domain.Entities.Application app,
        CancellationToken cancellationToken)
    {
        var primaryApplicant = app.ApplicationApplicants?
            .OrderBy(aa => aa.SequenceOrder)
            .Select(aa => aa.Applicant)
            .FirstOrDefault(a => a != null);

        var detail = primaryApplicant?.ApplicantDetail;
        var company = primaryApplicant?.CompanyDetail ?? detail?.CompanyDetail;
        var service = primaryApplicant?.Service;
        var variant = primaryApplicant?.ServiceVariant;

        string? clientEmail = detail?.EmailAddress;
        if (string.IsNullOrWhiteSpace(clientEmail))
        {
            clientEmail = company?.Email;
        }
        if (string.IsNullOrWhiteSpace(clientEmail) && app.User != null)
        {
            clientEmail = app.User.Email;
        }
        if (string.IsNullOrWhiteSpace(clientEmail) && app.UserId.HasValue && app.UserId.Value != Guid.Empty)
        {
            var ownerUser = await _userRepository.GetByIdAsync(app.UserId.Value, cancellationToken);
            clientEmail = ownerUser?.Email;
        }

        var fullName = detail != null
            ? $"{detail.FirstName} {detail.LastName}".Trim()
            : string.Empty;
        if (string.IsNullOrWhiteSpace(fullName))
        {
            fullName = company?.Name ?? (app.User != null ? $"{app.User.FirstName} {app.User.LastName}".Trim() : "Valued Applicant");
        }
        if (string.IsNullOrWhiteSpace(fullName))
        {
            fullName = "Valued Applicant";
        }

        var serviceName = service?.Name ?? "NTC Telecommunications Service";
        var serviceCode = service?.Code ?? string.Empty;
        var variantName = variant != null ? variant.Type.ToString() : "Standard Filing";
        var refNumber = !string.IsNullOrWhiteSpace(app.ApplicationNumber)
            ? app.ApplicationNumber
            : (!string.IsNullOrWhiteSpace(app.ReferenceNumber) ? app.ReferenceNumber : $"REF-{app.Id.ToString("N")[..8].ToUpperInvariant()}");

        bool isComplaint = service?.ServiceCategory?.Type == ServiceCategoryType.RequestsAndComplaints ||
                           serviceCode.Contains("1_24", StringComparison.OrdinalIgnoreCase) ||
                           serviceCode.Contains("1-24", StringComparison.OrdinalIgnoreCase) ||
                           serviceCode.Contains("1_25", StringComparison.OrdinalIgnoreCase) ||
                           serviceCode.Contains("1-25", StringComparison.OrdinalIgnoreCase) ||
                           serviceName.Contains("Complaint", StringComparison.OrdinalIgnoreCase) ||
                           serviceName.Contains("Blocking", StringComparison.OrdinalIgnoreCase) ||
                           serviceName.Contains("Unblocking", StringComparison.OrdinalIgnoreCase) ||
                           serviceName.Contains("Spam", StringComparison.OrdinalIgnoreCase) ||
                           serviceName.Contains("Scam", StringComparison.OrdinalIgnoreCase);

        var activeSoas = app.StatementsOfAccount?
            .Where(s => !s.IsDeleted && s.Status != SoaStatus.Returned)
            .OrderBy(s => s.CreatedAt)
            .ToList() ?? new List<StatementOfAccount>();

        var latestSoa = activeSoas.LastOrDefault()
            ?? app.StatementsOfAccount?
                .Where(s => !s.IsDeleted)
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault();

        var activeOps = app.OrdersOfPayment?
            .Where(o => !o.IsDeleted && o.Status != OpStatus.Returned)
            .OrderBy(o => o.CreatedAt)
            .ToList() ?? new List<OrderOfPayment>();

        var latestOp = activeOps.LastOrDefault();

        // Collect only actual line items from the saved SOA(s) with positive amount
        var rawLineItems = (activeSoas.Count > 1
                ? activeSoas.SelectMany(s => s.LineItems ?? Enumerable.Empty<SoaLineItem>())
                : (latestSoa?.LineItems ?? Enumerable.Empty<SoaLineItem>()))
            .Where(li => (!string.IsNullOrWhiteSpace(li.Particular) || !string.IsNullOrWhiteSpace(li.Description)) && li.Amount > 0m)
            .ToList();

        var totalAmount = activeOps.Count > 1
            ? activeOps.Sum(o => o.AmountDue)
            : (latestOp?.AmountDue ?? (activeSoas.Count > 1
                ? activeSoas.Sum(s => s.TotalAmount)
                : (latestSoa?.TotalAmount ?? rawLineItems.Sum(li => li.Amount))));

        static string ResolveLineItemTitle(SoaLineItem li)
        {
            if (!string.IsNullOrWhiteSpace(li.Particular)) return li.Particular.Trim();
            if (!string.IsNullOrWhiteSpace(li.Description)) return li.Description.Trim();
            return string.Empty;
        }

        var fee1Name = rawLineItems.Count > 0 ? ResolveLineItemTitle(rawLineItems[0]) : string.Empty;
        var fee1Amount = rawLineItems.Count > 0 ? rawLineItems[0].Amount : 0m;
        var fee2Name = rawLineItems.Count > 1 ? ResolveLineItemTitle(rawLineItems[1]) : string.Empty;
        var fee2Amount = rawLineItems.Count > 1 ? rawLineItems[1].Amount : 0m;

        var soaNumber = activeSoas.Count > 1
            ? string.Join(", ", activeSoas.Select(s => s.SoaNumber).Where(n => !string.IsNullOrWhiteSpace(n)))
            : (latestSoa?.SoaNumber?.Trim() ?? string.Empty);

        var opNumber = activeOps.Count > 1
            ? string.Join(", ", activeOps.Select(o => o.OpNumber).Where(n => !string.IsNullOrWhiteSpace(n)))
            : (latestOp?.OpNumber?.Trim() ?? string.Empty);

        var dueDateFormatted = latestSoa != null && latestSoa.DueDate != default
            ? latestSoa.DueDate.ToString("MMM dd, yyyy", CultureInfo.InvariantCulture)
            : string.Empty;

        var feeRowsBuilder = new System.Text.StringBuilder();
        for (var i = 0; i < rawLineItems.Count; i++)
        {
            var item = rawLineItems[i];
            var itemTitle = System.Net.WebUtility.HtmlEncode(ResolveLineItemTitle(item));
            var amount = item.Amount;
            var rowBg = i % 2 == 1 ? "#f8fafc" : "#ffffff";

            var metaParts = new List<string>();
            if (!string.IsNullOrWhiteSpace(item.ItemCode))
            {
                metaParts.Add($"Code: {System.Net.WebUtility.HtmlEncode(item.ItemCode.Trim())}");
            }
            if (item.NoOfUnits > 0)
            {
                metaParts.Add($"Units: {item.NoOfUnits}");
            }
            if (item.ValidityYears > 0)
            {
                metaParts.Add($"Validity: {item.ValidityYears} yr(s)");
            }
            if (item.FeeRate > 0m)
            {
                metaParts.Add($"Rate: &#8369;{item.FeeRate.ToString("N2", CultureInfo.InvariantCulture)}");
            }

            var metaHtml = metaParts.Count > 0
                ? $@"<div style=""font-size: 11px; color: #64748b; margin-top: 2px;"">{string.Join(" &bull; ", metaParts)}</div>"
                : string.Empty;

            feeRowsBuilder.Append($@"
          <tr style=""background-color: {rowBg};"">
            <td class=""ntc-table-cell"" style=""padding: 10px 14px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;"">
              <div style=""font-weight: 700; color: #0f172a;"">{itemTitle}</div>{metaHtml}
            </td>
            <td class=""ntc-table-cell"" style=""padding: 10px 14px; font-size: 13px; font-weight: 700; color: #0f172a; text-align: right; white-space: nowrap; border-bottom: 1px solid #f1f5f9;"">&#8369;{amount.ToString("N2", CultureInfo.InvariantCulture)}</td>
          </tr>");
        }

        var examDateStr = app.Schedule != null
            ? app.Schedule.StartDate.ToString("MMMM dd, yyyy", CultureInfo.InvariantCulture)
            : string.Empty;

        var latestHistory = app.Histories?.OrderByDescending(h => h.Timestamp).FirstOrDefault();
        var latestDoc = app.IssuedDocumentDetails?.OrderByDescending(d => d.CreatedAt).FirstOrDefault();

        var clientPortalBaseUrl = _emailOptions.ClientPortalBaseUrl;
        var internalPortalBaseUrl = _emailOptions.InternalPortalBaseUrl;
        var systemName = "NTC EDGE Portal";
        var supportEmail = "support@ntc.gov.ph";
        var tenantName = !string.IsNullOrWhiteSpace(app.Tenant?.Name)
            ? app.Tenant!.Name.Trim()
            : (!string.IsNullOrWhiteSpace(app.Office) ? app.Office.Trim() : "NTC Regional Office");
        var tenantEmail = string.Empty;

        if (app.TenantId != Guid.Empty)
        {
            var regionalConfig = await _regionalConfigService.GetConfigurationAsync(app.TenantId, cancellationToken);
            if (regionalConfig != null)
            {
                if (!string.IsNullOrWhiteSpace(regionalConfig.SupportEmail))
                {
                    tenantEmail = regionalConfig.SupportEmail.Trim();
                }
                if (string.IsNullOrWhiteSpace(app.Tenant?.Name) && !string.IsNullOrWhiteSpace(regionalConfig.TenantName))
                {
                    tenantName = regionalConfig.TenantName.Trim();
                }
            }
        }

        if (_systemConfigRepository != null)
        {
            var clientUrlCfg = await _systemConfigRepository.GetByKeyAsync("CLIENT_PORTAL_BASE_URL", cancellationToken);
            if (clientUrlCfg != null && !string.IsNullOrWhiteSpace(clientUrlCfg.Value))
            {
                clientPortalBaseUrl = clientUrlCfg.Value.Trim();
            }

            var internalUrlCfg = await _systemConfigRepository.GetByKeyAsync("INTERNAL_PORTAL_BASE_URL", cancellationToken);
            if (internalUrlCfg != null && !string.IsNullOrWhiteSpace(internalUrlCfg.Value))
            {
                internalPortalBaseUrl = internalUrlCfg.Value.Trim();
            }

            var sysNameCfg = await _systemConfigRepository.GetByKeyAsync("SYSTEM_NAME", cancellationToken);
            if (sysNameCfg != null && !string.IsNullOrWhiteSpace(sysNameCfg.Value))
            {
                systemName = sysNameCfg.Value.Trim();
            }

            var supEmailCfg = await _systemConfigRepository.GetByKeyAsync("SUPPORT_EMAIL", cancellationToken);
            if (supEmailCfg != null && !string.IsNullOrWhiteSpace(supEmailCfg.Value))
            {
                supportEmail = supEmailCfg.Value.Trim();
            }
        }

        if (string.IsNullOrWhiteSpace(tenantEmail))
        {
            tenantEmail = supportEmail;
        }

        return new ResolvedApplicationContext
        {
            ClientEmail = clientEmail?.Trim() ?? string.Empty,
            ApplicantName = fullName,
            ReferenceNumber = refNumber,
            ServiceName = serviceName,
            ServiceVariantName = variantName,
            IsRequestOrComplaint = isComplaint,
            SoaNumber = soaNumber,
            OpNumber = opNumber,
            DueDateFormatted = dueDateFormatted,
            FeeBreakdownRowsHtml = feeRowsBuilder.ToString().Trim(),
            Fee1Name = fee1Name,
            Fee1AmountFormatted = fee1Amount.ToString("N2", CultureInfo.InvariantCulture),
            Fee2Name = fee2Name,
            Fee2AmountFormatted = fee2Amount > 0m ? fee2Amount.ToString("N2", CultureInfo.InvariantCulture) : string.Empty,
            TotalAmountFormatted = totalAmount.ToString("N2", CultureInfo.InvariantCulture),
            ExamDateFormatted = examDateStr,
            OrNumber = latestOp?.OfficialReceiptNumber ?? latestDoc?.OfficialReceiptNumber ?? "Pending",
            IssuedDocSummary = latestDoc != null ? $"{latestDoc.DocumentType} #{latestDoc.LicenseNumber ?? latestDoc.FormNumber}" : serviceName,
            LastStaffName = !string.IsNullOrWhiteSpace(latestHistory?.StaffName) ? latestHistory!.StaffName! : "Regional Officer",
            ClientPortalBaseUrl = clientPortalBaseUrl,
            InternalPortalBaseUrl = internalPortalBaseUrl,
            SystemName = systemName,
            TenantName = tenantName,
            TenantEmail = tenantEmail,
            SupportEmail = supportEmail
        };
    }

    private async Task<List<(string Email, string Name)>> ResolveTenantOfficersByRoleAsync(
        Guid tenantId,
        string targetRoleKeyword,
        CancellationToken cancellationToken)
    {
        var results = new List<(string Email, string Name)>();
        if (tenantId == Guid.Empty) return results;

        var members = await _tenantMemberRepository.GetMembersByTenantAsync(tenantId, cancellationToken)
                      ?? new List<TenantMember>();

        foreach (var member in members.Where(m => !m.IsDeleted && m.User != null && !string.IsNullOrWhiteSpace(m.User.Email)))
        {
            var roleKey = member.Role?.Key ?? string.Empty;
            var roleName = member.Role?.Name ?? string.Empty;
            bool matchesRole = false;

            if (string.Equals(targetRoleKeyword, "legal", StringComparison.OrdinalIgnoreCase))
            {
                matchesRole = member.RoleId == SeedConstants.Roles.LegalRoleId ||
                              roleKey.Contains("legal", StringComparison.OrdinalIgnoreCase) ||
                              roleName.Contains("Legal", StringComparison.OrdinalIgnoreCase);
            }
            else if (string.Equals(targetRoleKeyword, "evaluator", StringComparison.OrdinalIgnoreCase))
            {
                matchesRole = member.RoleId == SeedConstants.Roles.EvaluatorRoleId ||
                              roleKey.Contains("evaluator", StringComparison.OrdinalIgnoreCase) ||
                              roleName.Contains("Evaluator", StringComparison.OrdinalIgnoreCase);
            }
            else if (string.Equals(targetRoleKeyword, "accountant", StringComparison.OrdinalIgnoreCase))
            {
                matchesRole = member.RoleId == SeedConstants.Roles.AccountantRoleId ||
                              roleKey.Contains("accountant", StringComparison.OrdinalIgnoreCase) ||
                              roleName.Contains("Accountant", StringComparison.OrdinalIgnoreCase);
            }
            else if (string.Equals(targetRoleKeyword, "cashier", StringComparison.OrdinalIgnoreCase))
            {
                matchesRole = member.RoleId == SeedConstants.Roles.CashierRoleId ||
                              roleKey.Contains("cashier", StringComparison.OrdinalIgnoreCase) ||
                              roleName.Contains("Cashier", StringComparison.OrdinalIgnoreCase);
            }

            if (matchesRole)
            {
                var fullName = $"{member.User!.FirstName} {member.User.LastName}".Trim();
                if (string.IsNullOrWhiteSpace(fullName))
                {
                    fullName = member.Role?.Name ?? "Regional Officer";
                }
                results.Add((member.User.Email.Trim(), fullName));
            }
        }

        return results
            .GroupBy(r => r.Email, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToList();
    }

    private static Guid? ResolveAssignedEvaluatorUserId(EDGE.Domain.Entities.Application app)
    {
        if (app.Histories == null || app.Histories.Count == 0)
        {
            return null;
        }

        var latestEvaluatorEntry = app.Histories
            .Where(h => h.PerformedByUserId.HasValue && h.PerformedByUserId.Value != Guid.Empty &&
                (!string.IsNullOrWhiteSpace(h.StaffRole) &&
                 (h.StaffRole.Contains("Evaluator", StringComparison.OrdinalIgnoreCase) ||
                  h.StaffRole.Contains("Legal", StringComparison.OrdinalIgnoreCase))))
            .OrderByDescending(h => h.Timestamp)
            .FirstOrDefault();

        return latestEvaluatorEntry?.PerformedByUserId;
    }

    private async Task CreateInAppNotificationAsync(
        Guid? userId,
        Guid tenantId,
        NotificationType type,
        string title,
        string body,
        string actionUrl,
        string referenceId,
        string? soundEvent = null,
        CancellationToken cancellationToken = default)
    {
        if (!userId.HasValue || userId.Value == Guid.Empty) return;

        try
        {
            if (_inAppDispatcher != null)
            {
                await _inAppDispatcher.DispatchToUsersAsync(
                    userIds: new[] { userId.Value },
                    tenantId: tenantId != Guid.Empty ? tenantId : null,
                    type: type,
                    title: title,
                    body: body,
                    actionUrl: actionUrl,
                    referenceId: referenceId,
                    targetRole: "client",
                    soundEvent: soundEvent,
                    cancellationToken: cancellationToken);
                return;
            }

            // Legacy fallback when IInAppNotificationDispatcher is omitted in isolated unit tests
            if (!await _applicationRepository.UserExistsAsync(userId.Value, cancellationToken))
            {
                return;
            }

            var entity = new UserNotification
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                TenantId = tenantId != Guid.Empty ? tenantId : null,
                Type = type,
                Title = title,
                Body = body,
                ActionUrl = actionUrl,
                ReferenceId = referenceId,
                IsRead = false,
                CreatedAt = DateTime.UtcNow
            };

            await _userNotificationRepository.CreateNotificationAsync(entity, cancellationToken);

            if (_hubContext != null)
            {
                var payload = new RealtimeNotificationPayload(
                    Id: entity.Id,
                    Type: entity.Type,
                    TypeName: entity.Type.ToString(),
                    Title: entity.Title,
                    Body: entity.Body,
                    ActionUrl: entity.ActionUrl,
                    ReferenceId: entity.ReferenceId,
                    TenantId: entity.TenantId,
                    TargetRole: "client",
                    SoundEvent: soundEvent ?? NotificationSoundEvents.FromNotificationType(entity.Type),
                    IsRead: false,
                    CreatedAt: entity.CreatedAt
                );
                await _hubContext.Clients.Group($"user_{userId.Value}").ReceiveNotification(payload);
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Skipped creating in-app UserNotification for UserId '{UserId}'.", userId);
        }
    }

    private sealed class ResolvedApplicationContext
    {
        public string ClientEmail { get; init; } = string.Empty;
        public string ApplicantName { get; init; } = "Valued Applicant";
        public string ReferenceNumber { get; init; } = string.Empty;
        public string ServiceName { get; init; } = string.Empty;
        public string ServiceVariantName { get; init; } = string.Empty;
        public bool IsRequestOrComplaint { get; init; }
        public string SoaNumber { get; init; } = string.Empty;
        public string OpNumber { get; init; } = string.Empty;
        public string DueDateFormatted { get; init; } = "30 days from issuance";
        public string FeeBreakdownRowsHtml { get; init; } = string.Empty;
        public string Fee1Name { get; init; } = string.Empty;
        public string Fee1AmountFormatted { get; init; } = "0.00";
        public string Fee2Name { get; init; } = string.Empty;
        public string Fee2AmountFormatted { get; init; } = string.Empty;
        public string TotalAmountFormatted { get; init; } = "0.00";
        public string ExamDateFormatted { get; init; } = "N/A";
        public string OrNumber { get; init; } = string.Empty;
        public string IssuedDocSummary { get; init; } = string.Empty;
        public string LastStaffName { get; init; } = "Regional Officer";
        public string ClientPortalBaseUrl { get; init; } = "http://localhost:8081";
        public string InternalPortalBaseUrl { get; init; } = "http://localhost:8082";
        public string SystemName { get; init; } = "NTC EDGE Portal";
        public string TenantName { get; init; } = "NTC Regional Office";
        public string TenantEmail { get; init; } = "region10@ntc.gov.ph";
        public string SupportEmail { get; init; } = "support@ntc.gov.ph";
    }
}

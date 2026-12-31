using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Application.Common.Models;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Receipts.Helpers;
using EDGE.Application.Reports.Helpers;

namespace EDGE.Application.Applications.Commands.SubmitPayment;

public class SubmitPaymentCommandHandler : IRequestHandler<SubmitPaymentCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly ILogger<SubmitPaymentCommandHandler> _logger;
    private readonly INumberingSeriesService? _numberingSeriesService;
    private readonly IApplicationEmailNotificationService? _emailNotificationService;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IUacsAccountRepository? _uacsAccountRepository;

    public SubmitPaymentCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        ILogger<SubmitPaymentCommandHandler> logger,
        INumberingSeriesService? numberingSeriesService = null,
        IApplicationEmailNotificationService? emailNotificationService = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IUacsAccountRepository? uacsAccountRepository = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _logger = logger;
        _numberingSeriesService = numberingSeriesService;
        _emailNotificationService = emailNotificationService;
        _systemConfigRepository = systemConfigRepository;
        _uacsAccountRepository = uacsAccountRepository;
    }

    public async Task<ApiResponse<bool>> Handle(SubmitPaymentCommand request, CancellationToken cancellationToken)
    {
        if (_systemConfigRepository != null)
        {
            var maintCfg = await _systemConfigRepository.GetByKeyAsync("MAINTENANCE_MODE", cancellationToken);
            var clientMaintCfg = await _systemConfigRepository.GetByKeyAsync("CLIENT_MAINTENANCE_MODE", cancellationToken);
            if ((maintCfg != null && string.Equals(maintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) ||
                (clientMaintCfg != null && string.Equals(clientMaintCfg.Value?.Trim(), "true", StringComparison.OrdinalIgnoreCase)))
            {
                return ApiResponse<bool>.Fail(
                    "Client Portal is currently under scheduled maintenance. Payment submissions and client account interactions are temporarily disabled.");
            }
        }

        var app = await _repository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            _logger.LogWarning("SubmitPayment failed. Application '{ApplicationId}' not found.", request.ApplicationId);
            return ApiResponse<bool>.Fail("Application not found.");
        }

        if (app.Status != ApplicationStatus.PendingPayment &&
            !(app.Status == ApplicationStatus.ForIssuance && app.OrdersOfPayment.Any(o => o.Status == OpStatus.Billed || o.Status == OpStatus.Processing)))
        {
            _logger.LogWarning("SubmitPayment failed. Application '{ApplicationId}' status is '{Status}', expected 'PendingPayment'.", request.ApplicationId, app.Status);
            return ApiResponse<bool>.Fail($"Application is currently '{app.Status}'. Payment can only be submitted when in 'PendingPayment' status.");
        }

        if (app.Status == ApplicationStatus.ForIssuance)
        {
            app.Status = ApplicationStatus.PendingPayment;
        }

        OrderOfPayment? op = null;
        if (request.OrderOfPaymentId.HasValue)
        {
            op = app.OrdersOfPayment.FirstOrDefault(o => o.Id == request.OrderOfPaymentId.Value && o.Status != OpStatus.Paid && o.Status != OpStatus.Returned);
        }

        if (op == null)
        {
            op = app.OrdersOfPayment
                .OrderBy(o => o.CreatedAt)
                .FirstOrDefault(o => o.Status == OpStatus.Billed)
                ?? app.OrdersOfPayment
                    .OrderBy(o => o.CreatedAt)
                    .FirstOrDefault(o => o.Status == OpStatus.Processing);
        }

        if (op == null)
        {
            op = app.OrdersOfPayment
                .OrderByDescending(o => o.CreatedAt)
                .FirstOrDefault(o => o.Status != OpStatus.Paid);
        }

        if (op == null)
        {
            var latestSoa = app.StatementsOfAccount
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault();

            var amountDue = latestSoa?.TotalAmount ?? 0m;
            if (amountDue <= 0m && latestSoa?.LineItems != null)
            {
                amountDue = Math.Round(latestSoa.LineItems.Sum(li => li.Amount), 2, MidpointRounding.AwayFromZero);
            }
            if (amountDue <= 0m && request.AmountPaid.HasValue && request.AmountPaid.Value > 0m)
            {
                amountDue = Math.Round(request.AmountPaid.Value, 2, MidpointRounding.AwayFromZero);
            }
            if (amountDue <= 0m)
            {
                return ApiResponse<bool>.Fail("Cannot submit payment: no billed Statement of Account or Order of Payment amount was found for this application.");
            }

            op = new OrderOfPayment
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                StatementOfAccountId = latestSoa?.Id ?? Guid.NewGuid(),
                OpNumber = _numberingSeriesService != null
                    ? await _numberingSeriesService.GenerateOpNumberAsync(app.TenantId, cancellationToken)
                    : $"OP-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString()[..6].ToUpper()}",
                AmountDue = amountDue,
                // AmountReceived MUST remain 0m until Cashier verifies payment and issues an Official Receipt
                AmountReceived = 0m,
                Status = OpStatus.Billed,
                PaymentMethod = request.PaymentMethod,
                CreatedAt = DateTime.UtcNow
            };

            await _repository.AddOpAsync(op, cancellationToken);
            app.OrdersOfPayment.Add(op);
        }

        if (request.PaymentMethod == PaymentMethod.Check)
        {
            var linkedSoa = app.StatementsOfAccount
                .FirstOrDefault(s => s.Id == op.StatementOfAccountId)
                ?? app.StatementsOfAccount
                    .OrderByDescending(s => s.CreatedAt)
                    .FirstOrDefault();

            UacsCatalogSnapshot? uacsCatalog = null;
            if (_uacsAccountRepository != null)
            {
                var (uacsAccounts, catalogFees) = await _uacsAccountRepository.GetCatalogDataAsync(cancellationToken);
                if (uacsAccounts.Count > 0)
                {
                    uacsCatalog = UacsCatalogSnapshot.FromEntities(uacsAccounts, catalogFees);
                }
            }

            var ngcdsValidationError = NgcdsFeeBucketClassifier.ValidateCheckPaymentSeparation(
                linkedSoa?.LineItems,
                request.Remarks,
                uacsCatalog);
            if (ngcdsValidationError != null)
            {
                return ApiResponse<bool>.Fail(ngcdsValidationError);
            }
        }

        var prevOpStatus = op.Status;
        op.Status = OpStatus.Processing;
        op.PaymentMethod = request.PaymentMethod;

        // Do NOT overwrite op.AmountReceived on unverified client payment submission!
        // op.AmountReceived tracks strictly Cashier-verified / Official-Receipt-backed funds.
        var declaredAmount = request.AmountPaid.HasValue && request.AmountPaid.Value > 0m
            ? Math.Round(request.AmountPaid.Value, 2, MidpointRounding.AwayFromZero)
            : op.AmountDue;

        if (request.PaymentMethod == PaymentMethod.Check)
        {
            if (!string.IsNullOrWhiteSpace(request.CheckNumber))
            {
                op.CheckNumber = request.CheckNumber.Trim();
            }
            else if (!string.IsNullOrWhiteSpace(request.ReferenceNumber))
            {
                op.CheckNumber = request.ReferenceNumber.Trim();
            }

            if (!string.IsNullOrWhiteSpace(request.CheckBank))
            {
                op.CheckBank = request.CheckBank.Trim();
            }

            if (request.CheckDate.HasValue)
            {
                op.CheckDate = DateTime.SpecifyKind(request.CheckDate.Value, DateTimeKind.Utc);
            }
        }

        // Only the Cashier may edit the payee/payor name during receipt issuance.
        // Client payment submission must preserve the authoritative SOA/Application payee name
        // and ignore any client-supplied PayorName overrides.
        var authoritativeSoa = app.StatementsOfAccount
            .FirstOrDefault(s => s.Id == op.StatementOfAccountId)
            ?? app.StatementsOfAccount
                .OrderByDescending(s => s.CreatedAt)
                .FirstOrDefault();

        var canonicalPayorName = ResolveCanonicalPayorName(app, authoritativeSoa);
        if (!string.IsNullOrWhiteSpace(canonicalPayorName))
        {
            op.CheckName = canonicalPayorName;
        }

        // Extract check details (number, bank, date) from serialized breakdown without overriding op.CheckName
        if (string.IsNullOrWhiteSpace(op.CheckBank) || string.IsNullOrWhiteSpace(op.CheckNumber) || !op.CheckDate.HasValue)
        {
            TryExtractCheckDetailsFromRemarks(request.Remarks, op);
        }

        var clientName = !string.IsNullOrWhiteSpace(canonicalPayorName)
            ? canonicalPayorName
            : (!string.IsNullOrWhiteSpace(op.CheckName)
                ? op.CheckName
                : (_currentUserService.UserId != null ? $"User {_currentUserService.UserId}" : "Applicant"));

        var checkDetailStr = !string.IsNullOrWhiteSpace(op.CheckBank)
            ? $"Bank: {op.CheckBank}, Check #: {op.CheckNumber ?? request.ReferenceNumber ?? "N/A"}"
            : $"Check #: {op.CheckNumber ?? request.ReferenceNumber ?? "N/A"}";

        var paymentSummary = request.PaymentMethod == PaymentMethod.Check
            ? $"Payment submitted via Check ({checkDetailStr}). Declared Amount: PHP {declaredAmount:N2}."
            : $"Payment submitted via {request.PaymentMethod}. Ref: {request.ReferenceNumber ?? "N/A"}. Declared Amount: PHP {declaredAmount:N2}.";

        if (!string.IsNullOrWhiteSpace(request.Remarks))
        {
            paymentSummary += $" Notes: {request.Remarks}";
        }

        op.Remarks = paymentSummary;

        var clientGuid = Guid.TryParse(_currentUserService.UserId, out var parsedGuid) ? parsedGuid : (Guid?)null;
        Guid? validUserId = null;
        if (clientGuid.HasValue && await _repository.UserExistsAsync(clientGuid.Value, cancellationToken))
        {
            validUserId = clientGuid.Value;
        }

        var historyAction = request.PaymentMethod == PaymentMethod.Check
            ? $"Client submitted payment via Check ({checkDetailStr}). Awaiting Cashier verification."
            : $"Client submitted payment via {request.PaymentMethod} (Ref: {request.ReferenceNumber ?? "N/A"}). Awaiting Cashier verification.";

        await _repository.AddOpHistoryAsync(new OpHistory
        {
            Id = Guid.NewGuid(),
            OrderOfPaymentId = op.Id,
            Action = historyAction,
            FromStatus = prevOpStatus,
            ToStatus = OpStatus.Processing,
            PerformedByUserId = validUserId,
            StaffName = clientName,
            StaffRole = "Client",
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        await _repository.AddApplicationHistoryAsync(new ApplicationHistory
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Action = historyAction,
            FromStatus = app.Status,
            ToStatus = app.Status,
            PerformedByUserId = validUserId,
            StaffName = clientName,
            StaffRole = "Client",
            Timestamp = DateTime.UtcNow
        }, cancellationToken);

        app.Remarks = paymentSummary;
        await _repository.UpdateAsync(app, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        if (_emailNotificationService != null)
        {
            await _emailNotificationService.SendPaymentSubmittedToCashierAsync(
                app.Id,
                request.PaymentMethod.ToString(),
                request.ReferenceNumber ?? op.CheckNumber,
                cancellationToken);
        }

        _logger.LogInformation("Payment submitted successfully for Application '{ApplicationId}' and OP '{OpId}'. Reference: '{RefNumber}'.", app.Id, op.Id, request.ReferenceNumber);

        return ApiResponse<bool>.Success(true, "Payment details submitted successfully. Your transaction is now awaiting Cashier verification.");
    }

    private static void TryExtractCheckDetailsFromRemarks(string? remarks, OrderOfPayment op)
    {
        if (string.IsNullOrWhiteSpace(remarks)) return;
        const string tagStart = "[PAYMENT_BREAKDOWN:";
        var startIdx = remarks.IndexOf(tagStart, StringComparison.Ordinal);
        if (startIdx < 0) return;
        var jsonStart = startIdx + tagStart.Length;

        string? json = null;
        const string explicitEnd = ":END_PAYMENT_BREAKDOWN]";
        var explicitEndIdx = remarks.IndexOf(explicitEnd, jsonStart, StringComparison.Ordinal);
        if (explicitEndIdx >= 0)
        {
            json = remarks.Substring(jsonStart, explicitEndIdx - jsonStart).Trim();
        }
        else
        {
            int braceCount = 0;
            bool started = false;
            for (int i = jsonStart; i < remarks.Length; i++)
            {
                if (remarks[i] == '{')
                {
                    braceCount++;
                    started = true;
                }
                else if (remarks[i] == '}')
                {
                    braceCount--;
                    if (started && braceCount == 0)
                    {
                        json = remarks.Substring(jsonStart, i - jsonStart + 1).Trim();
                        break;
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(json))
            {
                var lastBracket = remarks.LastIndexOf(']');
                if (lastBracket > jsonStart)
                {
                    json = remarks.Substring(jsonStart, lastBracket - jsonStart).Trim();
                }
            }
        }

        if (string.IsNullOrWhiteSpace(json)) return;

        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("items", out var itemsElem) && itemsElem.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var item in itemsElem.EnumerateArray())
                {
                    if (item.TryGetProperty("mode", out var modeElem) && modeElem.GetString() == "Check")
                    {
                        if (string.IsNullOrWhiteSpace(op.CheckNumber) && item.TryGetProperty("checkNumber", out var numElem))
                        {
                            op.CheckNumber = numElem.GetString()?.Trim();
                        }
                        if (string.IsNullOrWhiteSpace(op.CheckBank) && item.TryGetProperty("checkBank", out var bankElem))
                        {
                            op.CheckBank = bankElem.GetString()?.Trim();
                        }
                        if (!op.CheckDate.HasValue && item.TryGetProperty("checkDate", out var dateElem))
                        {
                            var dateStr = dateElem.GetString();
                            if (!string.IsNullOrWhiteSpace(dateStr) && DateTime.TryParse(dateStr, out var parsedDate))
                            {
                                op.CheckDate = DateTime.SpecifyKind(parsedDate, DateTimeKind.Utc);
                            }
                        }
                        break;
                    }
                }
            }
        }
        catch
        {
            // Ignore parsing error and fallback gracefully
        }
    }

    private static string? ResolveCanonicalPayorName(Domain.Entities.Application app, StatementOfAccount? soa)
    {
        if (!string.IsNullOrWhiteSpace(soa?.IssuedToName))
        {
            return soa.IssuedToName.Trim();
        }

        var userCompanyName = app.User?.CompanyDetail?.Name;
        if (!string.IsNullOrWhiteSpace(userCompanyName))
        {
            return userCompanyName.Trim();
        }

        var primaryApplicant = app.ApplicationApplicants
            .Select(aa => aa.Applicant)
            .FirstOrDefault(a => a != null);

        var applicantCompanyName = primaryApplicant?.CompanyDetail?.Name;
        if (!string.IsNullOrWhiteSpace(applicantCompanyName))
        {
            return applicantCompanyName.Trim();
        }

        if (primaryApplicant?.ApplicantDetail != null)
        {
            var fullName = string.Join(" ", new[]
            {
                primaryApplicant.ApplicantDetail.FirstName,
                primaryApplicant.ApplicantDetail.MiddleName,
                primaryApplicant.ApplicantDetail.LastName,
                primaryApplicant.ApplicantDetail.Suffix
            }.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s!.Trim()));

            if (!string.IsNullOrWhiteSpace(fullName))
            {
                return fullName;
            }
        }

        var userFullName = app.User?.GetFullName();
        return !string.IsNullOrWhiteSpace(userFullName) ? userFullName.Trim() : null;
    }
}

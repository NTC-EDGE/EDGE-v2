using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.AdminUpdateFormValues;

public class AdminUpdateFormValuesCommandHandler : IRequestHandler<AdminUpdateFormValuesCommand, ApiResponse<Guid>>
{
    private readonly IApplicationFullRepository _applicationRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<AdminUpdateFormValuesCommandHandler> _logger;
    private readonly IUserRepository? _userRepository;

    public AdminUpdateFormValuesCommandHandler(
        IApplicationFullRepository applicationRepository,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork,
        ILogger<AdminUpdateFormValuesCommandHandler> logger,
        IUserRepository? userRepository = null)
    {
        _applicationRepository = applicationRepository;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _userRepository = userRepository;
    }

    public async Task<ApiResponse<Guid>> Handle(AdminUpdateFormValuesCommand request, CancellationToken cancellationToken)
    {
        var app = await _applicationRepository.GetByIdWithDetailsAsync(request.ApplicationId, cancellationToken);
        if (app == null)
        {
            return ApiResponse<Guid>.Fail($"Application with ID {request.ApplicationId} was not found.");
        }

        Guid? validUserId = null;
        var staffName = !string.IsNullOrWhiteSpace(_currentUserService.FullName)
            ? _currentUserService.FullName!
            : (!string.IsNullOrWhiteSpace(_currentUserService.Email)
                ? _currentUserService.Email!
                : (!string.IsNullOrWhiteSpace(_currentUserService.UserId)
                    ? _currentUserService.UserId!
                    : "NTC Agency Staff"));
        var staffRole = "Staff";

        if (_userRepository != null)
        {
            var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Staff", cancellationToken);
            if (userContext.UserId.HasValue && await _applicationRepository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
            {
                validUserId = userContext.UserId.Value;
            }
            if (!string.IsNullOrWhiteSpace(userContext.StaffName)) staffName = userContext.StaffName;
            if (!string.IsNullOrWhiteSpace(userContext.StaffRole)) staffRole = userContext.StaffRole;
        }

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            // Find form submission strictly by SubmissionId if provided, or ApplicantId
            FormSubmission? submission = null;
            if (request.SubmissionId.HasValue && request.SubmissionId.Value != Guid.Empty)
            {
                submission = app.FormSubmissions.FirstOrDefault(fs => fs.Id == request.SubmissionId.Value);
            }

            if (submission == null && request.ApplicantId != Guid.Empty)
            {
                submission = app.FormSubmissions.FirstOrDefault(fs => fs.ApplicantId == request.ApplicantId);
            }

            if (submission == null)
            {
                if (app.FormSubmissions.Count == 1)
                {
                    submission = app.FormSubmissions.First();
                }
                else
                {
                    submission = app.FormSubmissions.FirstOrDefault(fs => fs.ApplicationId == app.Id && fs.ApplicantId == Guid.Empty);
                }
            }

            if (submission == null)
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
                return ApiResponse<Guid>.Fail($"No matching form submission found.");
            }

            var feeDrivingFieldChanged = false;
            var changedFeeLabels = new System.Collections.Generic.List<string>();

            if (request.FormFields != null)
            {
                foreach (var fieldDto in request.FormFields)
                {
                    if (Guid.TryParse(fieldDto.FieldId, out var fieldId))
                    {
                        var existingVal = submission.FieldValues.FirstOrDefault(fv => fv.FieldId == fieldId);
                        var newValue = fieldDto.Value ?? string.Empty;
                        var resolvedLabel = string.IsNullOrWhiteSpace(fieldDto.FieldLabel)
                            ? (existingVal?.Field?.Label ?? "Field")
                            : fieldDto.FieldLabel;

                        if (existingVal != null)
                        {
                            if (existingVal.Value != newValue)
                            {
                                await _applicationRepository.AddCorrectionAuditTrailAsync(new CorrectionAuditTrail
                                {
                                    ApplicationId = app.Id,
                                    Category = "Form Submissions",
                                    FieldName = resolvedLabel,
                                    OldValue = existingVal.Value ?? string.Empty,
                                    NewValue = newValue,
                                    CorrectedByStaff = staffName,
                                    CorrectedAt = DateTime.UtcNow
                                }, cancellationToken);

                                existingVal.Value = newValue;
                                if (EDGE.Application.Fees.Calculations.ApplicationFeeInputExtractor.IsFeeDrivingFieldLabel(resolvedLabel))
                                {
                                    feeDrivingFieldChanged = true;
                                    changedFeeLabels.Add(resolvedLabel);
                                }
                            }
                        }
                        else
                        {
                            await _applicationRepository.AddCorrectionAuditTrailAsync(new CorrectionAuditTrail
                            {
                                ApplicationId = app.Id,
                                Category = "Form Submissions",
                                FieldName = resolvedLabel,
                                OldValue = string.Empty,
                                NewValue = newValue,
                                CorrectedByStaff = staffName,
                                CorrectedAt = DateTime.UtcNow
                            }, cancellationToken);

                            submission.FieldValues.Add(new FormFieldValue
                            {
                                Id = Guid.NewGuid(),
                                FormSubmissionId = submission.Id,
                                FieldId = fieldId,
                                CustomLabel = fieldDto.FieldLabel,
                                Value = newValue
                            });

                            if (EDGE.Application.Fees.Calculations.ApplicationFeeInputExtractor.IsFeeDrivingFieldLabel(resolvedLabel))
                            {
                                feeDrivingFieldChanged = true;
                                changedFeeLabels.Add(resolvedLabel);
                            }
                        }
                    }
                }
            }

            // Stale-SOA Safeguard: if a fee-driving form field was edited, record internal recomputation history
            // without polluting printable SOA Notes (staleSoa.Remarks) or touching Approved/Paid historical SOAs.
            if (feeDrivingFieldChanged && app.StatementsOfAccount != null)
            {
                var pendingOrReturnedSoas = app.StatementsOfAccount
                    .Where(s => !s.IsDeleted &&
                                (s.Status == EDGE.Domain.Enums.SoaStatus.Pending || s.Status == EDGE.Domain.Enums.SoaStatus.Returned) &&
                                (request.ApplicantId == Guid.Empty || s.ApplicantId == null || s.ApplicantId == request.ApplicantId))
                    .ToList();

                foreach (var staleSoa in pendingOrReturnedSoas)
                {
                    var note = $"Form fields updated ({string.Join(", ", changedFeeLabels.Distinct())}) by {staffName} on {DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC. Please recalculate SOA.";
                    await _applicationRepository.AddSoaHistoryAsync(new SoaHistory
                    {
                        Id = Guid.NewGuid(),
                        StatementOfAccountId = staleSoa.Id,
                        Action = "SOA Recomputation Required",
                        FromStatus = staleSoa.Status,
                        ToStatus = staleSoa.Status,
                        PerformedByUserId = validUserId,
                        StaffName = staffName,
                        StaffRole = staffRole,
                        Remarks = note,
                        Timestamp = DateTime.UtcNow
                    }, cancellationToken);
                }
            }

            var changedFieldsSummary = changedFeeLabels.Count > 0
                ? $"Application form values updated by {staffName} (fee-driving fields: {string.Join(", ", changedFeeLabels.Distinct())})."
                : $"Application form field values updated by {staffName}.";

            await _applicationRepository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = "Application Form Values Edited",
                FromStatus = app.Status,
                ToStatus = app.Status,
                PerformedByUserId = validUserId,
                StaffName = staffName,
                StaffRole = staffRole,
                Remarks = changedFieldsSummary,
                Timestamp = DateTime.UtcNow
            }, cancellationToken);

            await _applicationRepository.UpdateAsync(app, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);

            return ApiResponse<Guid>.Success(request.ApplicantId, "Form field values updated successfully by staff.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to update form field values for ApplicationId {ApplicationId}, SubmissionId {SubmissionId}", request.ApplicationId, request.SubmissionId);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Transaction rollback failed during form values update.");
            }
            return ApiResponse<Guid>.Fail("An unexpected error occurred while updating form field values. Please try again or contact support.");
        }
    }
}

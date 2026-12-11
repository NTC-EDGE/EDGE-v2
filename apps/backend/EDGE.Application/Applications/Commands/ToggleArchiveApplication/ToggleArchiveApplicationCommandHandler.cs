using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Entities;

namespace EDGE.Application.Applications.Commands.ToggleArchiveApplication;

public class ToggleArchiveApplicationCommandHandler : IRequestHandler<ToggleArchiveApplicationCommand, ApiResponse<bool>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService? _currentUserService;
    private readonly IUserRepository? _userRepository;

    public ToggleArchiveApplicationCommandHandler(
        IApplicationFullRepository repository,
        IUnitOfWork unitOfWork,
        ICurrentUserService? currentUserService = null,
        IUserRepository? userRepository = null)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
    }

    public async Task<ApiResponse<bool>> Handle(ToggleArchiveApplicationCommand request, CancellationToken cancellationToken)
    {
        var app = await _repository.GetByIdAsync(request.Id, cancellationToken);
        if (app == null)
        {
            return ApiResponse<bool>.Fail("Application not found.");
        }

        var nextArchived = request.IsArchived ?? !app.IsArchived;
        var changed = app.IsArchived != nextArchived;
        app.IsArchived = nextArchived;
        await _repository.UpdateAsync(app, cancellationToken);

        if (changed)
        {
            Guid? validUserId = null;
            string staffName = _currentUserService?.FullName ?? _currentUserService?.Email ?? "Authorized Officer";
            string staffRole = "Staff";

            if (_userRepository != null && _currentUserService != null)
            {
                var userContext = await _userRepository.GetStaffUserContextAsync(_currentUserService.UserId, "Staff", cancellationToken);
                if (userContext.UserId.HasValue && await _repository.UserExistsAsync(userContext.UserId.Value, cancellationToken))
                {
                    validUserId = userContext.UserId.Value;
                }
                if (!string.IsNullOrWhiteSpace(userContext.StaffName)) staffName = userContext.StaffName;
                if (!string.IsNullOrWhiteSpace(userContext.StaffRole)) staffRole = userContext.StaffRole;
            }

            await _repository.AddApplicationHistoryAsync(new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                ApplicationId = app.Id,
                Action = nextArchived ? "Application Archived" : "Application Unarchived",
                FromStatus = app.Status,
                ToStatus = app.Status,
                PerformedByUserId = validUserId,
                StaffName = staffName,
                StaffRole = staffRole,
                Remarks = nextArchived
                    ? $"Application moved to archive by {staffName}."
                    : $"Application restored from archive by {staffName}.",
                Timestamp = DateTime.UtcNow
            }, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return ApiResponse<bool>.Success(app.IsArchived, $"Application archive status set to {app.IsArchived}.");
    }
}

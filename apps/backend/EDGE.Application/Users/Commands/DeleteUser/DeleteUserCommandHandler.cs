using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Users.Commands.DeleteUser;

public class DeleteUserCommandHandler : IRequestHandler<DeleteUserCommand, bool>
{
    private readonly IUserRepository _userRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ITenantMemberRepository? _tenantMemberRepository;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;
    private readonly IClerkUserService? _clerkUserService;
    private readonly ICurrentUserService? _currentUserService;
    private readonly IUserAuthorizationService? _userAuthorizationService;
    private readonly ITenantContextService? _tenantContextService;
    private readonly IUserTransactionCheckRepository? _userTransactionCheckRepository;
    private readonly ILogger<DeleteUserCommandHandler>? _logger;

    public DeleteUserCommandHandler(
        IUserRepository userRepository,
        IUnitOfWork unitOfWork,
        ITenantMemberRepository? tenantMemberRepository = null,
        IFieldOfficeRepository? fieldOfficeRepository = null,
        IClerkUserService? clerkUserService = null,
        ICurrentUserService? currentUserService = null,
        IUserAuthorizationService? userAuthorizationService = null,
        ILogger<DeleteUserCommandHandler>? logger = null,
        ITenantContextService? tenantContextService = null,
        IUserTransactionCheckRepository? userTransactionCheckRepository = null)
    {
        _userRepository = userRepository;
        _unitOfWork = unitOfWork;
        _tenantMemberRepository = tenantMemberRepository;
        _fieldOfficeRepository = fieldOfficeRepository;
        _clerkUserService = clerkUserService;
        _currentUserService = currentUserService;
        _userAuthorizationService = userAuthorizationService;
        _logger = logger;
        _tenantContextService = tenantContextService;
        _userTransactionCheckRepository = userTransactionCheckRepository;
    }

    public async Task<bool> Handle(DeleteUserCommand request, CancellationToken cancellationToken)
    {
        var isSuperAdminCaller = false;
        if (_userAuthorizationService != null)
        {
            isSuperAdminCaller = await _userAuthorizationService.HasRoleAsync(SystemRoles.SuperAdmin, cancellationToken);
            var canDeleteUsers = isSuperAdminCaller ||
                                 await _userAuthorizationService.HasPermissionAsync(Permissions.DeleteUsers, cancellationToken) ||
                                 await _userAuthorizationService.HasPermissionAsync(Permissions.ManageUsers, cancellationToken);

            if (!canDeleteUsers)
            {
                throw new UnauthorizedAccessException("You do not have permission to delete user accounts.");
            }
        }
        else if (_tenantContextService != null)
        {
            isSuperAdminCaller = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        }

        var user = await _userRepository.GetByIdAsync(request.Id, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            return false;
        }

        if (_currentUserService != null)
        {
            var callerAuthId = _currentUserService.UserId?.Trim();
            var callerEmail = _currentUserService.Email?.Trim();
            if ((!string.IsNullOrWhiteSpace(callerAuthId) &&
                 string.Equals(callerAuthId, user.AuthUserId, StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrWhiteSpace(callerEmail) &&
                 string.Equals(callerEmail, user.Email, StringComparison.OrdinalIgnoreCase)))
            {
                throw new InvalidOperationException("You cannot delete your own account.");
            }
        }

        if (AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
        {
            throw new InvalidOperationException("The primary system administrator account cannot be deleted.");
        }

        if (user.IsSuperAdmin)
        {
            if ((_userAuthorizationService != null || _tenantContextService != null) && !isSuperAdminCaller)
            {
                throw new UnauthorizedAccessException("Only System Administrators can delete a System Administrator account.");
            }

            var activeSuperAdminCount = await _userRepository.CountSuperAdminsAsync(cancellationToken);
            if (activeSuperAdminCount <= 1)
            {
                throw new InvalidOperationException("Cannot delete the last remaining System Administrator account.");
            }
        }

        // Tenant-scoping guard: non-SuperAdmin callers may only delete active staff in their own regional office
        if (!isSuperAdminCaller && _tenantContextService != null && _tenantMemberRepository != null)
        {
            var callerTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
            var targetMemberships = await _tenantMemberRepository.GetMembersByUserAsync(user.Id, cancellationToken);
            var sharesActiveTenant = targetMemberships.Any(m => !m.IsDeleted && !m.IsVacant && callerTenantIds.Contains(m.TenantId));
            if (!sharesActiveTenant)
            {
                throw new UnauthorizedAccessException("You can only delete accounts of active staff members in your own regional office.");
            }
        }

        // Transaction guard: never delete client or internal accounts that have existing transactions
        if (_userTransactionCheckRepository != null)
        {
            var txSummary = await _userTransactionCheckRepository.GetUserTransactionSummaryAsync(user.Id, cancellationToken);
            if (txSummary.HasTransactions)
            {
                throw new UserHasTransactionsException(txSummary.Categories);
            }
        }

        var authUserIdToDelete = user.AuthUserId;
        var fullName = user.GetFullName();

        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            if (_tenantMemberRepository != null)
            {
                var memberships = await _tenantMemberRepository.GetMembersByUserAsync(user.Id, cancellationToken);
                foreach (var member in memberships.Where(m => !m.IsDeleted))
                {
                    var isFieldOfficeOic = false;
                    if (_fieldOfficeRepository != null)
                    {
                        var tenantOffices = await _fieldOfficeRepository.GetByTenantIdAsync(member.TenantId, cancellationToken);
                        isFieldOfficeOic = tenantOffices.Any(o => !o.IsDeleted && o.OfficerInChargeId == member.Id);
                    }

                    if (isFieldOfficeOic)
                    {
                        // Preserve FieldOffice OfficerInCharge FK integrity by vacating the seat instead of deleting the seat row
                        member.PreviousOccupantName = !string.IsNullOrWhiteSpace(fullName) ? fullName : user.Email;
                        member.PreviousOccupantEmail = user.Email;
                        member.UserId = null;
                        member.IsVacant = true;
                        member.VacatedAt = DateTime.UtcNow;
                        member.VacatedReason = "Account Deleted";
                        member.VacatedRemarks = "Account deleted by System Administrator.";
                    }
                    else
                    {
                        _tenantMemberRepository.Delete(member);
                    }
                }
            }

            _userRepository.Delete(user);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await _unitOfWork.CommitTransactionAsync(cancellationToken);
        }
        catch
        {
            await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            throw;
        }

        // Remove from Clerk identity provider so the deleted user can no longer sign in and the email is freed
        if (_clerkUserService != null && !string.IsNullOrWhiteSpace(authUserIdToDelete))
        {
            try
            {
                var deletedInClerk = await _clerkUserService.DeleteUserAsync(authUserIdToDelete);
                if (!deletedInClerk)
                {
                    _logger?.LogWarning(
                        "User {UserId} ({Email}) was deleted locally, but identity provider deletion for {AuthUserId} did not succeed.",
                        user.Id, user.Email, authUserIdToDelete);
                }
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(
                    ex,
                    "User {UserId} ({Email}) was deleted locally, but identity provider cleanup failed for {AuthUserId}.",
                    user.Id, user.Email, authUserIdToDelete);
            }
        }

        return true;
    }
}

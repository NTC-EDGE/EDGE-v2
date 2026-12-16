using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Application.Users.Commands.ChangeUserEmail;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Users.Commands.SelfChangeEmail;

public sealed record ConfirmMyEmailChangeCommand(
    string NewEmail,
    string Code,
    string? NewPassword = null) : IRequest<ChangeUserEmailResultDto>;

public sealed class ConfirmMyEmailChangeCommandValidator : AbstractValidator<ConfirmMyEmailChangeCommand>
{
    public ConfirmMyEmailChangeCommandValidator()
    {
        RuleFor(x => x.NewEmail)
            .NotEmpty().WithMessage("New email address is required.")
            .EmailAddress().WithMessage("A valid email address is required.")
            .MaximumLength(256).WithMessage("Email address must not exceed 256 characters.");

        RuleFor(x => x.Code)
            .NotEmpty().WithMessage("Verification code is required.")
            .Matches(@"^\d{6}$").WithMessage("Verification code must be a 6-digit number.");

        When(x => !string.IsNullOrWhiteSpace(x.NewPassword), () =>
        {
            RuleFor(x => x.NewPassword)
                .MinimumLength(8).WithMessage("Password must be at least 8 characters long.")
                .MaximumLength(72).WithMessage("Password must not exceed 72 characters.");
        });
    }
}

public sealed class ConfirmMyEmailChangeCommandHandler
    : IRequestHandler<ConfirmMyEmailChangeCommand, ChangeUserEmailResultDto>
{
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IClerkUserService _clerkUserService;
    private readonly IEmailChangeCodeStore _codeStore;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<ConfirmMyEmailChangeCommandHandler> _logger;

    public ConfirmMyEmailChangeCommandHandler(
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IClerkUserService clerkUserService,
        IEmailChangeCodeStore codeStore,
        IUnitOfWork unitOfWork,
        ILogger<ConfirmMyEmailChangeCommandHandler> logger)
    {
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _clerkUserService = clerkUserService;
        _codeStore = codeStore;
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    public async Task<ChangeUserEmailResultDto> Handle(
        ConfirmMyEmailChangeCommand request,
        CancellationToken cancellationToken)
    {
        var user = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            throw new UnauthorizedAccessException("Unable to identify your signed-in account.");
        }

        var normalizedNewEmail = request.NewEmail.Trim().ToLowerInvariant();
        var verification = _codeStore.VerifyAndConsume(user.Id, normalizedNewEmail, request.Code);
        if (!verification.Succeeded)
        {
            throw new InvalidOperationException(verification.ErrorMessage ?? "Invalid or expired verification code.");
        }

        // Re-verify uniqueness right before applying
        var existingDbUser = await _userRepository.GetByEmailAsync(normalizedNewEmail, cancellationToken);
        if (existingDbUser != null && !existingDbUser.IsDeleted && existingDbUser.Id != user.Id)
        {
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        List<ClerkUserResponse> existingClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedNewEmail);
        if (existingClerkUsers.Any(u => !string.Equals(u.Id, user.AuthUserId, StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        var isSuperAdmin = user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email);
        var passwordProvisioned = false;
        string? temporaryPassword = null;

        if (!string.IsNullOrWhiteSpace(user.AuthUserId) && user.AuthUserId.StartsWith("user_", StringComparison.Ordinal))
        {
            var clerkResult = await _clerkUserService.UpdateUserPrimaryEmailAsync(user.AuthUserId, normalizedNewEmail);

            if (isSuperAdmin)
            {
                try
                {
                    await _clerkUserService.UpdateUserMetadataAsync(user.AuthUserId, new UserMetadataPayload
                    {
                        PublicMetadata = new { is_super_admin = true, role = SystemRoles.SuperAdmin }
                    });
                }
                catch (Exception metaEx)
                {
                    _logger.LogWarning(metaEx, "Failed to sync SuperAdmin metadata during self-service email change for {AuthUserId}.", user.AuthUserId);
                }
            }

            var hasPasswordEnabled = clerkResult?.PasswordEnabled ?? true;
            if (!hasPasswordEnabled || !string.IsNullOrWhiteSpace(request.NewPassword))
            {
                var passwordToSet = !string.IsNullOrWhiteSpace(request.NewPassword)
                    ? request.NewPassword.Trim()
                    : AdminCreateUserCommandHandler.GenerateSecureTemporaryPassword();

                var updated = await _clerkUserService.UpdateUserAsync(user.AuthUserId, new UpdateClerkUserPayload
                {
                    Password = passwordToSet,
                    SkipPasswordChecks = true
                });

                if (updated != null)
                {
                    passwordProvisioned = true;
                    temporaryPassword = string.IsNullOrWhiteSpace(request.NewPassword) ? passwordToSet : null;
                }
            }
        }

        user.Email = normalizedNewEmail;
        if (isSuperAdmin && !user.IsSuperAdmin)
        {
            user.IsSuperAdmin = true;
        }
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        _logger.LogInformation("User {UserId} completed self-service login email change to {Email}.", user.Id, normalizedNewEmail);

        return new ChangeUserEmailResultDto
        {
            Id = user.Id,
            AuthUserId = user.AuthUserId,
            Email = user.Email,
            FirstName = user.FirstName,
            LastName = user.LastName,
            IsSuperAdmin = user.IsSuperAdmin,
            PasswordProvisioned = passwordProvisioned,
            TemporaryPassword = temporaryPassword,
            EmailNotificationSent = true,
            Message = passwordProvisioned && temporaryPassword != null
                ? "Login email updated and a temporary password was created for sign-in."
                : "Login email updated successfully. Use your new email on your next sign-in."
        };
    }
}

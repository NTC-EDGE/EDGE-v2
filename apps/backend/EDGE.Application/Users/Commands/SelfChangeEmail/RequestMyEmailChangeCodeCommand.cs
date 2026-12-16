using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Users.Commands.SelfChangeEmail;

public sealed record RequestMyEmailChangeCodeCommand(string NewEmail) : IRequest<RequestEmailChangeCodeResultDto>;

public sealed record RequestEmailChangeCodeResultDto(
    string NewEmail,
    bool CodeSent,
    int ExpiresInMinutes,
    string Message);

public sealed class RequestMyEmailChangeCodeCommandValidator : AbstractValidator<RequestMyEmailChangeCodeCommand>
{
    public RequestMyEmailChangeCodeCommandValidator()
    {
        RuleFor(x => x.NewEmail)
            .NotEmpty().WithMessage("New email address is required.")
            .EmailAddress().WithMessage("A valid email address is required.")
            .MaximumLength(256).WithMessage("Email address must not exceed 256 characters.");
    }
}

public sealed class RequestMyEmailChangeCodeCommandHandler
    : IRequestHandler<RequestMyEmailChangeCodeCommand, RequestEmailChangeCodeResultDto>
{
    private const int CodeTtlMinutes = 10;

    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IClerkUserService _clerkUserService;
    private readonly IEmailChangeCodeStore _codeStore;
    private readonly IEmailService _emailService;
    private readonly ILogger<RequestMyEmailChangeCodeCommandHandler> _logger;

    public RequestMyEmailChangeCodeCommandHandler(
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IClerkUserService clerkUserService,
        IEmailChangeCodeStore codeStore,
        IEmailService emailService,
        ILogger<RequestMyEmailChangeCodeCommandHandler> logger)
    {
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _clerkUserService = clerkUserService;
        _codeStore = codeStore;
        _emailService = emailService;
        _logger = logger;
    }

    public async Task<RequestEmailChangeCodeResultDto> Handle(
        RequestMyEmailChangeCodeCommand request,
        CancellationToken cancellationToken)
    {
        var user = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            throw new UnauthorizedAccessException("Unable to identify your signed-in account.");
        }

        var normalizedNewEmail = request.NewEmail.Trim().ToLowerInvariant();
        if (string.Equals(user.Email, normalizedNewEmail, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Your login email is already set to this address.");
        }

        var existingDbUser = await _userRepository.GetByEmailAsync(normalizedNewEmail, cancellationToken);
        if (existingDbUser != null && !existingDbUser.IsDeleted && existingDbUser.Id != user.Id)
        {
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        List<ClerkUserResponse> existingClerkUsers;
        try
        {
            existingClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedNewEmail);
        }
        catch (IdentityProviderException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to verify email availability during self-service email change for {Email}.", normalizedNewEmail);
            throw new InvalidOperationException("Unable to verify email availability right now. Please try again later.");
        }

        if (existingClerkUsers.Any(u => !string.Equals(u.Id, user.AuthUserId, StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        _codeStore.StoreCode(user.Id, normalizedNewEmail, code, TimeSpan.FromMinutes(CodeTtlMinutes));

        var fullName = user.GetFullName();
        var safeName = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(fullName) ? normalizedNewEmail : fullName);
        var htmlBody = $@"<div style=""font-family:Inter,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;color:#0F172A;line-height:1.55;"">
  <h2 style=""margin:0 0 8px;color:#1E3A8A;"">Verify Your New Login Email</h2>
  <p>Hello <strong>{safeName}</strong>,</p>
  <p>Enter this 6-digit verification code in NTC EDGE to confirm changing your login email to <strong>{WebUtility.HtmlEncode(normalizedNewEmail)}</strong>:</p>
  <p style=""margin:16px 0;padding:14px 18px;background:#F1F5F9;border:1px solid #CBD5E1;border-radius:10px;font-family:monospace;font-size:26px;font-weight:700;letter-spacing:6px;text-align:center;color:#0F172A;"">{code}</p>
  <p style=""color:#64748B;font-size:12px;"">This code expires in {CodeTtlMinutes} minutes. If you did not request this change, you can ignore this email.</p>
</div>";

        var dispatch = await _emailService.SendEmailWithDiagnosticsAsync(
            normalizedNewEmail,
            fullName,
            "NTC EDGE — Email Change Verification Code",
            htmlBody,
            overrides: null,
            cancellationToken: cancellationToken);

        if (dispatch == null || !dispatch.Succeeded || dispatch.Simulated)
        {
            throw new InvalidOperationException("Unable to send verification code email right now. Please check with Support or try again later.");
        }

        _logger.LogInformation("Dispatched self-service email change verification code to {Email} for user {UserId}.", normalizedNewEmail, user.Id);

        return new RequestEmailChangeCodeResultDto(
            NewEmail: normalizedNewEmail,
            CodeSent: true,
            ExpiresInMinutes: CodeTtlMinutes,
            Message: $"A 6-digit verification code has been sent to {normalizedNewEmail}.");
    }
}

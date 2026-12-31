using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.SelfChangeEmail;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Users;

public class SelfChangeEmailCommandHandlerTests
{
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<IClerkUserService> _clerkUserServiceMock = new();
    private readonly Mock<IEmailService> _emailServiceMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly MemoryEmailChangeCodeStore _codeStore = new(new MemoryCache(new MemoryCacheOptions()));

    private readonly RequestMyEmailChangeCodeCommandHandler _requestHandler;
    private readonly ConfirmMyEmailChangeCommandHandler _confirmHandler;

    public SelfChangeEmailCommandHandlerTests()
    {
        _requestHandler = new RequestMyEmailChangeCodeCommandHandler(
            _currentUserServiceMock.Object,
            _userRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _codeStore,
            _emailServiceMock.Object,
            Mock.Of<ILogger<RequestMyEmailChangeCodeCommandHandler>>());

        _confirmHandler = new ConfirmMyEmailChangeCommandHandler(
            _currentUserServiceMock.Object,
            _userRepositoryMock.Object,
            _clerkUserServiceMock.Object,
            _codeStore,
            _unitOfWorkMock.Object,
            Mock.Of<ILogger<ConfirmMyEmailChangeCommandHandler>>());
    }

    [Fact]
    public async Task RequestAndConfirm_ShouldUpdateEmail_WhenValid6DigitCodeProvided()
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            AuthUserId = "user_client_1",
            Email = "old.client@gmail.com",
            FirstName = "Maria",
            LastName = "Santos"
        };

        _currentUserServiceMock.Setup(c => c.UserId).Returns(user.AuthUserId);
        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);
        _userRepositoryMock
            .Setup(r => r.GetByEmailAsync("new.client@example.com", It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);
        _clerkUserServiceMock
            .Setup(c => c.GetUsersByEmailAsync("new.client@example.com"))
            .ReturnsAsync(new List<ClerkUserResponse>());

        string? sentHtmlBody = null;
        _emailServiceMock
            .Setup(e => e.SendEmailWithDiagnosticsAsync(
                "new.client@example.com",
                It.IsAny<string>(),
                It.IsAny<string>(),
                It.IsAny<string>(),
                null,
                It.IsAny<CancellationToken>()))
            .Callback<string, string, string, string, EmailConnectionOverrides?, CancellationToken>((_, _, _, body, _, _) => sentHtmlBody = body)
            .ReturnsAsync(new EmailDispatchResult(true, false, "Sent", null, "smtp.test", 587, true, "noreply@ntcedge.com", true, 12));

        var reqResult = await _requestHandler.Handle(new RequestMyEmailChangeCodeCommand("new.client@example.com"), CancellationToken.None);
        reqResult.CodeSent.Should().BeTrue();
        sentHtmlBody.Should().NotBeNullOrWhiteSpace();

        // Extract the 6-digit code from the dispatched HTML email
        var match = System.Text.RegularExpressions.Regex.Match(sentHtmlBody!, @">\s*(\d{6})\s*<");
        match.Success.Should().BeTrue();
        var code = match.Groups[1].Value;

        _clerkUserServiceMock
            .Setup(c => c.UpdateUserPrimaryEmailAsync(user.AuthUserId, "new.client@example.com"))
            .ReturnsAsync(new ClerkEmailUpdateResult(PasswordEnabled: true));

        var confirmResult = await _confirmHandler.Handle(
            new ConfirmMyEmailChangeCommand("new.client@example.com", code),
            CancellationToken.None);

        confirmResult.Email.Should().Be("new.client@example.com");
        user.Email.Should().Be("new.client@example.com");
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);

        // Code is single-use: replaying the same code must fail
        var replayAct = () => _confirmHandler.Handle(
            new ConfirmMyEmailChangeCommand("new.client@example.com", code),
            CancellationToken.None);
        await replayAct.Should().ThrowAsync<InvalidOperationException>();
    }

    [Fact]
    public void CodeStore_ShouldRejectWrongCodesAndLockAfterFiveAttempts()
    {
        var userId = Guid.NewGuid();
        _codeStore.StoreCode(userId, "target@example.com", "123456", TimeSpan.FromMinutes(10));

        for (var i = 0; i < 4; i++)
        {
            var attempt = _codeStore.VerifyAndConsume(userId, "target@example.com", "000000");
            attempt.Succeeded.Should().BeFalse();
            attempt.ErrorMessage.Should().Contain("Invalid");
        }

        // 5th failed attempt invalidates the code
        var fifth = _codeStore.VerifyAndConsume(userId, "target@example.com", "000000");
        fifth.Succeeded.Should().BeFalse();
        fifth.ErrorMessage.Should().Contain("Too many");

        // Even the real code now fails because lockout removed the challenge
        var afterLockout = _codeStore.VerifyAndConsume(userId, "target@example.com", "123456");
        afterLockout.Succeeded.Should().BeFalse();
    }
}

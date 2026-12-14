using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SystemConfigs;
using EDGE.Application.SystemConfigs.Commands.SendTestEmail;
using EDGE.Application.SystemConfigs.Commands.UpdateSystemConfig;
using EDGE.Application.SystemConfigs.Queries.GetSystemConfigs;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Options;
using EDGE.Infrastructure.Services;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.SystemConfigs;

public class SendTestEmailAndSmtpTests
{
    [Fact]
    public void Validator_ShouldRejectInvalidRecipientPortAndFromEmail()
    {
        var validator = new SendTestEmailCommandValidator();

        validator.Validate(new SendTestEmailCommand("")).IsValid.Should().BeFalse();
        validator.Validate(new SendTestEmailCommand("not-an-email")).IsValid.Should().BeFalse();
        validator.Validate(new SendTestEmailCommand("admin@ntc.gov.ph", SmtpPort: 70000)).IsValid.Should().BeFalse();
        validator.Validate(new SendTestEmailCommand("admin@ntc.gov.ph", FromEmail: "bad-from")).IsValid.Should().BeFalse();

        validator.Validate(new SendTestEmailCommand("admin@ntc.gov.ph", SmtpPort: 587, FromEmail: "no-reply@ntc.gov.ph"))
            .IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task Handler_ShouldPassOverridesToEmailService_AndReturnDiagnostics()
    {
        var emailService = new Mock<IEmailService>();
        var expected = new EmailDispatchResult(
            Succeeded: true,
            Simulated: false,
            Message: "Test email delivered via smtp.gmail.com:587.",
            ErrorDetail: null,
            ResolvedHost: "smtp.gmail.com",
            ResolvedPort: 587,
            UseSsl: true,
            FromAddress: "no-reply@ntc.gov.ph",
            HasCredentials: true,
            DurationMs: 120);

        emailService
            .Setup(e => e.SendEmailWithDiagnosticsAsync(
                "admin@ntc.gov.ph",
                null,
                It.Is<string>(s => s.Contains("NTC EDGE SMTP Test Email")),
                It.Is<string>(b => b.Contains("smtp.gmail.com")),
                It.Is<EmailConnectionOverrides>(o =>
                    o.SmtpServer == "smtp.gmail.com" &&
                    o.SmtpPort == 587 &&
                    o.SmtpUsername == "mailer@ntc.gov.ph"),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(expected);

        var handler = new SendTestEmailCommandHandler(emailService.Object);
        var result = await handler.Handle(
            new SendTestEmailCommand(
                RecipientEmail: "admin@ntc.gov.ph",
                EmailEnabled: true,
                SmtpServer: "smtp.gmail.com",
                SmtpPort: 587,
                UseSsl: true,
                SmtpUsername: "mailer@ntc.gov.ph",
                SmtpPassword: "app-password",
                FromEmail: "no-reply@ntc.gov.ph"),
            CancellationToken.None);

        result.Should().BeEquivalentTo(expected);
    }

    [Fact]
    public async Task SmtpEmailService_ShouldReportDisabledOrUnconfiguredHonestly_AndFlagPort465()
    {
        var configRepo = new Mock<ISystemConfigRepository>();
        var logger = new Mock<ILogger<SmtpEmailService>>();
        var options = Options.Create(new EmailOptions
        {
            Enabled = true,
            SmtpHost = "smtp.ntc.gov.ph",
            SmtpPort = 587,
            SmtpUsername = "stale-env-user@old.local",
            SmtpPassword = "stale-env-password",
            FromAddress = "no-reply@ntc.gov.ph"
        });

        configRepo.Setup(r => r.GetByKeyAsync("EMAIL_ENABLED", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "EMAIL_ENABLED", Value = "false" });

        var svc = new SmtpEmailService(options, configRepo.Object, logger.Object);

        // 1. Disabled in DB -> Succeeded=false, Simulated=true (SendEmailAsync returns false)
        var disabledRes = await svc.SendEmailWithDiagnosticsAsync("user@ntc.gov.ph", null, "Test", "<p>Hi</p>");
        disabledRes.Succeeded.Should().BeFalse();
        disabledRes.Simulated.Should().BeTrue();
        (await svc.SendEmailAsync("user@ntc.gov.ph", null, "Test", "<p>Hi</p>")).Should().BeFalse();

        // 2. Port 465 with SSL -> explicit actionable STARTTLS Port 587 error, and DB/override credentials override stale env credentials
        configRepo.Setup(r => r.GetByKeyAsync("EMAIL_ENABLED", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "EMAIL_ENABLED", Value = "true" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_SERVER", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_SERVER", Value = "smtp.gmail.com" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_PORT", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_PORT", Value = "465" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_USERNAME", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_USERNAME", Value = "live-admin@gmail.com" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_PASSWORD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_PASSWORD", Value = "live-app-pass" });

        var port465Res = await svc.SendEmailWithDiagnosticsAsync("user@ntc.gov.ph", null, "Test", "<p>Hi</p>");
        port465Res.Succeeded.Should().BeFalse();
        port465Res.Simulated.Should().BeFalse();
        port465Res.Message.Should().Contain("465");
        port465Res.ErrorDetail.Should().Contain("587");
        port465Res.ResolvedHost.Should().Be("smtp.gmail.com");
        port465Res.HasCredentials.Should().BeTrue();
    }

    [Fact]
    public async Task SmtpEmailService_DbEmailEnabledTrue_ShouldOverrideOptionsDisabled_AndPlaceholderHostShouldNotShadowEnvHost()
    {
        var configRepo = new Mock<ISystemConfigRepository>();
        var logger = new Mock<ILogger<SmtpEmailService>>();
        var options = Options.Create(new EmailOptions
        {
            Enabled = false,
            SmtpHost = "smtp.gmail.com",
            SmtpPort = 465,
            UseSsl = true,
            SmtpUsername = "real-mailer@gmail.com",
            SmtpPassword = "real-app-password",
            FromAddress = "no-reply@ntc.gov.ph"
        });

        // DB enables email, has untouched seeded placeholder host and blank username
        configRepo.Setup(r => r.GetByKeyAsync("EMAIL_ENABLED", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "EMAIL_ENABLED", Value = "true" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_SERVER", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_SERVER", Value = "smtp.ntc.gov.ph" });
        configRepo.Setup(r => r.GetByKeyAsync("SMTP_USERNAME", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "SMTP_USERNAME", Value = "" });

        var svc = new SmtpEmailService(options, configRepo.Object, logger.Object);
        var result = await svc.SendEmailWithDiagnosticsAsync("user@ntc.gov.ph", null, "Subject", "<p>Hi</p>");

        // Should NOT be simulated/disabled (DB EMAIL_ENABLED=true overrides options.Enabled=false)
        // Should resolve to smtp.gmail.com (not shadowed by placeholder smtp.ntc.gov.ph) and stop at Port 465 check
        result.Simulated.Should().BeFalse();
        result.ResolvedHost.Should().Be("smtp.gmail.com");
        result.Message.Should().Contain("465");
    }

    [Fact]
    public async Task SystemConfigSecretMasking_AndValidation_ShouldProtectSmtpPasswordAndRejectPort465()
    {
        var validator = new UpdateSystemConfigCommandValidator();
        validator.Validate(new UpdateSystemConfigCommand("SMTP_PORT", "465")).IsValid.Should().BeFalse();
        validator.Validate(new UpdateSystemConfigCommand("SMTP_PORT", "587")).IsValid.Should().BeTrue();
        validator.Validate(new UpdateSystemConfigCommand("SMTP_FROM_EMAIL", "bad-email")).IsValid.Should().BeFalse();
        validator.Validate(new UpdateSystemConfigCommand("SMTP_FROM_EMAIL", "no-reply@ntc.gov.ph")).IsValid.Should().BeTrue();
        validator.Validate(new UpdateSystemConfigCommand("INTERNAL_PORTAL_BASE_URL", "not-a-url")).IsValid.Should().BeFalse();
        validator.Validate(new UpdateSystemConfigCommand("INTERNAL_PORTAL_BASE_URL", "https://internal.edge.ntc.gov.ph")).IsValid.Should().BeTrue();

        var existingSecret = new SystemConfig
        {
            Key = "SMTP_PASSWORD",
            Value = "super-secret-app-pass",
            Category = "Email",
            DataType = "String",
            IsPublic = false
        };
        var repo = new Mock<ISystemConfigRepository>();
        var uow = new Mock<IUnitOfWork>();
        repo.Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<SystemConfig> { existingSecret });
        repo.Setup(r => r.GetByKeyAsync("SMTP_PASSWORD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(existingSecret);

        var queryHandler = new GetSystemConfigsQueryHandler(repo.Object);
        var queryResult = await queryHandler.Handle(new GetSystemConfigsQuery(1, 50), CancellationToken.None);
        queryResult.Data.Should().ContainSingle(c => c.Key == "SMTP_PASSWORD" && c.Value == SystemConfigSecrets.MaskedPlaceholder);

        // Sending masked placeholder back on update must preserve existing secret
        var updateHandler = new UpdateSystemConfigCommandHandler(repo.Object, uow.Object);
        var updated = await updateHandler.Handle(
            new UpdateSystemConfigCommand("SMTP_PASSWORD", SystemConfigSecrets.MaskedPlaceholder, Category: "Email"),
            CancellationToken.None);

        existingSecret.Value.Should().Be("super-secret-app-pass");
        updated.Value.Should().Be(SystemConfigSecrets.MaskedPlaceholder);
    }
}

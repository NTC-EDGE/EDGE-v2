using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;
using EDGE.Api.Endpoints;
using EDGE.Api.Services;
using EDGE.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace EDGE.Api.IntegrationTests;

public sealed class HumanVerificationTests
{
    [Fact]
    public void Service_ShouldIssueAndVerifyValidChallengeOnceAndBlockReplay()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 12, 22, 6, 0, 0, TimeSpan.Zero));
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Security:HumanChallengeSecret"] = "test-human-verification-secret-key",
                ["Security:HumanChallengeMinSolveSeconds"] = "1.5"
            })
            .Build();

        var service = new HumanVerificationService(config, clock);
        var challenge = service.IssueChallenge("198.51.100.10");
        var correctAnswer = EvaluatePrompt(challenge.Prompt);

        // 1. Solving too fast (<1.5s) is rejected
        var tooFast = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, null, "198.51.100.10");
        tooFast.Succeeded.Should().BeFalse();
        tooFast.ErrorCode.Should().Be("SOLVED_TOO_FAST");

        // Advance clock past min solve delay
        clock.Advance(TimeSpan.FromSeconds(3));

        // 2. Honeypot populated is rejected
        var botHoneypot = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, "https://spam.example", "198.51.100.10");
        botHoneypot.Succeeded.Should().BeFalse();
        botHoneypot.ErrorCode.Should().Be("BOT_DETECTED");

        // 3. Different IP is rejected
        var ipMismatch = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, null, "203.0.113.99");
        ipMismatch.Succeeded.Should().BeFalse();
        ipMismatch.ErrorCode.Should().Be("CHALLENGE_CONTEXT_MISMATCH");

        // 4. Wrong answer is rejected with attemptsRemaining decremented
        var wrongAnswer = service.VerifyChallenge(challenge.ChallengeToken, "99999", null, "198.51.100.10");
        wrongAnswer.Succeeded.Should().BeFalse();
        wrongAnswer.ErrorCode.Should().Be("INCORRECT_ANSWER");
        wrongAnswer.AttemptsRemaining.Should().Be(2);

        // 5. Correct answer succeeds and returns a VerificationId + signed verification token
        var valid = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, "", "198.51.100.10");
        valid.Succeeded.Should().BeTrue();
        valid.VerificationId.Should().NotBeNullOrWhiteSpace();
        valid.VerificationId!.Should().StartWith("HV-");
        valid.VerificationToken.Should().NotBeNullOrWhiteSpace();
        valid.VerifiedUntilUtc.Should().NotBeNull();

        // 6. Replaying the exact same challenge token is rejected
        var replay = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, "", "198.51.100.10");
        replay.Succeeded.Should().BeFalse();
        replay.ErrorCode.Should().Be("CHALLENGE_ALREADY_USED");
    }

    [Fact]
    public void Service_ShouldBurnChallengeAfterMaxIncorrectAttempts()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 12, 22, 6, 0, 0, TimeSpan.Zero));
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Security:HumanChallengeMinSolveSeconds"] = "0",
                ["Security:HumanChallengeMaxAttempts"] = "3"
            })
            .Build();

        var service = new HumanVerificationService(config, clock);
        var challenge = service.IssueChallenge("198.51.100.30");
        var correctAnswer = EvaluatePrompt(challenge.Prompt);

        var fail1 = service.VerifyChallenge(challenge.ChallengeToken, "99991", null, "198.51.100.30");
        fail1.Succeeded.Should().BeFalse();
        fail1.ErrorCode.Should().Be("INCORRECT_ANSWER");
        fail1.AttemptsRemaining.Should().Be(2);

        var fail2 = service.VerifyChallenge(challenge.ChallengeToken, "99992", null, "198.51.100.30");
        fail2.Succeeded.Should().BeFalse();
        fail2.ErrorCode.Should().Be("INCORRECT_ANSWER");
        fail2.AttemptsRemaining.Should().Be(1);

        var fail3 = service.VerifyChallenge(challenge.ChallengeToken, "99993", null, "198.51.100.30");
        fail3.Succeeded.Should().BeFalse();
        fail3.ErrorCode.Should().Be("CHALLENGE_ATTEMPTS_EXCEEDED");
        fail3.AttemptsRemaining.Should().Be(0);

        // Even submitting the right answer afterwards must be rejected because the challenge was burned
        var afterBurn = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, null, "198.51.100.30");
        afterBurn.Succeeded.Should().BeFalse();
        afterBurn.ErrorCode.Should().Be("CHALLENGE_ALREADY_USED");
    }

    [Fact]
    public void Service_ShouldRejectExpiredAndTamperedChallenges()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 12, 22, 6, 0, 0, TimeSpan.Zero));
        var config = new ConfigurationBuilder().Build();
        var service = new HumanVerificationService(config, clock);

        var challenge = service.IssueChallenge("198.51.100.20");
        var correctAnswer = EvaluatePrompt(challenge.Prompt);

        var tampered = service.VerifyChallenge(challenge.ChallengeToken + "tamper", correctAnswer, null, "198.51.100.20");
        tampered.Succeeded.Should().BeFalse();
        tampered.ErrorCode.Should().Be("INVALID_CHALLENGE");

        clock.Advance(TimeSpan.FromMinutes(6));
        var expired = service.VerifyChallenge(challenge.ChallengeToken, correctAnswer, null, "198.51.100.20");
        expired.Succeeded.Should().BeFalse();
        expired.ErrorCode.Should().Be("CHALLENGE_EXPIRED");
    }

    [Fact]
    public async Task Endpoints_ShouldAllowAnonymousChallengeIssueAndVerifyWithValidation()
    {
        await using var factory = new HumanChallengeWebApplicationFactory();
        using var client = factory.CreateClient();

        // 1. Issue challenge anonymously (must work even with FallbackPolicy enabled)
        var issueResponse = await client.GetAsync("/api/v2/auth/human-challenge");
        issueResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        using var issueDoc = JsonDocument.Parse(await issueResponse.Content.ReadAsStringAsync());
        var dataElem = issueDoc.RootElement.GetProperty("data");
        var token = dataElem.GetProperty("challengeToken").GetString()!;
        var prompt = dataElem.GetProperty("prompt").GetString()!;
        token.Should().NotBeNullOrWhiteSpace();
        prompt.Should().NotBeNullOrWhiteSpace();

        // 2. Empty answer triggers FluentValidation 400
        var emptyAnswerResponse = await client.PostAsJsonAsync(
            "/api/v2/auth/human-challenge/verify",
            new VerifyHumanChallengeRequest(token, "", null));
        emptyAnswerResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // 3. Valid answer passes
        var answer = EvaluatePrompt(prompt);
        var verifyResponse = await client.PostAsJsonAsync(
            "/api/v2/auth/human-challenge/verify",
            new VerifyHumanChallengeRequest(token, answer, ""));
        verifyResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        using var verifyDoc = JsonDocument.Parse(await verifyResponse.Content.ReadAsStringAsync());
        verifyDoc.RootElement.GetProperty("succeeded").GetBoolean().Should().BeTrue();
        verifyDoc.RootElement.GetProperty("data").GetProperty("verificationId").GetString()
            .Should().StartWith("HV-");
        verifyDoc.RootElement.GetProperty("data").GetProperty("verificationToken").GetString()
            .Should().NotBeNullOrWhiteSpace();
    }

    private static string EvaluatePrompt(string prompt)
    {
        var cleaned = prompt.Replace("= ?", string.Empty, StringComparison.Ordinal).Trim();
        if (cleaned.Contains('+', StringComparison.Ordinal))
        {
            var parts = cleaned.Split('+', StringSplitOptions.TrimEntries);
            return (int.Parse(parts[0], CultureInfo.InvariantCulture) + int.Parse(parts[1], CultureInfo.InvariantCulture))
                .ToString(CultureInfo.InvariantCulture);
        }
        if (cleaned.Contains('-', StringComparison.Ordinal))
        {
            var parts = cleaned.Split('-', StringSplitOptions.TrimEntries);
            return (int.Parse(parts[0], CultureInfo.InvariantCulture) - int.Parse(parts[1], CultureInfo.InvariantCulture))
                .ToString(CultureInfo.InvariantCulture);
        }
        if (cleaned.Contains('×', StringComparison.Ordinal))
        {
            var parts = cleaned.Split('×', StringSplitOptions.TrimEntries);
            return (int.Parse(parts[0], CultureInfo.InvariantCulture) * int.Parse(parts[1], CultureInfo.InvariantCulture))
                .ToString(CultureInfo.InvariantCulture);
        }
        throw new InvalidOperationException($"Unexpected prompt format: {prompt}");
    }

    private sealed class MutableTimeProvider : TimeProvider
    {
        private DateTimeOffset _utcNow;

        public MutableTimeProvider(DateTimeOffset initialUtcNow) => _utcNow = initialUtcNow;

        public override DateTimeOffset GetUtcNow() => _utcNow;

        public void Advance(TimeSpan delta) => _utcNow = _utcNow.Add(delta);
    }

    private sealed class HumanChallengeWebApplicationFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            var testMasterKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

            builder.UseEnvironment(Environments.Production);
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=test_db;Username=postgres;Password=postgres",
                    ["Hangfire:UseInMemory"] = "true",
                    ["Clerk:Authority"] = "https://clerk.edge.ntc.gov.ph",
                    ["StorageEncryption:MasterEncryptionKey"] = testMasterKey,
                    ["CloudflareR2:AccountId"] = "test-account-id",
                    ["CloudflareR2:AccessKeyId"] = "test-access-key-id",
                    ["CloudflareR2:SecretAccessKey"] = "test-secret-access-key",
                    ["CloudflareR2:BucketName"] = "test-bucket",
                    ["Security:HumanChallengeMinSolveSeconds"] = "0",
                    ["Security:EdgeGuard:EnableStrikeAutoBan"] = "false"
                });
            });

            builder.ConfigureServices(services =>
            {
                var hostedServices = new List<ServiceDescriptor>();
                foreach (var descriptor in services)
                {
                    if (descriptor.ServiceType == typeof(IHostedService))
                    {
                        hostedServices.Add(descriptor);
                    }
                }
                foreach (var descriptor in hostedServices)
                {
                    services.Remove(descriptor);
                }

                var dbDescriptors = new List<ServiceDescriptor>();
                foreach (var descriptor in services)
                {
                    if (descriptor.ServiceType == typeof(DbContextOptions<ApplicationDbContext>) ||
                        descriptor.ServiceType == typeof(DbContextOptions) ||
                        descriptor.ServiceType.FullName?.Contains("EntityFrameworkCore") == true)
                    {
                        dbDescriptors.Add(descriptor);
                    }
                }
                foreach (var descriptor in dbDescriptors)
                {
                    services.Remove(descriptor);
                }

                services.AddDbContext<ApplicationDbContext>(options =>
                    options.UseInMemoryDatabase("HumanChallengeTestDb_" + Guid.NewGuid()));
            });
        }
    }
}

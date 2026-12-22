using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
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
    private static readonly Dictionary<string, string> LabelToGlyphCode = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Bell"] = "g01",
        ["Camera"] = "g02",
        ["Key"] = "g03",
        ["Umbrella"] = "g04",
        ["Sun"] = "g05",
        ["Lock"] = "g06",
        ["Heart"] = "g07",
        ["Star"] = "g08",
        ["Home"] = "g09",
        ["Anchor"] = "g10",
        ["Clock"] = "g11",
        ["Globe"] = "g12",
        ["Coffee"] = "g13",
        ["Truck"] = "g14",
        ["Compass"] = "g15",
        ["Book"] = "g16"
    };

    [Fact]
    public void Service_ShouldIssueAndVerifyValidIconSelectionOnceAndBlockReplay()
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

        challenge.ChallengeType.Should().Be("icon_select");
        challenge.Options.Should().HaveCount(6);
        challenge.Options.Select(o => o.OptionId).Distinct().Should().HaveCount(6);
        challenge.Options.Select(o => o.GlyphCode).Distinct().Should().HaveCount(6);

        var correctOptionId = FindTargetOptionId(challenge.Prompt, challenge.Options);
        var wrongOptionId = challenge.Options.First(o => o.OptionId != correctOptionId).OptionId;

        // 1. Selecting too fast (<1.5s) is rejected
        var tooFast = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, null, "198.51.100.10");
        tooFast.Succeeded.Should().BeFalse();
        tooFast.ErrorCode.Should().Be("SOLVED_TOO_FAST");

        // Advance clock past min solve delay
        clock.Advance(TimeSpan.FromSeconds(3));

        // 2. Honeypot populated is rejected
        var botHoneypot = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, "https://spam.example", "198.51.100.10");
        botHoneypot.Succeeded.Should().BeFalse();
        botHoneypot.ErrorCode.Should().Be("BOT_DETECTED");

        // 3. Different IP is rejected
        var ipMismatch = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, null, "203.0.113.99");
        ipMismatch.Succeeded.Should().BeFalse();
        ipMismatch.ErrorCode.Should().Be("CHALLENGE_CONTEXT_MISMATCH");

        // 4. Wrong icon is rejected with attemptsRemaining decremented
        var wrongAnswer = service.VerifyChallenge(challenge.ChallengeToken, wrongOptionId, null, "198.51.100.10");
        wrongAnswer.Succeeded.Should().BeFalse();
        wrongAnswer.ErrorCode.Should().Be("INCORRECT_ANSWER");
        wrongAnswer.AttemptsRemaining.Should().Be(2);

        // 5. Correct icon succeeds and returns VerificationId + signed verification token
        var valid = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, "", "198.51.100.10");
        valid.Succeeded.Should().BeTrue();
        valid.VerificationId.Should().NotBeNullOrWhiteSpace();
        valid.VerificationId!.Should().StartWith("HV-");
        valid.VerificationToken.Should().NotBeNullOrWhiteSpace();
        valid.VerifiedUntilUtc.Should().NotBeNull();

        // 6. Replaying the exact same challenge token is rejected
        var replay = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, "", "198.51.100.10");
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
        var correctOptionId = FindTargetOptionId(challenge.Prompt, challenge.Options);
        var wrongOptionIds = challenge.Options.Where(o => o.OptionId != correctOptionId).Select(o => o.OptionId).ToList();

        var fail1 = service.VerifyChallenge(challenge.ChallengeToken, wrongOptionIds[0], null, "198.51.100.30");
        fail1.Succeeded.Should().BeFalse();
        fail1.ErrorCode.Should().Be("INCORRECT_ANSWER");
        fail1.AttemptsRemaining.Should().Be(2);

        var fail2 = service.VerifyChallenge(challenge.ChallengeToken, wrongOptionIds[1], null, "198.51.100.30");
        fail2.Succeeded.Should().BeFalse();
        fail2.ErrorCode.Should().Be("INCORRECT_ANSWER");
        fail2.AttemptsRemaining.Should().Be(1);

        var fail3 = service.VerifyChallenge(challenge.ChallengeToken, wrongOptionIds[2], null, "198.51.100.30");
        fail3.Succeeded.Should().BeFalse();
        fail3.ErrorCode.Should().Be("CHALLENGE_ATTEMPTS_EXCEEDED");
        fail3.AttemptsRemaining.Should().Be(0);

        // Even submitting the right icon afterwards must be rejected because the challenge was burned
        var afterBurn = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, null, "198.51.100.30");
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
        var correctOptionId = FindTargetOptionId(challenge.Prompt, challenge.Options);

        var tampered = service.VerifyChallenge(challenge.ChallengeToken + "tamper", correctOptionId, null, "198.51.100.20");
        tampered.Succeeded.Should().BeFalse();
        tampered.ErrorCode.Should().Be("INVALID_CHALLENGE");

        clock.Advance(TimeSpan.FromMinutes(6));
        var expired = service.VerifyChallenge(challenge.ChallengeToken, correctOptionId, null, "198.51.100.20");
        expired.Succeeded.Should().BeFalse();
        expired.ErrorCode.Should().Be("CHALLENGE_EXPIRED");
    }

    [Fact]
    public async Task Endpoints_ShouldAllowAnonymousIconChallengeIssueAndVerifyWithValidation()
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
        var options = dataElem.GetProperty("options").EnumerateArray()
            .Select(el => new HumanChallengeOptionDto(
                el.GetProperty("optionId").GetString()!,
                el.GetProperty("glyphCode").GetString()!))
            .ToList();

        token.Should().NotBeNullOrWhiteSpace();
        prompt.Should().StartWith("Select the ");
        options.Should().HaveCount(6);

        // 2. Empty answer triggers FluentValidation 400
        var emptyAnswerResponse = await client.PostAsJsonAsync(
            "/api/v2/auth/human-challenge/verify",
            new VerifyHumanChallengeRequest(token, "", null));
        emptyAnswerResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // 3. Valid matching optionId passes and returns HV- verificationId
        var targetOptionId = FindTargetOptionId(prompt, options);
        var verifyResponse = await client.PostAsJsonAsync(
            "/api/v2/auth/human-challenge/verify",
            new VerifyHumanChallengeRequest(token, targetOptionId, ""));
        verifyResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        using var verifyDoc = JsonDocument.Parse(await verifyResponse.Content.ReadAsStringAsync());
        verifyDoc.RootElement.GetProperty("succeeded").GetBoolean().Should().BeTrue();
        verifyDoc.RootElement.GetProperty("data").GetProperty("verificationId").GetString()
            .Should().StartWith("HV-");
        verifyDoc.RootElement.GetProperty("data").GetProperty("verificationToken").GetString()
            .Should().NotBeNullOrWhiteSpace();
    }

    private static string FindTargetOptionId(string prompt, IReadOnlyList<HumanChallengeOptionDto> options)
    {
        // Prompt format: "Select the <Label> icon"
        var label = prompt
            .Replace("Select the ", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Replace(" icon", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Trim();
        var glyphCode = LabelToGlyphCode[label];
        return options.Single(o => string.Equals(o.GlyphCode, glyphCode, StringComparison.OrdinalIgnoreCase)).OptionId;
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

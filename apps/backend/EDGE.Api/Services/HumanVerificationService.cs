using System;
using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using Microsoft.Extensions.Configuration;

namespace EDGE.Api.Services;

public sealed record HumanChallengeIssueResult(
    string ChallengeToken,
    string Prompt,
    DateTimeOffset ExpiresAtUtc,
    int MinSolveSeconds);

public sealed record HumanChallengeVerifyResult(
    bool Succeeded,
    string? ErrorCode,
    string? Message,
    string? VerificationToken,
    DateTimeOffset? VerifiedUntilUtc);

public interface IHumanVerificationService
{
    HumanChallengeIssueResult IssueChallenge(string clientIp);
    HumanChallengeVerifyResult VerifyChallenge(string challengeToken, string answer, string? honeypot, string clientIp);
}

/// <summary>
/// Issues and verifies HMAC-SHA256 signed, one-time-use human verification challenges
/// with IP binding, honeypot detection, expiration, and minimum human solve-time checks.
/// </summary>
public sealed class HumanVerificationService : IHumanVerificationService
{
    private const int DefaultChallengeLifetimeMinutes = 5;
    private const int DefaultVerificationLifetimeMinutes = 10;
    private const double DefaultMinSolveSeconds = 1.5;

    private readonly byte[] _signingKey;
    private readonly double _minSolveSeconds;
    private readonly TimeProvider _timeProvider;
    private readonly ConcurrentDictionary<string, DateTimeOffset> _redeemedChallenges = new(StringComparer.Ordinal);
    private int _operationCounter;

    public HumanVerificationService(IConfiguration configuration, TimeProvider? timeProvider = null)
    {
        var configuredSecret = configuration["Security:HumanChallengeSecret"];
        if (!string.IsNullOrWhiteSpace(configuredSecret))
        {
            _signingKey = SHA256.HashData(Encoding.UTF8.GetBytes(configuredSecret.Trim()));
        }
        else
        {
            _signingKey = RandomNumberGenerator.GetBytes(32);
        }

        _minSolveSeconds = configuration.GetValue<double?>("Security:HumanChallengeMinSolveSeconds")
            ?? DefaultMinSolveSeconds;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public HumanChallengeIssueResult IssueChallenge(string clientIp)
    {
        var now = _timeProvider.GetUtcNow();
        var expiresAt = now.AddMinutes(DefaultChallengeLifetimeMinutes);
        var (prompt, expectedAnswer) = GenerateArithmeticPrompt();
        var challengeId = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

        var payload = new ChallengeTokenPayload(
            ChallengeId: challengeId,
            IssuedAtUnixMs: now.ToUnixTimeMilliseconds(),
            ExpiresAtUnixMs: expiresAt.ToUnixTimeMilliseconds(),
            AnswerHash: ComputeSaltedHash(challengeId, expectedAnswer),
            ClientIpHash: ComputeSaltedHash(challengeId, NormalizeIp(clientIp)));

        var token = SignPayload(payload);
        MaybePruneRedeemed(now);

        return new HumanChallengeIssueResult(
            ChallengeToken: token,
            Prompt: prompt,
            ExpiresAtUtc: expiresAt,
            MinSolveSeconds: (int)Math.Ceiling(_minSolveSeconds));
    }

    public HumanChallengeVerifyResult VerifyChallenge(
        string challengeToken,
        string answer,
        string? honeypot,
        string clientIp)
    {
        // Classic bot trap: real humans never populate the hidden honeypot input
        if (!string.IsNullOrWhiteSpace(honeypot))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "BOT_DETECTED",
                Message: "Human verification failed. Please refresh the challenge and try again.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        if (!TryValidateAndReadPayload(challengeToken, out var payload) || payload == null)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "INVALID_CHALLENGE",
                Message: "Verification challenge is invalid. Please request a new challenge.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var now = _timeProvider.GetUtcNow();
        var nowUnixMs = now.ToUnixTimeMilliseconds();

        if (nowUnixMs > payload.ExpiresAtUnixMs)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_EXPIRED",
                Message: "Verification challenge expired. Please solve a fresh challenge.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var expectedIpHash = ComputeSaltedHash(payload.ChallengeId, NormalizeIp(clientIp));
        if (!FixedTimeEquals(expectedIpHash, payload.ClientIpHash))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_CONTEXT_MISMATCH",
                Message: "Verification session changed. Please refresh the challenge and try again.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var elapsedSeconds = (nowUnixMs - payload.IssuedAtUnixMs) / 1000.0;
        if (_minSolveSeconds > 0 && elapsedSeconds < _minSolveSeconds)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "SOLVED_TOO_FAST",
                Message: "Please take a moment to complete the human check and try again.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var normalizedAnswer = (answer ?? string.Empty).Trim();
        var actualAnswerHash = ComputeSaltedHash(payload.ChallengeId, normalizedAnswer);
        if (!FixedTimeEquals(actualAnswerHash, payload.AnswerHash))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "INCORRECT_ANSWER",
                Message: "Incorrect answer. Please check the math and try again.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var challengeExpiry = DateTimeOffset.FromUnixTimeMilliseconds(payload.ExpiresAtUnixMs);
        if (!_redeemedChallenges.TryAdd(payload.ChallengeId, challengeExpiry))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_ALREADY_USED",
                Message: "This challenge was already used. Please refresh for a new one.",
                VerificationToken: null,
                VerifiedUntilUtc: null);
        }

        var verifiedUntil = now.AddMinutes(DefaultVerificationLifetimeMinutes);
        var verificationPayload = new VerificationReceiptPayload(
            ReceiptId: Convert.ToHexString(RandomNumberGenerator.GetBytes(16)),
            VerifiedAtUnixMs: nowUnixMs,
            ExpiresAtUnixMs: verifiedUntil.ToUnixTimeMilliseconds(),
            ClientIpHash: expectedIpHash);

        var verificationToken = SignPayload(verificationPayload);
        MaybePruneRedeemed(now);

        return new HumanChallengeVerifyResult(
            Succeeded: true,
            ErrorCode: null,
            Message: "Human verification passed.",
            VerificationToken: verificationToken,
            VerifiedUntilUtc: verifiedUntil);
    }

    private static (string Prompt, string Answer) GenerateArithmeticPrompt()
    {
        var mode = RandomNumberGenerator.GetInt32(0, 3);
        if (mode == 0)
        {
            var a = RandomNumberGenerator.GetInt32(3, 20);
            var b = RandomNumberGenerator.GetInt32(2, 16);
            return ($"{a} + {b} = ?", (a + b).ToString(CultureInfo.InvariantCulture));
        }

        if (mode == 1)
        {
            var a = RandomNumberGenerator.GetInt32(12, 30);
            var b = RandomNumberGenerator.GetInt32(2, a - 1);
            return ($"{a} - {b} = ?", (a - b).ToString(CultureInfo.InvariantCulture));
        }

        var x = RandomNumberGenerator.GetInt32(2, 10);
        var y = RandomNumberGenerator.GetInt32(2, 6);
        return ($"{x} × {y} = ?", (x * y).ToString(CultureInfo.InvariantCulture));
    }

    private string SignPayload<T>(T payload)
    {
        var json = JsonSerializer.Serialize(payload);
        var payloadBytes = Encoding.UTF8.GetBytes(json);
        var encodedPayload = Base64UrlEncode(payloadBytes);
        var signature = ComputeHmac(encodedPayload);
        return $"{encodedPayload}.{signature}";
    }

    private bool TryValidateAndReadPayload(string token, out ChallengeTokenPayload? payload)
    {
        payload = null;
        if (string.IsNullOrWhiteSpace(token))
        {
            return false;
        }

        var parts = token.Trim().Split('.');
        if (parts.Length != 2)
        {
            return false;
        }

        var expectedSignature = ComputeHmac(parts[0]);
        if (!FixedTimeEquals(expectedSignature, parts[1]))
        {
            return false;
        }

        try
        {
            var jsonBytes = Base64UrlDecode(parts[0]);
            payload = JsonSerializer.Deserialize<ChallengeTokenPayload>(jsonBytes);
            return payload != null && !string.IsNullOrWhiteSpace(payload.ChallengeId);
        }
        catch
        {
            return false;
        }
    }

    private string ComputeHmac(string value)
    {
        using var hmac = new HMACSHA256(_signingKey);
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(value));
        return Base64UrlEncode(hash);
    }

    private string ComputeSaltedHash(string salt, string value)
    {
        using var hmac = new HMACSHA256(_signingKey);
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes($"{salt}:{value}"));
        return Convert.ToHexString(hash);
    }

    private void MaybePruneRedeemed(DateTimeOffset now)
    {
        if (Interlocked.Increment(ref _operationCounter) % 256 != 0)
        {
            return;
        }

        foreach (var entry in _redeemedChallenges)
        {
            if (entry.Value <= now)
            {
                _redeemedChallenges.TryRemove(entry.Key, out _);
            }
        }
    }

    private static string NormalizeIp(string? ip) =>
        string.IsNullOrWhiteSpace(ip) ? "unknown" : ip.Trim().ToLowerInvariant();

    private static bool FixedTimeEquals(string left, string right)
    {
        var leftBytes = Encoding.UTF8.GetBytes(left);
        var rightBytes = Encoding.UTF8.GetBytes(right);
        return leftBytes.Length == rightBytes.Length &&
               CryptographicOperations.FixedTimeEquals(leftBytes, rightBytes);
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

    private static byte[] Base64UrlDecode(string input)
    {
        var padded = input.Replace('-', '+').Replace('_', '/');
        var mod = padded.Length % 4;
        if (mod == 2) padded += "==";
        else if (mod == 3) padded += "=";
        return Convert.FromBase64String(padded);
    }

    private sealed record ChallengeTokenPayload(
        string ChallengeId,
        long IssuedAtUnixMs,
        long ExpiresAtUnixMs,
        string AnswerHash,
        string ClientIpHash);

    private sealed record VerificationReceiptPayload(
        string ReceiptId,
        long VerifiedAtUnixMs,
        long ExpiresAtUnixMs,
        string ClientIpHash);
}

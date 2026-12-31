using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using Microsoft.Extensions.Configuration;

namespace EDGE.Api.Services;

public sealed record HumanChallengeOptionDto(
    string OptionId,
    string GlyphCode);

public sealed record HumanChallengeIssueResult(
    string ChallengeToken,
    string ChallengeType,
    string Prompt,
    IReadOnlyList<HumanChallengeOptionDto> Options,
    DateTimeOffset ExpiresAtUtc,
    int MinSolveSeconds,
    int MaxAttempts);

public sealed record HumanChallengeVerifyResult(
    bool Succeeded,
    string? ErrorCode,
    string? Message,
    string? VerificationId,
    string? VerificationToken,
    DateTimeOffset? VerifiedUntilUtc,
    int? AttemptsRemaining = null);

public interface IHumanVerificationService
{
    HumanChallengeIssueResult IssueChallenge(string clientIp);
    HumanChallengeVerifyResult VerifyChallenge(string challengeToken, string answer, string? honeypot, string clientIp);
}

/// <summary>
/// Issues and verifies HMAC-SHA256 signed, one-time-use visual icon-selection human verification challenges
/// with opaque option IDs, IP binding, honeypot detection, expiration, per-challenge retry limits,
/// and minimum human solve-time checks.
/// </summary>
public sealed class HumanVerificationService : IHumanVerificationService
{
    private const int DefaultChallengeLifetimeMinutes = 5;
    private const int DefaultVerificationLifetimeMinutes = 10;
    private const double DefaultMinSolveSeconds = 1.5;
    private const int DefaultMaxAttemptsPerChallenge = 3;
    private const int OptionCount = 6;

    private static readonly (string GlyphCode, string Label)[] IconCatalog =
    {
        ("g01", "Bell"),
        ("g02", "Camera"),
        ("g03", "Key"),
        ("g04", "Umbrella"),
        ("g05", "Sun"),
        ("g06", "Lock"),
        ("g07", "Heart"),
        ("g08", "Star"),
        ("g09", "Home"),
        ("g10", "Anchor"),
        ("g11", "Clock"),
        ("g12", "Globe"),
        ("g13", "Coffee"),
        ("g14", "Truck"),
        ("g15", "Compass"),
        ("g16", "Book")
    };

    private readonly byte[] _signingKey;
    private readonly double _minSolveSeconds;
    private readonly int _maxAttempts;
    private readonly TimeProvider _timeProvider;
    private readonly ConcurrentDictionary<string, DateTimeOffset> _redeemedChallenges = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, AttemptState> _failedAttempts = new(StringComparer.Ordinal);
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
        _maxAttempts = Math.Max(1, configuration.GetValue<int?>("Security:HumanChallengeMaxAttempts")
            ?? DefaultMaxAttemptsPerChallenge);
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public HumanChallengeIssueResult IssueChallenge(string clientIp)
    {
        var now = _timeProvider.GetUtcNow();
        var expiresAt = now.AddMinutes(DefaultChallengeLifetimeMinutes);
        var (prompt, options, expectedOptionId) = GenerateIconChallenge();
        var challengeId = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

        var payload = new ChallengeTokenPayload(
            ChallengeId: challengeId,
            IssuedAtUnixMs: now.ToUnixTimeMilliseconds(),
            ExpiresAtUnixMs: expiresAt.ToUnixTimeMilliseconds(),
            AnswerHash: ComputeSaltedHash(challengeId, expectedOptionId),
            ClientIpHash: ComputeSaltedHash(challengeId, NormalizeIp(clientIp)));

        var token = SignPayload(payload);
        MaybePruneTrackingState(now);

        return new HumanChallengeIssueResult(
            ChallengeToken: token,
            ChallengeType: "icon_select",
            Prompt: prompt,
            Options: options,
            ExpiresAtUtc: expiresAt,
            MinSolveSeconds: (int)Math.Ceiling(_minSolveSeconds),
            MaxAttempts: _maxAttempts);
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
                Message: "Human verification failed. Please refresh the check and try again.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        if (!TryValidateAndReadPayload(challengeToken, out var payload) || payload == null)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "INVALID_CHALLENGE",
                Message: "Verification challenge is invalid. Loading a new check.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        var now = _timeProvider.GetUtcNow();
        var nowUnixMs = now.ToUnixTimeMilliseconds();
        var challengeExpiry = DateTimeOffset.FromUnixTimeMilliseconds(payload.ExpiresAtUnixMs);

        if (nowUnixMs > payload.ExpiresAtUnixMs)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_EXPIRED",
                Message: "Verification challenge expired. Loading a new check.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        if (_redeemedChallenges.ContainsKey(payload.ChallengeId))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_ALREADY_USED",
                Message: "This challenge is no longer active. Please use the new check.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        var expectedIpHash = ComputeSaltedHash(payload.ChallengeId, NormalizeIp(clientIp));
        if (!FixedTimeEquals(expectedIpHash, payload.ClientIpHash))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_CONTEXT_MISMATCH",
                Message: "Verification session changed. Loading a new check.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        var elapsedSeconds = (nowUnixMs - payload.IssuedAtUnixMs) / 1000.0;
        if (_minSolveSeconds > 0 && elapsedSeconds < _minSolveSeconds)
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "SOLVED_TOO_FAST",
                Message: "Please wait a moment and tap the matching icon again.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: GetAttemptsRemaining(payload.ChallengeId));
        }

        var normalizedAnswer = (answer ?? string.Empty).Trim();
        var actualAnswerHash = ComputeSaltedHash(payload.ChallengeId, normalizedAnswer);
        if (!FixedTimeEquals(actualAnswerHash, payload.AnswerHash))
        {
            var failures = IncrementFailedAttempts(payload.ChallengeId, challengeExpiry);
            var remaining = Math.Max(0, _maxAttempts - failures);

            if (remaining <= 0)
            {
                // Burn the challenge permanently so a caller cannot brute-force retry the same prompt
                _redeemedChallenges.TryAdd(payload.ChallengeId, challengeExpiry);
                _failedAttempts.TryRemove(payload.ChallengeId, out _);

                return new HumanChallengeVerifyResult(
                    Succeeded: false,
                    ErrorCode: "CHALLENGE_ATTEMPTS_EXCEEDED",
                    Message: "Too many incorrect selections. Loading a new check.",
                    VerificationId: null,
                    VerificationToken: null,
                    VerifiedUntilUtc: null,
                    AttemptsRemaining: 0);
            }

            var attemptWord = remaining == 1 ? "attempt" : "attempts";
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "INCORRECT_ANSWER",
                Message: $"Wrong icon selected. {remaining} {attemptWord} left.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: remaining);
        }

        if (!_redeemedChallenges.TryAdd(payload.ChallengeId, challengeExpiry))
        {
            return new HumanChallengeVerifyResult(
                Succeeded: false,
                ErrorCode: "CHALLENGE_ALREADY_USED",
                Message: "This challenge was already used. Loading a new check.",
                VerificationId: null,
                VerificationToken: null,
                VerifiedUntilUtc: null,
                AttemptsRemaining: 0);
        }

        _failedAttempts.TryRemove(payload.ChallengeId, out _);

        var receiptId = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        var verificationId = $"HV-{receiptId[..6]}";
        var verifiedUntil = now.AddMinutes(DefaultVerificationLifetimeMinutes);
        var verificationPayload = new VerificationReceiptPayload(
            ReceiptId: receiptId,
            VerificationId: verificationId,
            VerifiedAtUnixMs: nowUnixMs,
            ExpiresAtUnixMs: verifiedUntil.ToUnixTimeMilliseconds(),
            ClientIpHash: expectedIpHash);

        var verificationToken = SignPayload(verificationPayload);
        MaybePruneTrackingState(now);

        return new HumanChallengeVerifyResult(
            Succeeded: true,
            ErrorCode: null,
            Message: "Human verification passed.",
            VerificationId: verificationId,
            VerificationToken: verificationToken,
            VerifiedUntilUtc: verifiedUntil,
            AttemptsRemaining: null);
    }

    private int IncrementFailedAttempts(string challengeId, DateTimeOffset expiresAt)
    {
        var state = _failedAttempts.AddOrUpdate(
            challengeId,
            _ => new AttemptState { Count = 1, ExpiresAt = expiresAt },
            (_, existing) =>
            {
                lock (existing)
                {
                    existing.Count += 1;
                    return existing;
                }
            });

        lock (state)
        {
            return state.Count;
        }
    }

    private int GetAttemptsRemaining(string challengeId)
    {
        if (_failedAttempts.TryGetValue(challengeId, out var state))
        {
            lock (state)
            {
                return Math.Max(0, _maxAttempts - state.Count);
            }
        }

        return _maxAttempts;
    }

    private static (string Prompt, IReadOnlyList<HumanChallengeOptionDto> Options, string ExpectedOptionId) GenerateIconChallenge()
    {
        var pool = IconCatalog.ToList();
        Shuffle(pool);

        var selected = pool.Take(OptionCount).ToList();
        var targetIndex = RandomNumberGenerator.GetInt32(0, selected.Count);
        var target = selected[targetIndex];

        var options = new List<HumanChallengeOptionDto>(selected.Count);
        var expectedOptionId = string.Empty;

        for (var i = 0; i < selected.Count; i++)
        {
            var optionId = Convert.ToHexString(RandomNumberGenerator.GetBytes(4));
            options.Add(new HumanChallengeOptionDto(optionId, selected[i].GlyphCode));
            if (i == targetIndex)
            {
                expectedOptionId = optionId;
            }
        }

        return ($"Select the {target.Label} icon", options, expectedOptionId);
    }

    private static void Shuffle<T>(IList<T> items)
    {
        for (var i = items.Count - 1; i > 0; i--)
        {
            var swapIndex = RandomNumberGenerator.GetInt32(0, i + 1);
            (items[i], items[swapIndex]) = (items[swapIndex], items[i]);
        }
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

    private void MaybePruneTrackingState(DateTimeOffset now)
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

        foreach (var entry in _failedAttempts)
        {
            if (entry.Value.ExpiresAt <= now)
            {
                _failedAttempts.TryRemove(entry.Key, out _);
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

    private sealed class AttemptState
    {
        public int Count { get; set; }
        public DateTimeOffset ExpiresAt { get; set; }
    }

    private sealed record ChallengeTokenPayload(
        string ChallengeId,
        long IssuedAtUnixMs,
        long ExpiresAtUnixMs,
        string AnswerHash,
        string ClientIpHash);

    private sealed record VerificationReceiptPayload(
        string ReceiptId,
        string VerificationId,
        long VerifiedAtUnixMs,
        long ExpiresAtUnixMs,
        string ClientIpHash);
}

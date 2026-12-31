using System;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Caching.Memory;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Services;

public class MemoryEmailChangeCodeStore : IEmailChangeCodeStore
{
    private const int MaxAttempts = 5;
    private readonly IMemoryCache _cache;

    private sealed class StoredCodeEntry
    {
        public string CodeHash { get; init; } = string.Empty;
        public DateTime ExpiresAtUtc { get; init; }
        public int FailedAttempts { get; set; }
    }

    public MemoryEmailChangeCodeStore(IMemoryCache cache)
    {
        _cache = cache;
    }

    public void StoreCode(Guid userId, string normalizedNewEmail, string code, TimeSpan ttl)
    {
        var key = BuildKey(userId, normalizedNewEmail);
        var entry = new StoredCodeEntry
        {
            CodeHash = ComputeHash(code.Trim()),
            ExpiresAtUtc = DateTime.UtcNow.Add(ttl),
            FailedAttempts = 0
        };

        _cache.Set(key, entry, ttl);
    }

    public EmailChangeCodeVerificationResult VerifyAndConsume(Guid userId, string normalizedNewEmail, string code)
    {
        var key = BuildKey(userId, normalizedNewEmail);
        if (!_cache.TryGetValue<StoredCodeEntry>(key, out var entry) || entry == null)
        {
            return new EmailChangeCodeVerificationResult(false, "Verification code has expired or was not requested. Please request a new code.");
        }

        if (DateTime.UtcNow > entry.ExpiresAtUtc)
        {
            _cache.Remove(key);
            return new EmailChangeCodeVerificationResult(false, "Verification code has expired. Please request a new code.");
        }

        var candidateHash = ComputeHash(code.Trim());
        var expectedBytes = Encoding.UTF8.GetBytes(entry.CodeHash);
        var candidateBytes = Encoding.UTF8.GetBytes(candidateHash);

        if (expectedBytes.Length != candidateBytes.Length || !CryptographicOperations.FixedTimeEquals(expectedBytes, candidateBytes))
        {
            entry.FailedAttempts++;
            if (entry.FailedAttempts >= MaxAttempts)
            {
                _cache.Remove(key);
                return new EmailChangeCodeVerificationResult(false, "Too many incorrect verification attempts. Please request a new code.");
            }
            return new EmailChangeCodeVerificationResult(false, "Invalid verification code. Please check the code sent to your new email.");
        }

        _cache.Remove(key);
        return new EmailChangeCodeVerificationResult(true);
    }

    private static string BuildKey(Guid userId, string normalizedNewEmail) =>
        $"edge:email-change-code:{userId:N}:{normalizedNewEmail.Trim().ToLowerInvariant()}";

    private static string ComputeHash(string value)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(value));
        return Convert.ToHexString(bytes);
    }
}

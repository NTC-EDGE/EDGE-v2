using System;

namespace EDGE.Application.Common.Interfaces;

public sealed record EmailChangeCodeVerificationResult(bool Succeeded, string? ErrorMessage = null);

public interface IEmailChangeCodeStore
{
    void StoreCode(Guid userId, string normalizedNewEmail, string code, TimeSpan ttl);
    EmailChangeCodeVerificationResult VerifyAndConsume(Guid userId, string normalizedNewEmail, string code);
}

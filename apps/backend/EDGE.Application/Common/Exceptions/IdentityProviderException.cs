using System;

namespace EDGE.Application.Common.Exceptions;

/// <summary>
/// Represents an external identity provider failure whose technical details
/// are logged server-side for developers while exposing only a confidential,
/// user-readable <see cref="UserMessage"/> to API clients.
/// </summary>
public class IdentityProviderException : Exception
{
    public string UserMessage { get; }
    public string? ErrorCode { get; }
    public bool IsTransient { get; }

    public IdentityProviderException(
        string userMessage,
        string? technicalMessage = null,
        string? errorCode = null,
        bool isTransient = false,
        Exception? innerException = null)
        : base(string.IsNullOrWhiteSpace(technicalMessage) ? userMessage : technicalMessage, innerException)
    {
        UserMessage = string.IsNullOrWhiteSpace(userMessage)
            ? "Unable to complete the account request right now. Please try again later."
            : userMessage.Trim();
        ErrorCode = errorCode;
        IsTransient = isTransient;
    }
}

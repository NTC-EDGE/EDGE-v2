using System;
using System.Collections.Generic;
using System.Net;
using EDGE.Application.Common.Exceptions;

namespace EDGE.Api.Middleware.Strategies;

public class IdentityProviderExceptionStrategy : IExceptionStrategy
{
    public bool CanHandle(Exception exception) =>
        exception is IdentityProviderException;

    public (HttpStatusCode StatusCode, string Message, Dictionary<string, string[]>? Errors) Handle(Exception exception)
    {
        var idpEx = (IdentityProviderException)exception;
        var statusCode = idpEx.IsTransient
            ? HttpStatusCode.ServiceUnavailable
            : HttpStatusCode.BadRequest;

        var safeMessage = ErrorMessageSanitizer.SanitizeForClient(
            idpEx.UserMessage,
            "Unable to complete the account request right now. Please try again later.");

        return (statusCode, safeMessage, null);
    }
}

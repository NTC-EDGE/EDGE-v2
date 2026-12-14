using System;
using System.Collections.Generic;
using System.Net;

namespace EDGE.Api.Middleware.Strategies;

public class ArgumentExceptionStrategy : IExceptionStrategy
{
    public bool CanHandle(Exception exception) =>
        exception is ArgumentException;

    public (HttpStatusCode StatusCode, string Message, Dictionary<string, string[]>? Errors) Handle(Exception exception)
    {
        if (exception is ArgumentNullException)
        {
            return (
                HttpStatusCode.BadRequest,
                "A required input field is missing. Please review your entries and try again.",
                null);
        }

        var safeMessage = ErrorMessageSanitizer.SanitizeForClient(
            exception.Message,
            "One or more input values are invalid. Please review your entries and try again.");

        return (HttpStatusCode.BadRequest, safeMessage, null);
    }
}

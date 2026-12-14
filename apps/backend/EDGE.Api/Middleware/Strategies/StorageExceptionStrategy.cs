using System;
using System.Collections.Generic;
using System.Net;
using EDGE.Application.Common.Exceptions;

namespace EDGE.Api.Middleware.Strategies;

public class StorageExceptionStrategy : IExceptionStrategy
{
    public bool CanHandle(Exception exception) =>
        exception is StorageException;

    public (HttpStatusCode StatusCode, string Message, Dictionary<string, string[]>? Errors) Handle(Exception exception)
    {
        var safeMessage = ErrorMessageSanitizer.SanitizeForClient(
            exception.Message,
            "A file storage error occurred while processing your request. Please try again later.");

        return (HttpStatusCode.InternalServerError, safeMessage, null);
    }
}

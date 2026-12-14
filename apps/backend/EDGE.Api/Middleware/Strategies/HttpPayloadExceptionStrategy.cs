using System;
using System.Collections.Generic;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Http;

namespace EDGE.Api.Middleware.Strategies;

public class HttpPayloadExceptionStrategy : IExceptionStrategy
{
    public bool CanHandle(Exception exception) =>
        exception is BadHttpRequestException || exception is JsonException;

    public (HttpStatusCode StatusCode, string Message, Dictionary<string, string[]>? Errors) Handle(Exception exception)
    {
        if (exception is BadHttpRequestException)
        {
            return (
                HttpStatusCode.BadRequest,
                "Invalid request payload. Please verify your inputs and try again.",
                null);
        }

        return (
            HttpStatusCode.BadRequest,
            "Invalid request format. Please ensure your submitted data is valid and try again.",
            null);
    }
}

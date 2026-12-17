using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace EDGE.Infrastructure.Services;

public class ClerkUserService : IClerkUserService
{
    private static readonly JsonSerializerOptions RequestSerializerOptions = new()
    {
        PropertyNamingPolicy = null,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private static readonly JsonSerializerOptions ResponseSerializerOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly HttpClient _httpClient;
    private readonly ILogger<ClerkUserService> _logger;

    public ClerkUserService(HttpClient httpClient, ILogger<ClerkUserService> logger)
    {
        _httpClient = httpClient ?? throw new ArgumentNullException(nameof(httpClient));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    private sealed record ClerkApiErrorDetail([property: JsonPropertyName("message")] string Message,
                                               [property: JsonPropertyName("long_message")] string? LongMessage,
                                               [property: JsonPropertyName("code")] string? Code,
                                               [property: JsonPropertyName("meta")] JsonElement? Meta = null);

    private sealed record ClerkApiErrorResponse([property: JsonPropertyName("errors")] List<ClerkApiErrorDetail>? Errors,
                                                [property: JsonPropertyName("clerk_trace_id")] string? TraceId);

    public async Task<ClerkUserResponse> CreateUserAsync(CreateClerkUserPayload payload)
    {
        var effectiveUsername = !string.IsNullOrWhiteSpace(payload.Username)
            ? payload.Username.Trim()
            : GenerateSafeFallbackUsername(payload.FirstName, payload.LastName, payload.EmailAddress);

        HttpResponseMessage response = null!;
        string responseBody = string.Empty;
        const int maxUsernameRetries = 2;

        for (var attempt = 0; attempt <= maxUsernameRetries; attempt++)
        {
            var requestObject = new
            {
                email_address = new[] { payload.EmailAddress },
                username = effectiveUsername,
                password = payload.Password,
                first_name = payload.FirstName,
                last_name = payload.LastName,
                public_metadata = payload.PublicMetadata,
                private_metadata = payload.PrivateMetadata,
                skip_password_checks = true
            };

            string jsonPayload = JsonSerializer.Serialize(requestObject, RequestSerializerOptions);
            using var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

            try
            {
                response = await _httpClient.PostAsync("users", content);
                responseBody = await response.Content.ReadAsStringAsync();
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _logger.LogError(ex, "Network/timeout error calling identity provider to create user {Email}.", payload.EmailAddress);
                throw new IdentityProviderException(
                    "Unable to reach the authentication service right now. Please try again in a moment.",
                    $"Clerk create user transport error: {ex.Message}",
                    "provider_unreachable",
                    isTransient: true);
            }

            if (response.IsSuccessStatusCode)
            {
                break;
            }

            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);

            // If Clerk rejected username due to a collision, regenerate a fresh random suffix and retry
            if (attempt < maxUsernameRetries && IsClerkUsernameCollisionError(errorDetails, responseBody))
            {
                var nextUsername = GenerateSafeFallbackUsername(payload.FirstName, payload.LastName, payload.EmailAddress);
                _logger.LogWarning(
                    "Clerk username '{Username}' collided for {Email} (attempt {Attempt}). Retrying with '{NextUsername}'.",
                    effectiveUsername, payload.EmailAddress, attempt + 1, nextUsername);
                effectiveUsername = nextUsername;
                continue;
            }

            // If Clerk rejected username specifically (e.g. username is disabled on this Clerk instance), retry without username
            if (IsClerkUnknownUsernameParameterError(errorDetails, responseBody))
            {
                var fallbackRequestObject = new
                {
                    email_address = new[] { payload.EmailAddress },
                    password = payload.Password,
                    first_name = payload.FirstName,
                    last_name = payload.LastName,
                    public_metadata = payload.PublicMetadata,
                    private_metadata = payload.PrivateMetadata,
                    skip_password_checks = true
                };

                string fallbackJson = JsonSerializer.Serialize(fallbackRequestObject, RequestSerializerOptions);
                using var fallbackContent = new StringContent(fallbackJson, Encoding.UTF8, "application/json");
                try
                {
                    response = await _httpClient.PostAsync("users", fallbackContent);
                    responseBody = await response.Content.ReadAsStringAsync();
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    _logger.LogError(ex, "Network/timeout error on identity provider fallback create user {Email}.", payload.EmailAddress);
                    throw new IdentityProviderException(
                        "Unable to reach the authentication service right now. Please try again in a moment.",
                        $"Clerk create user fallback transport error: {ex.Message}",
                        "provider_unreachable",
                        isTransient: true);
                }

                if (!response.IsSuccessStatusCode)
                {
                    errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
                    _logger.LogError("Clerk create user retry failed for {Email}. Status: {Status} Error: {Error} RawBody: {Body}",
                        payload.EmailAddress, response.StatusCode, errorDetails, responseBody);

                    throw BuildIdentityProviderException(
                        "create user",
                        responseBody,
                        response.StatusCode,
                        errorDetails,
                        "Unable to create the user account right now. Please try again later.");
                }

                break;
            }

            _logger.LogError("Clerk create user failed for {Email}. Status: {Status} Error: {Error} RawBody: {Body}",
                payload.EmailAddress, response.StatusCode, errorDetails, responseBody);

            throw BuildIdentityProviderException(
                "create user",
                responseBody,
                response.StatusCode,
                errorDetails,
                "Unable to create the user account right now. Please try again later.");
        }

        var userResponse = JsonSerializer.Deserialize<ClerkUserResponse>(responseBody, ResponseSerializerOptions);
        if (userResponse == null)
        {
            _logger.LogError("Failed to deserialize Clerk user response. Status: {Status} Body: {Body}",
                response.StatusCode, responseBody);
            throw new IdentityProviderException(
                "Unable to create the user account right now. Please try again later.",
                $"Failed to deserialize Clerk user response. Status: {(int)response.StatusCode} {response.StatusCode}.",
                "deserialization_failed",
                isTransient: true);
        }

        _logger.LogInformation("Clerk user creation successful for user Id: {UserId}", userResponse.Id);
        return userResponse;
    }

    public async Task<bool> DeleteUserAsync(string userId)
    {
        if (string.IsNullOrWhiteSpace(userId))
        {
            return false;
        }

        try
        {
            var response = await _httpClient.DeleteAsync($"users/{Uri.EscapeDataString(userId.Trim())}");
            if (response.IsSuccessStatusCode || response.StatusCode == HttpStatusCode.NotFound)
            {
                _logger.LogInformation("Clerk rollback/delete succeeded for user {UserId} (Status: {Status}).", userId, response.StatusCode);
                return true;
            }

            var body = await response.Content.ReadAsStringAsync();
            _logger.LogWarning("Clerk delete user failed for {UserId}. Status: {Status} Body: {Body}", userId, response.StatusCode, body);
            return false;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Exception while deleting Clerk user {UserId} during rollback.", userId);
            return false;
        }
    }

    private bool IsClerkUsernameCollisionError(string errorDetails, string responseBody)
    {
        var parsed = TryParseError(responseBody);
        if (parsed?.Errors != null)
        {
            foreach (var err in parsed.Errors)
            {
                var paramName = ExtractMetaParamName(err.Meta);
                var code = err.Code ?? string.Empty;
                var msg = $"{err.Message} {err.LongMessage}";
                var isCollision = code.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase) ||
                                  code.Contains("form_identifier_not_unique", StringComparison.OrdinalIgnoreCase) ||
                                  msg.Contains("already taken", StringComparison.OrdinalIgnoreCase) ||
                                  msg.Contains("already exists", StringComparison.OrdinalIgnoreCase);

                if (isCollision &&
                    (string.Equals(paramName, "username", StringComparison.OrdinalIgnoreCase) ||
                     msg.Contains("username", StringComparison.OrdinalIgnoreCase)))
                {
                    return true;
                }
            }
        }

        var combined = $"{errorDetails} {responseBody}";
        return combined.Contains("username", StringComparison.OrdinalIgnoreCase) &&
               (combined.Contains("already taken", StringComparison.OrdinalIgnoreCase) ||
                combined.Contains("already exists", StringComparison.OrdinalIgnoreCase) ||
                combined.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase));
    }

    private static string? ExtractMetaParamName(JsonElement? meta)
    {
        if (!meta.HasValue || meta.Value.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (meta.Value.TryGetProperty("param_name", out var paramProp) && paramProp.ValueKind == JsonValueKind.String)
        {
            return paramProp.GetString();
        }

        return null;
    }

    /// <summary>
    /// Evaluates whether a Clerk API error specifically indicates that the optional <c>username</c>
    /// parameter was rejected because usernames are disabled or not allowed on the target Clerk instance.
    /// Does not trigger for unrelated parameter errors (e.g., invalid email or password).
    /// </summary>
    internal bool IsClerkUnknownUsernameParameterError(string errorDetails, string responseBody)
    {
        var parsed = TryParseError(responseBody);
        if (parsed?.Errors != null)
        {
            foreach (var err in parsed.Errors)
            {
                var paramName = ExtractMetaParamName(err.Meta);
                var code = err.Code ?? string.Empty;
                var msg = $"{err.Message} {err.LongMessage}";
                var isUnknownParam =
                    code.Contains("form_param_unknown", StringComparison.OrdinalIgnoreCase) ||
                    code.Contains("form_param_not_allowed", StringComparison.OrdinalIgnoreCase) ||
                    code.Contains("param_unknown", StringComparison.OrdinalIgnoreCase) ||
                    code.Contains("param_not_allowed", StringComparison.OrdinalIgnoreCase) ||
                    msg.Contains("unrecognized", StringComparison.OrdinalIgnoreCase) ||
                    msg.Contains("unknown parameter", StringComparison.OrdinalIgnoreCase) ||
                    msg.Contains("unexpected parameter", StringComparison.OrdinalIgnoreCase) ||
                    msg.Contains("not allowed", StringComparison.OrdinalIgnoreCase) ||
                    msg.Contains("unknown attribute", StringComparison.OrdinalIgnoreCase);

                if (isUnknownParam &&
                    (string.Equals(paramName, "username", StringComparison.OrdinalIgnoreCase) ||
                     msg.Contains("username", StringComparison.OrdinalIgnoreCase)))
                {
                    return true;
                }
            }
        }

        var combined = $"{errorDetails} {responseBody}";
        if (string.IsNullOrWhiteSpace(combined))
        {
            return false;
        }

        var mentionsUsername = combined.Contains("username", StringComparison.OrdinalIgnoreCase);
        if (!mentionsUsername)
        {
            return false;
        }

        var hasCode = combined.Contains("form_param_unknown", StringComparison.OrdinalIgnoreCase) ||
                      combined.Contains("form_param_not_allowed", StringComparison.OrdinalIgnoreCase) ||
                      combined.Contains("param_unknown", StringComparison.OrdinalIgnoreCase) ||
                      combined.Contains("param_not_allowed", StringComparison.OrdinalIgnoreCase);

        var hasMessagePattern = combined.Contains("unrecognized", StringComparison.OrdinalIgnoreCase) ||
                                combined.Contains("unknown parameter", StringComparison.OrdinalIgnoreCase) ||
                                combined.Contains("unexpected parameter", StringComparison.OrdinalIgnoreCase) ||
                                combined.Contains("not allowed", StringComparison.OrdinalIgnoreCase) ||
                                combined.Contains("unknown attribute", StringComparison.OrdinalIgnoreCase);

        return hasCode || hasMessagePattern;
    }

    /// <summary>
    /// Generates a safe, Clerk-compliant, collision-resistant username derived from user names or email.
    /// Ensures username length is between 4 and 64 characters, containing only alphanumeric characters and underscores.
    /// <para>
    /// <strong>Parity Requirement:</strong> Any modifications to this logic (sanitization, boundary constraints,
    /// suffix format) MUST be mirrored in the TypeScript implementation at:
    /// <c>packages/api/src/utils/usernameUtils.ts</c> (<c>generateSafeUsername</c>).
    /// </para>
    /// </summary>
    public static string GenerateSafeFallbackUsername(string? firstName, string? lastName, string? email)
    {
        var cleanFirst = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(firstName);
        var cleanLast = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(lastName);

        string baseName;
        if (!string.IsNullOrWhiteSpace(cleanFirst) && !string.IsNullOrWhiteSpace(cleanLast))
        {
            baseName = $"{cleanFirst}_{cleanLast}";
        }
        else if (!string.IsNullOrWhiteSpace(cleanFirst))
        {
            baseName = cleanFirst;
        }
        else if (!string.IsNullOrWhiteSpace(cleanLast))
        {
            baseName = cleanLast;
        }
        else if (!string.IsNullOrWhiteSpace(email))
        {
            var emailPrefix = email.Split('@')[0];
            baseName = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(emailPrefix);
        }
        else
        {
            baseName = "user";
        }

        if (string.IsNullOrWhiteSpace(baseName))
        {
            baseName = "user";
        }
        else if (baseName.Length < 3)
        {
            baseName = $"{baseName}user";
        }
        else if (baseName.Length > 57)
        {
            baseName = baseName[..57];
        }

        var randomSuffix = Guid.NewGuid().ToString("N")[..6];
        var username = $"{baseName}_{randomSuffix}";

        if (username.Length < 4)
        {
            username = $"user_{randomSuffix}";
        }

        return username;
    }

    public async Task<List<ClerkUserResponse>> GetUsersByEmailAsync(string email)
    {
        var escapedEmail = Uri.EscapeDataString(email.Trim());
        HttpResponseMessage response;
        string responseBody;
        try
        {
            response = await _httpClient.GetAsync($"users?email_address={escapedEmail}");
            responseBody = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                response = await _httpClient.GetAsync($"users?query={escapedEmail}");
                responseBody = await response.Content.ReadAsStringAsync();
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogError(ex, "Network/timeout error calling identity provider to look up email {Email}.", email);
            throw new IdentityProviderException(
                "Unable to reach the authentication service right now. Please try again in a moment.",
                $"Clerk get users by email transport error: {ex.Message}",
                "provider_unreachable",
                isTransient: true);
        }

        if (!response.IsSuccessStatusCode)
        {
            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
            _logger.LogError("Clerk get users by email failed for {Email}. Status: {Status} Error: {Error} RawBody: {Body}",
                email, response.StatusCode, errorDetails, responseBody);

            throw BuildIdentityProviderException(
                "lookup user by email",
                responseBody,
                response.StatusCode,
                errorDetails,
                "Unable to verify account availability right now. Please try again later.");
        }

        _logger.LogInformation("Clerk get users by email successful. Email: {Email} Response: {Response}", email, responseBody);
        var usersResponse = JsonSerializer.Deserialize<List<ClerkUserResponse>>(responseBody, ResponseSerializerOptions);
        var allUsers = usersResponse ?? new List<ClerkUserResponse>();

        // Strict in-memory verification to ensure returned Clerk users actually possess this specific email address
        return allUsers.Where(u => u.EmailAddresses != null &&
            u.EmailAddresses.Any(e => e.EmailAddress.Trim().Equals(email.Trim(), StringComparison.OrdinalIgnoreCase)))
            .ToList();
    }

    public async Task<ClerkUserResponse?> GetUserByIdAsync(string userId)
    {
        HttpResponseMessage response = await _httpClient.GetAsync($"users/{userId}");
        string responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
            {
                _logger.LogInformation("Clerk user not found. UserId: {UserId}", userId);
                return null;
            }

            var parsed = TryParseError(responseBody);
            if (parsed != null)
            {
                foreach (var err in parsed.Errors ?? new())
                {
                    _logger.LogError("Clerk get user by id error user={UserId} code={Code} msg={Msg} detail={Detail} trace={Trace} status={Status}",
                        userId, err.Code, err.Message, err.LongMessage, parsed.TraceId, response.StatusCode);
                }
            }
            else
            {
                _logger.LogError("Clerk get user by id failed. UserId: {UserId} Status: {Status} RawBody: {Body}", userId, response.StatusCode, responseBody);
            }

            throw new IdentityProviderException(
                "Unable to retrieve account details right now. Please try again later.",
                $"Clerk get user by id failed: {(int)response.StatusCode} {response.StatusCode}",
                "lookup_failed",
                isTransient: (int)response.StatusCode >= 500 || response.StatusCode == HttpStatusCode.TooManyRequests);
        }

        _logger.LogInformation("Clerk get user by id successful. UserId: {UserId} Response: {Response}", userId, responseBody);
        var userResponse = JsonSerializer.Deserialize<ClerkUserResponse>(responseBody, ResponseSerializerOptions);
        return userResponse;
    }

    internal IdentityProviderException BuildIdentityProviderException(
        string operation,
        string responseBody,
        HttpStatusCode statusCode,
        string errorDetails,
        string defaultUserMessage)
    {
        var parsed = TryParseError(responseBody);
        var firstError = parsed?.Errors?.FirstOrDefault();
        var firstCode = firstError?.Code ?? string.Empty;
        var firstParam = ExtractMetaParamName(firstError?.Meta) ?? string.Empty;
        var combined = $"{firstCode} {errorDetails}";
        var isTransient = (int)statusCode >= 500 || statusCode == HttpStatusCode.TooManyRequests;

        if (statusCode == HttpStatusCode.Unauthorized)
        {
            _logger.LogCritical(
                "Identity provider returned 401 Unauthorized during '{Operation}'. Verify authentication service secret key configuration.",
                operation);
            return new IdentityProviderException(
                "Authentication service is not properly configured. Please contact the system administrator.",
                $"Clerk {operation} failed (401): {errorDetails}",
                "provider_unauthorized",
                isTransient: false);
        }

        if (IsClerkUsernameCollisionError(errorDetails, responseBody))
        {
            return new IdentityProviderException(
                "Unable to assign a unique username right now. Please try again.",
                $"Clerk {operation} failed: {errorDetails}",
                "username_taken",
                isTransient: false);
        }

        if (combined.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("form_identifier_not_unique", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("already exists", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("already taken", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "An account with this email address already exists.",
                $"Clerk {operation} failed: {errorDetails}",
                "duplicate_email",
                isTransient: false);
        }

        if (combined.Contains("form_password_pwned", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "This password is too common or has appeared in a data breach. Please choose a stronger password.",
                $"Clerk {operation} failed: {errorDetails}",
                "weak_password",
                isTransient: false);
        }

        if (combined.Contains("form_password_size_in_bytes_exceeded", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "Password is too long. Please use 72 characters or fewer.",
                $"Clerk {operation} failed: {errorDetails}",
                "password_too_long",
                isTransient: false);
        }

        if (combined.Contains("form_password_length_too_short", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("form_password_not_strong_enough", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "Password does not meet security requirements. Use at least 8 characters.",
                $"Clerk {operation} failed: {errorDetails}",
                "weak_password",
                isTransient: false);
        }

        if (combined.Contains("form_param_format_invalid", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("form_param_value_invalid", StringComparison.OrdinalIgnoreCase))
        {
            var fieldMessage = firstParam.ToLowerInvariant() switch
            {
                "email_address" => "The email address format is invalid. Please enter a valid email address.",
                "first_name" or "last_name" => "First name or last name contains invalid characters.",
                "password" => "The password format is invalid. Please choose a different password.",
                "username" => "Unable to generate a valid username from this name. Please check first and last name.",
                _ => "One or more account details have an invalid format. Please verify email, name, and password."
            };

            return new IdentityProviderException(
                fieldMessage,
                $"Clerk {operation} failed: {errorDetails}",
                "invalid_format",
                isTransient: false);
        }

        if (statusCode == HttpStatusCode.Forbidden ||
            combined.Contains("quota", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("limit_exceeded", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "Account creation limit has been reached. Please contact the system administrator.",
                $"Clerk {operation} failed ({(int)statusCode}): {errorDetails}",
                "quota_exceeded",
                isTransient: false);
        }

        if (statusCode == HttpStatusCode.TooManyRequests ||
            combined.Contains("rate_limit", StringComparison.OrdinalIgnoreCase) ||
            combined.Contains("too_many_requests", StringComparison.OrdinalIgnoreCase))
        {
            return new IdentityProviderException(
                "Too many requests. Please wait a moment and try again.",
                $"Clerk {operation} failed: {errorDetails}",
                "rate_limited",
                isTransient: true);
        }

        return new IdentityProviderException(
            defaultUserMessage,
            $"Clerk {operation} failed ({(int)statusCode}): {errorDetails}",
            string.IsNullOrWhiteSpace(firstCode) ? "provider_error" : firstCode,
            isTransient: isTransient);
    }

    private string ExtractErrorDetails(string responseBody, System.Net.HttpStatusCode statusCode)
    {
        var parsed = TryParseError(responseBody);
        if (parsed != null && parsed.Errors != null && parsed.Errors.Count > 0)
        {
            return string.Join("; ", parsed.Errors.Select(e => !string.IsNullOrWhiteSpace(e.LongMessage) ? e.LongMessage : e.Message));
        }

        try
        {
            using var doc = JsonDocument.Parse(responseBody);
            if (doc.RootElement.TryGetProperty("message", out var msgElem) && msgElem.ValueKind == JsonValueKind.String)
            {
                return msgElem.GetString() ?? $"{(int)statusCode} {statusCode}";
            }
            if (doc.RootElement.TryGetProperty("errors", out var errorsElem) && errorsElem.ValueKind == JsonValueKind.Array)
            {
                var messages = new List<string>();
                foreach (var item in errorsElem.EnumerateArray())
                {
                    if (item.TryGetProperty("long_message", out var lm) && lm.ValueKind == JsonValueKind.String)
                        messages.Add(lm.GetString()!);
                    else if (item.TryGetProperty("message", out var m) && m.ValueKind == JsonValueKind.String)
                        messages.Add(m.GetString()!);
                }
                if (messages.Count > 0) return string.Join("; ", messages);
            }
        }
        catch
        {
            // fallback
        }

        return $"{(int)statusCode} {statusCode}";
    }

    private ClerkApiErrorResponse? TryParseError(string body)
    {
        try
        {
            return JsonSerializer.Deserialize<ClerkApiErrorResponse>(body, ResponseSerializerOptions);
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Failed to deserialize Clerk API error response. Body: {Body}", body);
            return null;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error during Clerk API error response deserialization. Body: {Body}", body);
            return null;
        }
    }

    public async Task UpdateUserMetadataAsync(string userId, UserMetadataPayload payload)
    {
        string jsonPayload = JsonSerializer.Serialize(payload, RequestSerializerOptions);
        var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

        HttpResponseMessage response = await _httpClient.PatchAsync($"users/{userId}/metadata", content);
        string responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
            _logger.LogError("Clerk metadata update failed for {UserId}. Status: {Status} Error: {Error} Body: {Body}",
                userId, response.StatusCode, errorDetails, responseBody);

            throw BuildIdentityProviderException(
                "update metadata",
                responseBody,
                response.StatusCode,
                errorDetails,
                "Unable to update account settings right now. Please try again later.");
        }

        _logger.LogInformation("Clerk metadata update successful for user {UserId}. Response: {Response}", userId, responseBody);
    }

    public async Task<ClerkUserResponse?> UpdateUserAsync(string userId, UpdateClerkUserPayload payload)
    {
        string jsonPayload = JsonSerializer.Serialize(payload, RequestSerializerOptions);
        var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

        HttpResponseMessage response = await _httpClient.PatchAsync($"users/{userId}", content);
        string responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
            _logger.LogWarning("Clerk update user failed for {UserId}. Status: {Status} Error: {Error} Body: {Body}",
                userId, response.StatusCode, errorDetails, responseBody);
            return null;
        }

        _logger.LogInformation("Clerk update user successful for user {UserId}. Response: {Response}", userId, responseBody);
        var userResponse = JsonSerializer.Deserialize<ClerkUserResponse>(responseBody, ResponseSerializerOptions);
        return userResponse;
    }

    public async Task UpdateUserPasswordAsync(
        string userId,
        string newPassword,
        bool signOutOfOtherSessions = true,
        bool skipPasswordChecks = false)
    {
        var payload = new UpdateClerkUserPayload
        {
            Password = newPassword,
            SkipPasswordChecks = skipPasswordChecks,
            SignOutOfOtherSessions = signOutOfOtherSessions
        };

        string jsonPayload = JsonSerializer.Serialize(payload, RequestSerializerOptions);
        var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

        HttpResponseMessage response;
        try
        {
            response = await _httpClient.PatchAsync($"users/{Uri.EscapeDataString(userId)}", content);
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Network error updating password in identity provider for user {UserId}.", userId);
            throw new IdentityProviderException(
                "Unable to connect to the authentication service right now. Please try again shortly.",
                technicalMessage: ex.Message,
                errorCode: "network_error",
                isTransient: true,
                innerException: ex);
        }
        catch (TaskCanceledException ex)
        {
            _logger.LogError(ex, "Timeout updating password in identity provider for user {UserId}.", userId);
            throw new IdentityProviderException(
                "The authentication service timed out while updating the password. Please try again.",
                technicalMessage: ex.Message,
                errorCode: "timeout",
                isTransient: true,
                innerException: ex);
        }

        string responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
            _logger.LogWarning(
                "Clerk password update failed for {UserId}. Status: {Status} Error: {Error}",
                userId, response.StatusCode, errorDetails);

            throw BuildIdentityProviderException(
                "update password",
                responseBody,
                response.StatusCode,
                errorDetails,
                "Unable to update the password right now. Please try a stronger password or try again later.");
        }

        // Security: never log password payloads or raw credentials
        _logger.LogInformation("Identity provider password updated successfully for user {UserId}.", userId);
    }

    public async Task<ClerkEmailUpdateResult> UpdateUserPrimaryEmailAsync(string userId, string newEmail)
    {
        var normalizedEmail = newEmail.Trim().ToLowerInvariant();

        // 1. Fetch the user's current Clerk details to get existing email addresses & password state
        var existingUser = await GetUserByIdAsync(userId);
        if (existingUser == null)
        {
            _logger.LogWarning("External identity account '{UserId}' was not found during email update.", userId);
            throw new IdentityProviderException(
                "The target user account could not be found.",
                $"Clerk user with ID '{userId}' was not found.",
                "user_not_found");
        }

        var oldEmailIds = existingUser.EmailAddresses
            .Where(e => !e.EmailAddress.Trim().Equals(normalizedEmail, StringComparison.OrdinalIgnoreCase))
            .Select(e => e.Id)
            .ToList();

        var existingTargetEmail = existingUser.EmailAddresses
            .FirstOrDefault(e => e.EmailAddress.Trim().Equals(normalizedEmail, StringComparison.OrdinalIgnoreCase));

        string targetEmailId;

        if (existingTargetEmail != null)
        {
            targetEmailId = existingTargetEmail.Id;

            // Ensure an already-attached email address is verified and primary so login is never blocked
            var verifyEmailPayload = new
            {
                verified = true,
                primary = true
            };
            string verifyJson = JsonSerializer.Serialize(verifyEmailPayload, RequestSerializerOptions);
            using var verifyContent = new StringContent(verifyJson, Encoding.UTF8, "application/json");
            HttpResponseMessage verifyResponse;
            string verifyBody;
            try
            {
                verifyResponse = await _httpClient.PatchAsync($"email_addresses/{targetEmailId}", verifyContent);
                verifyBody = await verifyResponse.Content.ReadAsStringAsync();
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _logger.LogError(ex, "Transport error verifying existing email address {EmailId} for user {UserId}.", targetEmailId, userId);
                throw new IdentityProviderException(
                    "Unable to reach the authentication service right now. Please try again in a moment.",
                    $"Clerk verify email address transport error: {ex.Message}",
                    "provider_unreachable",
                    isTransient: true);
            }

            if (!verifyResponse.IsSuccessStatusCode)
            {
                string verifyError = ExtractErrorDetails(verifyBody, verifyResponse.StatusCode);
                _logger.LogError("Clerk verify existing email address failed for {Email}. Status: {Status} Error: {Error} Body: {Body}",
                    normalizedEmail, verifyResponse.StatusCode, verifyError, verifyBody);
                throw BuildIdentityProviderException(
                    "verify email",
                    verifyBody,
                    verifyResponse.StatusCode,
                    verifyError,
                    "Unable to verify the new login email right now. Please try again later.");
            }
        }
        else
        {
            // 2. Create the new email address as verified & primary for the user in Clerk
            var createEmailPayload = new
            {
                user_id = userId,
                email_address = normalizedEmail,
                verified = true,
                primary = true
            };

            string jsonPayload = JsonSerializer.Serialize(createEmailPayload, RequestSerializerOptions);
            using var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

            HttpResponseMessage response;
            string responseBody;
            try
            {
                response = await _httpClient.PostAsync("email_addresses", content);
                responseBody = await response.Content.ReadAsStringAsync();
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _logger.LogError(ex, "Transport error creating email address {Email} for user {UserId}.", normalizedEmail, userId);
                throw new IdentityProviderException(
                    "Unable to reach the authentication service right now. Please try again in a moment.",
                    $"Clerk create email address transport error: {ex.Message}",
                    "provider_unreachable",
                    isTransient: true);
            }

            if (!response.IsSuccessStatusCode)
            {
                string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
                _logger.LogError("Clerk create email address failed for {Email}. Status: {Status} Error: {Error} Body: {Body}",
                    normalizedEmail, response.StatusCode, errorDetails, responseBody);

                throw BuildIdentityProviderException(
                    "change email",
                    responseBody,
                    response.StatusCode,
                    errorDetails,
                    "Unable to update login email right now. Please try again later.");
            }

            var createdEmail = JsonSerializer.Deserialize<ClerkEmailAddress>(responseBody, ResponseSerializerOptions);
            if (createdEmail == null || string.IsNullOrWhiteSpace(createdEmail.Id))
            {
                _logger.LogError("Failed to parse newly created Clerk email address. Body: {Body}", responseBody);
                throw new IdentityProviderException(
                    "Unable to update login email right now. Please try again later.",
                    "Failed to parse newly created Clerk email address.",
                    "deserialization_failed",
                    isTransient: true);
            }

            targetEmailId = createdEmail.Id;
        }

        // 3. Explicitly set the new verified email address as primary; abort BEFORE deleting old emails if this fails
        var patchUserPayload = new
        {
            primary_email_address_id = targetEmailId
        };
        string patchJson = JsonSerializer.Serialize(patchUserPayload, RequestSerializerOptions);
        using var patchContent = new StringContent(patchJson, Encoding.UTF8, "application/json");

        HttpResponseMessage patchResponse;
        string patchBody;
        try
        {
            patchResponse = await _httpClient.PatchAsync($"users/{userId}", patchContent);
            patchBody = await patchResponse.Content.ReadAsStringAsync();
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogError(ex, "Transport error setting primary_email_address_id on Clerk user {UserId}.", userId);
            throw new IdentityProviderException(
                "Unable to reach the authentication service right now. Please try again in a moment.",
                $"Clerk patch primary email transport error: {ex.Message}",
                "provider_unreachable",
                isTransient: true);
        }

        if (!patchResponse.IsSuccessStatusCode)
        {
            string patchError = ExtractErrorDetails(patchBody, patchResponse.StatusCode);
            _logger.LogError("Failed to set primary_email_address_id on Clerk user {UserId}. Status: {Status} Error: {Error} Body: {Body}",
                userId, patchResponse.StatusCode, patchError, patchBody);
            throw BuildIdentityProviderException(
                "set primary email",
                patchBody,
                patchResponse.StatusCode,
                patchError,
                "Unable to activate the new login email right now. Please try again later.");
        }

        // 4. Only after the new verified primary email is confirmed, delete old email addresses so only the new email remains active
        foreach (var oldId in oldEmailIds)
        {
            try
            {
                var delResponse = await _httpClient.DeleteAsync($"email_addresses/{oldId}");
                if (!delResponse.IsSuccessStatusCode)
                {
                    _logger.LogWarning("Could not delete old Clerk email address {OldId} for user {UserId}. Status: {Status}", oldId, userId, delResponse.StatusCode);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Exception deleting old Clerk email address {OldId} for user {UserId}", oldId, userId);
            }
        }

        _logger.LogInformation("Clerk primary email successfully updated to {Email} for user {UserId} (PasswordEnabled: {PasswordEnabled})",
            normalizedEmail, userId, existingUser.PasswordEnabled);

        return new ClerkEmailUpdateResult(existingUser.PasswordEnabled);
    }

    public async Task<ClerkInvitationResponse> CreateInvitationAsync(CreateClerkInvitationPayload payload)
    {
        string jsonPayload = JsonSerializer.Serialize(payload, RequestSerializerOptions);
        var content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

        HttpResponseMessage response = await _httpClient.PostAsync("invitations", content);
        string responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
            _logger.LogError("Clerk create invitation failed for {Email}. Status: {Status} Error: {Error} Body: {Body}",
                payload.EmailAddress, response.StatusCode, errorDetails, responseBody);

            throw BuildIdentityProviderException(
                "create invitation",
                responseBody,
                response.StatusCode,
                errorDetails,
                "Unable to send the account invitation right now. Please try again later.");
        }

        _logger.LogInformation("Clerk invitation created and delivered successfully for email: {Email}", payload.EmailAddress);
        var invitationResponse = JsonSerializer.Deserialize<ClerkInvitationResponse>(responseBody, ResponseSerializerOptions);
        return invitationResponse ?? new ClerkInvitationResponse { EmailAddress = payload.EmailAddress, Status = "pending" };
    }

    public async Task<List<ClerkUserResponse>> GetAllUsersAsync(int pageSize = 500, int? maxTotalUsers = null, CancellationToken cancellationToken = default)
    {
        var allUsers = new List<ClerkUserResponse>();
        var currentOffset = 0;
        var batchSize = Math.Clamp(pageSize, 1, 500);

        while (!cancellationToken.IsCancellationRequested)
        {
            var requestUri = $"users?limit={batchSize}&offset={currentOffset}&order_by=-created_at";
            HttpResponseMessage response = await _httpClient.GetAsync(requestUri, cancellationToken);
            string responseBody = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                string errorDetails = ExtractErrorDetails(responseBody, response.StatusCode);
                _logger.LogError("Clerk get all users failed. Status: {Status} Error: {Error} Body: {Body}",
                    response.StatusCode, errorDetails, responseBody);

                throw BuildIdentityProviderException(
                    "list users",
                    responseBody,
                    response.StatusCode,
                    errorDetails,
                    "Unable to synchronize directory users right now. Please try again later.");
            }

            var batch = JsonSerializer.Deserialize<List<ClerkUserResponse>>(responseBody, ResponseSerializerOptions) ?? new List<ClerkUserResponse>();
            if (batch.Count == 0)
            {
                break;
            }

            allUsers.AddRange(batch);

            if (batch.Count < batchSize || (maxTotalUsers.HasValue && allUsers.Count >= maxTotalUsers.Value))
            {
                break;
            }

            currentOffset += batch.Count;
        }

        _logger.LogInformation("Clerk GetAllUsersAsync retrieved {Count} users total.", allUsers.Count);
        return allUsers;
    }
}


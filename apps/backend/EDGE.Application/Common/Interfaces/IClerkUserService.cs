using System.Text.Json.Serialization;

namespace EDGE.Application.Common.Interfaces;

public interface IClerkUserService
{
    Task UpdateUserMetadataAsync(string userId, UserMetadataPayload payload);
    Task<ClerkUserResponse?> UpdateUserAsync(string userId, UpdateClerkUserPayload payload);
    Task UpdateUserPasswordAsync(string userId, string newPassword, bool signOutOfOtherSessions = true, bool skipPasswordChecks = false);
    Task<ClerkEmailUpdateResult> UpdateUserPrimaryEmailAsync(string userId, string newEmail);
    Task<ClerkUserResponse> CreateUserAsync(CreateClerkUserPayload payload);
    Task<bool> DeleteUserAsync(string userId);
    Task<List<ClerkUserResponse>> GetUsersByEmailAsync(string email);
    Task<ClerkUserResponse?> GetUserByIdAsync(string userId);
    Task<ClerkInvitationResponse> CreateInvitationAsync(CreateClerkInvitationPayload payload);
    Task<List<ClerkUserResponse>> GetAllUsersAsync(int pageSize = 500, int? maxTotalUsers = null, CancellationToken cancellationToken = default);
}

public class CreateClerkInvitationPayload
{
    [JsonPropertyName("email_address")] public string EmailAddress { get; set; } = string.Empty;
    [JsonPropertyName("public_metadata")] public object? PublicMetadata { get; set; }
    [JsonPropertyName("redirect_url")] public string? RedirectUrl { get; set; }
    [JsonPropertyName("notify")] public bool Notify { get; set; } = true;
    [JsonPropertyName("ignore_existing")] public bool IgnoreExisting { get; set; } = true;
}

public class ClerkInvitationResponse
{
    [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
    [JsonPropertyName("email_address")] public string EmailAddress { get; set; } = string.Empty;
    [JsonPropertyName("status")] public string Status { get; set; } = string.Empty;
}

public class UserMetadataPayload
{
    [JsonPropertyName("public_metadata")] public object? PublicMetadata { get; set; }
    [JsonPropertyName("private_metadata")] public object? PrivateMetadata { get; set; }
}

public class CreateClerkUserPayload
{
    [JsonPropertyName("email_address")] public string EmailAddress { get; set; } = string.Empty;
    [JsonPropertyName("username")] public string? Username { get; set; }
    [JsonPropertyName("first_name")] public string? FirstName { get; set; }
    [JsonPropertyName("last_name")] public string? LastName { get; set; }
    [JsonPropertyName("password")] public string? Password { get; set; }
    [JsonPropertyName("public_metadata")] public object? PublicMetadata { get; set; }
    [JsonPropertyName("private_metadata")] public object? PrivateMetadata { get; set; }
}

public class UpdateClerkUserPayload
{
    [JsonPropertyName("first_name")] public string? FirstName { get; set; }
    [JsonPropertyName("last_name")] public string? LastName { get; set; }
    [JsonPropertyName("username")] public string? Username { get; set; }
    [JsonPropertyName("password")] public string? Password { get; set; }
    [JsonPropertyName("skip_password_checks")] public bool? SkipPasswordChecks { get; set; }
    [JsonPropertyName("sign_out_of_other_sessions")] public bool? SignOutOfOtherSessions { get; set; }
    [JsonPropertyName("public_metadata")] public object? PublicMetadata { get; set; }
    [JsonPropertyName("private_metadata")] public object? PrivateMetadata { get; set; }
}

public class ClerkEmailAddress
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("email_address")]
    public string EmailAddress { get; set; } = string.Empty;
}

public sealed record ClerkEmailUpdateResult(bool PasswordEnabled);

public class ClerkUserResponse
{
    [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
    [JsonPropertyName("primary_email_address_id")] public string? PrimaryEmailAddressId { get; set; }
    [JsonPropertyName("password_enabled")] public bool PasswordEnabled { get; set; } = true;
    [JsonPropertyName("email_addresses")] public List<ClerkEmailAddress> EmailAddresses { get; set; } = new();
    [JsonPropertyName("first_name")] public string? FirstName { get; set; }
    [JsonPropertyName("last_name")] public string? LastName { get; set; }
    [JsonPropertyName("public_metadata")] public System.Text.Json.JsonElement? PublicMetadata { get; set; }
    [JsonPropertyName("private_metadata")] public System.Text.Json.JsonElement? PrivateMetadata { get; set; }

    public string? GetPrimaryEmail()
    {
        if (EmailAddresses == null || EmailAddresses.Count == 0)
        {
            return null;
        }

        if (!string.IsNullOrWhiteSpace(PrimaryEmailAddressId))
        {
            var matched = EmailAddresses.Find(e =>
                string.Equals(e.Id, PrimaryEmailAddressId, StringComparison.Ordinal));
            if (!string.IsNullOrWhiteSpace(matched?.EmailAddress))
            {
                return matched.EmailAddress.Trim();
            }
        }

        var fallback = EmailAddresses.Find(e => !string.IsNullOrWhiteSpace(e.EmailAddress));
        return fallback?.EmailAddress.Trim();
    }
}

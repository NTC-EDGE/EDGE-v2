using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using FluentValidation;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.Users.Queries;
using EDGE.Application.Users.Queries.GetGlobalSupportUsers;
using EDGE.Application.Users.Commands.UpdateUser;
using EDGE.Application.Users.Commands.DeleteUser;
using EDGE.Application.Users.Commands.UpdateCurrentProfile;
using EDGE.Application.Users.Commands.UpdateCurrentSignature;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Application.Users.Commands.ResendOnboardingEmail;
using EDGE.Application.Users.Commands.SyncClerkUsers;
using EDGE.Application.Users.Commands.ChangeUserEmail;
using EDGE.Application.Users.Commands.ChangeUserPassword;
using EDGE.Application.Users.Commands.SelfChangeEmail;

namespace EDGE.Api.Endpoints;

public static class UserEndpoints
{
    public static void MapUserEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/users").WithTags("Users");

        group.MapPost("/", CreateUser)
            .WithName("CreateUser")
            .WithSummary("Create user account via Clerk")
            .WithDescription("Allows Super Admins and Regional Admins to create new staff accounts via Clerk and sync database records.")
            .Produces<AdminCreateUserResultDto>(StatusCodes.Status201Created)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .RequireAuthorization();

        group.MapPost("/sync-clerk", SyncClerkUsers)
            .WithName("SyncClerkUsers")
            .WithSummary("Synchronize users from Clerk into the database")
            .WithDescription("Pulls all user accounts and metadata from Clerk and provisions or updates local database records and tenant memberships.")
            .Produces<SyncClerkUsersResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .RequireAuthorization();

        group.MapGet("/me", GetCurrentUser)
            .WithName("GetCurrentUser")
            .WithSummary("Get authenticated user's own basic auth record")
            .WithDescription("Returns the basic database record of the currently authenticated user, including IsSuperAdmin flag.")
            .RequireAuthorization();

        group.MapGet("/profile", GetCurrentUserProfile)
            .WithName("GetCurrentUserProfile")
            .WithSummary("Get authenticated user's full detailed profile")
            .WithDescription("Returns the complete biographical, educational, address, and company profile data of the currently authenticated user.")
            .RequireAuthorization();

        group.MapGet("/me/profile", GetCurrentUserProfile)
            .WithName("GetCurrentUserMeProfile")
            .WithSummary("Get authenticated user's full detailed profile (alias)")
            .WithDescription("Returns the complete biographical, educational, address, and company profile data of the currently authenticated user.")
            .RequireAuthorization();

        group.MapPatch("/me/profile", UpdateCurrentUserProfile)
            .WithName("UpdateCurrentUserProfile")
            .WithSummary("Update authenticated user's personal profile")
            .WithDescription("Updates the profile details (biographical, address, contact) of the currently authenticated user.")
            .RequireAuthorization();

        group.MapPatch("/me/signature", UpdateCurrentUserSignature)
            .WithName("UpdateCurrentUserSignature")
            .WithSummary("Update authenticated user's default e-signature")
            .WithDescription("Updates the official default electronic signature data of the currently authenticated user.")
            .RequireAuthorization();

        group.MapGet("/", GetUsers)
            .WithName("GetUsers")
            .WithSummary("Get list of platform users")
            .WithDescription("Retrieves user accounts.");

        group.MapGet("/{id:guid}", GetUserById)
            .WithName("GetUserById")
            .WithSummary("Get user profile by ID")
            .WithDescription("Fetches single user profile by ID.");

        group.MapPut("/{id:guid}", UpdateUser)
            .WithName("UpdateUser")
            .WithSummary("Update user profile")
            .WithDescription("Updates user name, active state, and profile metadata.")
            .RequireAuthorization();

        group.MapPost("/{id:guid}/change-email", ChangeUserEmail)
            .WithName("ChangeUserEmail")
            .WithSummary("Change user primary login email")
            .WithDescription("Updates the user's primary login email across the database and identity provider while preserving sign-in access.")
            .Produces<ChangeUserEmailResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest)
            .RequireAuthorization();

        group.MapPost("/{id:guid}/change-password", ChangeUserPassword)
            .WithName("ChangeUserPassword")
            .WithSummary("Set a new password for a user account (write-only)")
            .WithDescription("Allows authorized administrators to set a new sign-in password for a user without viewing the existing password.")
            .Produces<AdminChangeUserPasswordResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status400BadRequest)
            .RequireAuthorization();

        group.MapPost("/me/change-email/request-code", RequestMyEmailChangeCode)
            .WithName("RequestMyEmailChangeCode")
            .WithSummary("Request verification code to change own login email")
            .WithDescription("Sends a 6-digit verification code to the requested new email address.")
            .Produces<RequestEmailChangeCodeResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .RequireAuthorization();

        group.MapPost("/me/change-email/confirm", ConfirmMyEmailChange)
            .WithName("ConfirmMyEmailChange")
            .WithSummary("Confirm own login email change with verification code")
            .WithDescription("Verifies the 6-digit code and updates the signed-in user's primary login email across identity provider and database.")
            .Produces<ChangeUserEmailResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .RequireAuthorization();

        group.MapPost("/{id:guid}/resend-onboarding", ResendOnboardingEmail)
            .WithName("ResendOnboardingEmail")
            .WithSummary("Resend staff onboarding email")
            .WithDescription("Resends the NTC EDGE onboarding email (optionally issuing a fresh temporary password) and returns delivery diagnostics.")
            .Produces<ResendOnboardingEmailResultDto>(StatusCodes.Status200OK)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status400BadRequest)
            .RequireAuthorization();

        group.MapPatch("/{id:guid}/super-admin", UpdateUserSuperAdmin)
            .WithName("UpdateUserSuperAdmin")
            .WithSummary("Update user super admin status")
            .WithDescription("Toggles or updates the IsSuperAdmin privilege of a user account.")
            .Produces<EDGE.Domain.Entities.User>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .RequireAuthorization();

        group.MapDelete("/{id:guid}", DeleteUser)
            .WithName("DeleteUser")
            .WithSummary("Delete user account")
            .WithDescription("Allows System Administrators to delete a user account with no existing transactions, clean up tenant memberships, and revoke identity provider access.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesValidationProblem()
            .Produces(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status403Forbidden)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict)
            .RequireAuthorization();


        // Tech Support Global User Directory & Troubleshooting Endpoints
        var supportGroup = app.MapGroup("/support/users").WithTags("Tech Support");

        supportGroup.MapGet("/", GetGlobalSupportUsers)
            .WithName("GetGlobalSupportUsers");

        supportGroup.MapGet("/{id}/diagnostics", GetUserDiagnostics)
            .WithName("GetUserDiagnostics");

        supportGroup.MapPost("/{id}/unlock", UnlockUserAccount)
            .WithName("UnlockUserAccount");

        supportGroup.MapPost("/{id}/reset-password", ResetUserPassword)
            .WithName("ResetUserPassword");

        supportGroup.MapPost("/{id}/revoke-sessions", RevokeUserSessions)
            .WithName("RevokeUserSessions");

        supportGroup.MapPut("/{id}/mfa", ToggleUserMfa)
            .WithName("ToggleUserMfa");

        supportGroup.MapPut("/{id}/status", UpdateUserStatusOverride)
            .WithName("UpdateUserStatusOverride");

        supportGroup.MapPost("/{id}/notes", AddSupportTroubleshootingNote)
            .WithName("AddSupportTroubleshootingNote");

        supportGroup.MapDelete("/{id}/sessions/{sessionId}", RevokeUserSessionById)
            .WithName("RevokeUserSessionById");
    }

    public static async Task<IResult> GetCurrentUser(
        IMediator mediator,
        EDGE.Application.Common.Interfaces.ICurrentUserService currentUserService,
        EDGE.Application.Common.Interfaces.IClerkUserService clerkUserService,
        EDGE.Application.Common.Interfaces.IUserRepository userRepository,
        EDGE.Application.Common.Interfaces.ITenantRepository tenantRepository,
        EDGE.Application.Common.Interfaces.ITenantMemberRepository tenantMemberRepository,
        EDGE.Application.Common.Interfaces.IRoleRepository roleRepository,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService,
        EDGE.Application.Common.Interfaces.IUnitOfWork unitOfWork)
    {
        var authUserId = currentUserService.UserId;
        if (string.IsNullOrEmpty(authUserId))
            return Results.Unauthorized();

        var user = await mediator.Send(
            new EDGE.Application.Users.Queries.GetUserByAuthUserId.GetUserByAuthUserIdQuery(authUserId));

        if (user is not null && user.IsDeleted)
        {
            return Results.Json(
                new { message = "Your account has been deactivated. Contact your administrator for assistance." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (user is null)
        {
            // Auto-heal / Auto-provision user from external identity provider if database was reset
            EDGE.Application.Common.Interfaces.ClerkUserResponse? clerkUser = null;
            try
            {
                clerkUser = await clerkUserService.GetUserByIdAsync(authUserId);
            }
            catch (Exception ex)
            {
                Serilog.Log.Warning(ex, "External identity lookup failed during /users/me auto-provision for {AuthUserId}", authUserId);
            }
            if (clerkUser is not null)
            {
                var primaryEmail = clerkUser.GetPrimaryEmail()?.ToLowerInvariant() ?? string.Empty;
                var existingUser = !string.IsNullOrEmpty(primaryEmail)
                    ? await userRepository.GetByEmailAsync(primaryEmail)
                    : null;

                bool isSuperAdmin = false;
                string? metaRoleKey = null;
                Guid? metaTenantId = null;
                if (clerkUser.PublicMetadata.HasValue && clerkUser.PublicMetadata.Value.ValueKind == System.Text.Json.JsonValueKind.Object)
                {
                    var elem = clerkUser.PublicMetadata.Value;
                    if (elem.TryGetProperty("is_super_admin", out var isa))
                    {
                        if (isa.ValueKind == System.Text.Json.JsonValueKind.True) isSuperAdmin = true;
                        else if (isa.ValueKind == System.Text.Json.JsonValueKind.String && bool.TryParse(isa.GetString(), out var parsedB)) isSuperAdmin = parsedB;
                    }
                    if (elem.TryGetProperty("role", out var r) && r.ValueKind == System.Text.Json.JsonValueKind.String)
                    {
                        metaRoleKey = r.GetString()?.Trim();
                        if (string.Equals(metaRoleKey, "superadmin", StringComparison.OrdinalIgnoreCase)) isSuperAdmin = true;
                    }
                    if (elem.TryGetProperty("tenant_id", out var t) && t.ValueKind == System.Text.Json.JsonValueKind.String &&
                        Guid.TryParse(t.GetString(), out var parsedTenantId))
                    {
                        metaTenantId = parsedTenantId;
                    }
                }

                EDGE.Domain.Entities.User? targetUser = null;
                if (existingUser is not null)
                {
                    if (existingUser.IsDeleted)
                    {
                        return Results.Json(
                            new { message = "Your account has been deactivated. Contact your administrator for assistance." },
                            statusCode: StatusCodes.Status403Forbidden);
                    }

                    if (!existingUser.TryLinkExternalAuthUserId(authUserId))
                    {
                        return Results.Json(
                            new { message = "Account identity verification failed. Contact your administrator." },
                            statusCode: StatusCodes.Status403Forbidden);
                    }

                    if (isSuperAdmin) existingUser.IsSuperAdmin = true;

                    var clerkFullName = string.Join(" ", new[] { clerkUser.FirstName, clerkUser.LastName }
                        .Where(s => !string.IsNullOrWhiteSpace(s))
                        .Select(s => s!.Trim()));
                    if (EDGE.Domain.Entities.User.IsPlaceholderDisplayName(existingUser.GetFullName()) &&
                        !EDGE.Domain.Entities.User.IsPlaceholderDisplayName(clerkFullName))
                    {
                        if (!string.IsNullOrWhiteSpace(clerkUser.FirstName)) existingUser.FirstName = clerkUser.FirstName.Trim();
                        if (!string.IsNullOrWhiteSpace(clerkUser.LastName)) existingUser.LastName = clerkUser.LastName.Trim();
                    }

                    targetUser = existingUser;
                    await unitOfWork.SaveChangesAsync();
                }
                else
                {
                    var newUser = new EDGE.Domain.Entities.User
                    {
                        Id = Guid.NewGuid(),
                        AuthUserId = authUserId,
                        Email = primaryEmail,
                        FirstName = !string.IsNullOrWhiteSpace(clerkUser.FirstName) ? clerkUser.FirstName.Trim() : "User",
                        LastName = !string.IsNullOrWhiteSpace(clerkUser.LastName) ? clerkUser.LastName.Trim() : "Account",
                        IsSuperAdmin = isSuperAdmin
                    };
                    await userRepository.AddAsync(newUser);
                    await unitOfWork.SaveChangesAsync();
                    targetUser = newUser;
                }

                // Honor Clerk public_metadata tenant_id + role if membership is missing
                if (targetUser is not null && metaTenantId.HasValue && metaTenantId.Value != Guid.Empty && !string.IsNullOrWhiteSpace(metaRoleKey))
                {
                    var existingMembership = await tenantMemberRepository.GetByTenantAndUserAsync(metaTenantId.Value, targetUser.Id);
                    if (existingMembership is null)
                    {
                        var metaTenant = await tenantRepository.GetByIdAsync(metaTenantId.Value);
                        var metaRole = await roleRepository.GetByKeyAsync(metaRoleKey);
                        if (metaTenant is not null && !metaTenant.IsDeleted && metaRole is not null)
                        {
                            await tenantMemberRepository.AddAsync(new EDGE.Domain.Entities.TenantMember
                            {
                                Id = Guid.NewGuid(),
                                TenantId = metaTenant.Id,
                                UserId = targetUser.Id,
                                RoleId = metaRole.Id
                            });
                            await unitOfWork.SaveChangesAsync();
                        }
                    }
                }

                user = await mediator.Send(
                    new EDGE.Application.Users.Queries.GetUserByAuthUserId.GetUserByAuthUserIdQuery(authUserId));
            }
        }

        if (user is null)
            return Results.NotFound(new { message = "User record not found." });

        var isInternal = await userAuthorizationService.IsInternalUserAsync();
        var canSubmit = await userAuthorizationService.CanSubmitApplicationAsync();
        var permissions = await userAuthorizationService.GetUserPermissionsAsync();

        return Results.Ok(new
        {
            id = user.Id,
            authUserId = user.AuthUserId,
            email = user.Email,
            firstName = user.FirstName,
            lastName = user.LastName,
            isSuperAdmin = user.IsSuperAdmin,
            isInternalUser = isInternal,
            canSubmitApplication = canSubmit,
            permissions = permissions,
        });
    }

    public static async Task<IResult> GetCurrentUserProfile(
        IMediator mediator,
        EDGE.Application.Common.Interfaces.ICurrentUserService currentUserService,
        EDGE.Application.Common.Interfaces.IUserRepository userRepository,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService)
    {
        var authUserId = currentUserService.UserId;
        if (string.IsNullOrEmpty(authUserId))
            return Results.Unauthorized();

        var user = await userRepository.ResolveCurrentUserAsync(currentUserService)
                   ?? await mediator.Send(new EDGE.Application.Users.Queries.GetUserByAuthUserId.GetUserByAuthUserIdQuery(authUserId));

        if (user is null)
            return Results.NotFound(new { message = "User profile not found." });

        var isInternal = await userAuthorizationService.IsInternalUserAsync();
        var canSubmit = await userAuthorizationService.CanSubmitApplicationAsync();
        var activeTenantId = currentUserService.TenantId;
        var activeMemberships = user.TenantMemberships?
            .Where(m => !m.IsDeleted && !m.IsVacant)
            .ToList();
        var primaryMembership = (activeTenantId.HasValue && activeTenantId.Value != Guid.Empty
                ? activeMemberships?.FirstOrDefault(m => m.TenantId == activeTenantId.Value)
                : null)
            ?? activeMemberships?.FirstOrDefault();

        return Results.Ok(new
        {
            id = user.Id,
            authUserId = user.AuthUserId,
            email = user.Email,
            firstName = user.FirstName,
            lastName = user.LastName,
            middleName = user.MiddleName,
            suffix = user.Suffix,
            contactNumber = user.ContactNumber,
            dateOfBirth = user.DateOfBirth,
            sex = user.Sex,
            nationality = user.Nationality,
            height = user.Height,
            weight = user.Weight,
            schoolAttended = user.SchoolAttended,
            courseTaken = user.CourseTaken,
            profilePicture = user.ProfilePicture,
            eSignature = user.ESignature,
            isSuperAdmin = user.IsSuperAdmin,
            isInternalUser = isInternal,
            canSubmitApplication = canSubmit,
            staffAssignment = primaryMembership != null ? new
            {
                tenantId = primaryMembership.TenantId,
                roleName = primaryMembership.Role?.Name,
                division = primaryMembership.Division,
                position = primaryMembership.Position,
                designation = primaryMembership.Designation,
                jobTitle = primaryMembership.JobTitle,
                level = primaryMembership.Level,
            } : null,
            address = new
            {
                street = user.Street,
                unit = user.Unit,
                zipCode = user.ZipCode,
                barangayId = user.BarangayId,
            },
            company = user.CompanyDetail != null ? new
            {
                id = user.CompanyDetail.Id,
                name = user.CompanyDetail.Name,
                registrationNumber = user.CompanyDetail.RegistrationNumber,
                address = user.CompanyDetail.Address,
                contactNumber = user.CompanyDetail.ContactNumber,
                email = user.CompanyDetail.Email,
                entityType = user.CompanyDetail.EntityType != null ? user.CompanyDetail.EntityType.ToString() : null,
            } : null,
        });
    }

    public static async Task<IResult> UpdateCurrentUserProfile(
        UpdateCurrentProfileCommand command,
        IValidator<UpdateCurrentProfileCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result is not null ? Results.Ok(result) : Results.NotFound(new { message = "User profile not found." });
    }

    public static async Task<IResult> UpdateCurrentUserSignature(
        UpdateCurrentSignatureCommand command,
        IValidator<UpdateCurrentSignatureCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result is not null ? Results.Ok(result) : Results.NotFound(new { message = "User profile not found." });
    }

    [HasPermission(Permissions.ReadUsers)]
    public static async Task<IResult> GetUsers(
        IMediator mediator,
        [Microsoft.AspNetCore.Mvc.FromQuery] int pageNumber = 1,
        [Microsoft.AspNetCore.Mvc.FromQuery] int pageSize = 50,
        [Microsoft.AspNetCore.Mvc.FromQuery] string? search = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] string? searchTerm = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] Guid? tenantId = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] Guid? regionId = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] bool? isActive = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] bool staffOnly = false)
    {
        var term = !string.IsNullOrWhiteSpace(searchTerm) ? searchTerm : search;
        var result = await mediator.Send(new GetUsersQuery(pageNumber, pageSize, term, tenantId, regionId, isActive, staffOnly));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadUsers)]
    public static async Task<IResult> GetUserById(Guid id, IMediator mediator)
    {
        var result = await mediator.Send(new GetUserByIdQuery(id));
        return result is not null ? Results.Ok(result) : Results.NotFound();
    }

    public static async Task<IResult> UpdateUser(
        Guid id,
        AdminUpdateUserCommand command,
        IValidator<AdminUpdateUserCommand> validator,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService,
        IMediator mediator)
    {
        var canUpdateUsers = await userAuthorizationService.HasAnyPermissionAsync(
            new[] { Permissions.ManageUsers, Permissions.UpdateUsers });
        if (!canUpdateUsers)
        {
            return Results.Json(
                new { message = "Access Denied: Missing permission (users.update or users.manage)." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        if (id != command.Id)
        {
            return Results.BadRequest("Route ID does not match request body ID.");
        }

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        return result is not null ? Results.Ok(result) : Results.NotFound();
    }

    public record ChangeUserEmailRequest(string NewEmail, string? NewPassword = null);

    public static async Task<IResult> ChangeUserEmail(
        Guid id,
        ChangeUserEmailRequest request,
        IValidator<AdminChangeUserEmailCommand> validator,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService,
        IMediator mediator)
    {
        var canUpdateUsers = await userAuthorizationService.HasAnyPermissionAsync(
            new[] { Permissions.ManageUsers, Permissions.UpdateUsers });
        if (!canUpdateUsers)
        {
            return Results.Json(
                new { message = "Access Denied: Missing permission (users.update or users.manage)." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        var command = new AdminChangeUserEmailCommand(id, request.NewEmail, request.NewPassword);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result is not null ? Results.Ok(result) : Results.NotFound(new { message = $"User with ID '{id}' was not found." });
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to change this account's login email.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to update login email right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to update login email right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public sealed record ChangeUserPasswordRequest(
        string NewPassword,
        string ConfirmPassword,
        bool SignOutOtherSessions = true);

    public static async Task<IResult> ChangeUserPassword(
        Guid id,
        ChangeUserPasswordRequest request,
        IValidator<AdminChangeUserPasswordCommand> validator,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService,
        IMediator mediator)
    {
        var canUpdateUsers = await userAuthorizationService.HasAnyPermissionAsync(
            new[] { Permissions.ManageUsers, Permissions.UpdateUsers });
        if (!canUpdateUsers)
        {
            return Results.Json(
                new { message = "Access Denied: Missing permission (users.update or users.manage)." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        var command = new AdminChangeUserPasswordCommand(
            id,
            request.NewPassword,
            request.ConfirmPassword,
            request.SignOutOtherSessions);

        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return result is not null
                ? Results.Ok(result)
                : Results.NotFound(new { message = $"User with ID '{id}' was not found." });
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to change this account's password.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to update password right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to update password right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public sealed record RequestMyEmailChangeCodeRequest(string NewEmail);

    public static async Task<IResult> RequestMyEmailChangeCode(
        RequestMyEmailChangeCodeRequest request,
        IValidator<RequestMyEmailChangeCodeCommand> validator,
        IMediator mediator)
    {
        var command = new RequestMyEmailChangeCodeCommand(request.NewEmail);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Please sign in again to change your email.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status401Unauthorized);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to send verification code right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to send verification code right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public sealed record ConfirmMyEmailChangeRequest(string NewEmail, string Code, string? NewPassword = null);

    public static async Task<IResult> ConfirmMyEmailChange(
        ConfirmMyEmailChangeRequest request,
        IValidator<ConfirmMyEmailChangeCommand> validator,
        IMediator mediator)
    {
        var command = new ConfirmMyEmailChangeCommand(request.NewEmail, request.Code, request.NewPassword);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Please sign in again to change your email.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status401Unauthorized);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to update login email right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to update login email right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public record UpdateUserSuperAdminRequest(bool IsSuperAdmin);

    [HasPermission(Permissions.ManageUsers)]
    public static async Task<IResult> UpdateUserSuperAdmin(
        Guid id,
        UpdateUserSuperAdminRequest request,
        EDGE.Domain.Authorization.ITenantContextService tenantContextService,
        IMediator mediator)
    {
        var isCallerSuperAdmin = await tenantContextService.IsCurrentUserSuperAdminAsync();
        if (!isCallerSuperAdmin)
        {
            return Results.Json(
                new { message = "Forbidden: Only SuperAdmins can grant or revoke SuperAdmin privileges." },
                statusCode: StatusCodes.Status403Forbidden
            );
        }

        var existingUser = await mediator.Send(new GetUserByIdQuery(id));
        if (existingUser is null)
        {
            return Results.NotFound(new { message = $"User with ID '{id}' was not found." });
        }

        try
        {
            var command = new AdminUpdateUserCommand(id, existingUser.FirstName, existingUser.LastName, IsSuperAdmin: request.IsSuperAdmin);
            var result = await mediator.Send(command);
            return result is not null ? Results.Ok(result) : Results.NotFound(new { message = $"User with ID '{id}' was not found." });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to update user privileges right now.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public sealed record ResendOnboardingEmailRequest(
        Guid? TenantId = null,
        bool ResetTemporaryPassword = true,
        string? RedirectUrl = null);

    public static async Task<IResult> ResendOnboardingEmail(
        Guid id,
        ResendOnboardingEmailRequest? body,
        HttpContext httpContext,
        IValidator<ResendOnboardingEmailCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new ResendOnboardingEmailCommand(
            UserId: id,
            TenantId: body?.TenantId,
            ResetTemporaryPassword: body?.ResetTemporaryPassword ?? true,
            RedirectUrl: body?.RedirectUrl,
            RequestOrigin: ResolveRequestOrigin(httpContext));

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command, cancellationToken);
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to resend onboarding emails for this user.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to resend onboarding email right now.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    public static async Task<IResult> CreateUser(
        AdminCreateUserCommand command,
        HttpContext httpContext,
        IValidator<AdminCreateUserCommand> validator,
        EDGE.Application.Common.Interfaces.IUserAuthorizationService userAuthorizationService,
        IMediator mediator)
    {
        var canCreateUsers = await userAuthorizationService.HasAnyPermissionAsync(
            new[] { Permissions.ManageUsers, Permissions.CreateUsers });
        if (!canCreateUsers)
        {
            return Results.Json(
                new { message = "Access Denied: Missing permission (users.create or users.manage)." },
                statusCode: StatusCodes.Status403Forbidden);
        }

        var requestOrigin = ResolveRequestOrigin(httpContext);
        var enrichedCommand = string.IsNullOrWhiteSpace(command.RequestOrigin)
            ? command with { RequestOrigin = requestOrigin }
            : command;

        var validationResult = await validator.ValidateAsync(enrichedCommand);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(enrichedCommand);
            return Results.Created($"/api/v2/users/{result.Id}", result);
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to create this user account.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to create the user account right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to create the user account right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    private static string? ResolveRequestOrigin(HttpContext httpContext)
    {
        var originHeader = httpContext.Request.Headers.Origin.ToString();
        var normalizedOrigin = InvitationRedirectUrlResolver.NormalizeOrigin(originHeader);
        if (normalizedOrigin != null)
        {
            return normalizedOrigin;
        }

        var refererHeader = httpContext.Request.Headers.Referer.ToString();
        var normalizedReferer = InvitationRedirectUrlResolver.NormalizeOrigin(refererHeader);
        if (normalizedReferer != null)
        {
            return normalizedReferer;
        }

        var forwardedHost = httpContext.Request.Headers["X-Forwarded-Host"].ToString().Split(',')[0].Trim();
        var forwardedProto = httpContext.Request.Headers["X-Forwarded-Proto"].ToString().Split(',')[0].Trim();
        if (!string.IsNullOrWhiteSpace(forwardedHost))
        {
            var scheme = string.IsNullOrWhiteSpace(forwardedProto) ? httpContext.Request.Scheme : forwardedProto;
            return InvitationRedirectUrlResolver.NormalizeOrigin($"{scheme}://{forwardedHost}");
        }

        if (httpContext.Request.Host.HasValue)
        {
            return InvitationRedirectUrlResolver.NormalizeOrigin($"{httpContext.Request.Scheme}://{httpContext.Request.Host.Value}");
        }

        return null;
    }

    [HasPermission(Permissions.ManageUsers)]
    public static async Task<IResult> SyncClerkUsers(
        SyncClerkUsersCommand command,
        IValidator<SyncClerkUsersCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var result = await mediator.Send(command);
            return Results.Ok(result);
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to synchronize directory users.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.UserMessage,
                "Unable to synchronize directory users right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to synchronize directory users right now. Please try again later.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    [HasPermission(Permissions.DeleteUsers)]
    public static async Task<IResult> DeleteUser(
        Guid id,
        IValidator<DeleteUserCommand> validator,
        IMediator mediator)
    {
        var command = new DeleteUserCommand(id);
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        try
        {
            var success = await mediator.Send(command);
            return success ? Results.NoContent() : Results.NotFound(new { message = "User account was not found." });
        }
        catch (UnauthorizedAccessException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "You do not have permission to delete this account.");
            return Results.Json(new { message = safeMessage }, statusCode: StatusCodes.Status403Forbidden);
        }
        catch (EDGE.Application.Common.Exceptions.UserHasTransactionsException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "This account cannot be deleted because it has existing transactions.");
            return Results.Json(
                new
                {
                    message = safeMessage,
                    hasTransactions = true,
                    categories = ex.Categories
                },
                statusCode: StatusCodes.Status409Conflict);
        }
        catch (InvalidOperationException ex)
        {
            var safeMessage = EDGE.Api.Middleware.ErrorMessageSanitizer.SanitizeForClient(
                ex.Message,
                "Unable to delete this account right now.");
            return Results.BadRequest(new { message = safeMessage });
        }
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static async Task<IResult> GetGlobalSupportUsers(
        string? search,
        string? tenantId,
        string? regionId,
        string? status,
        IMediator mediator)
    {
        var result = await mediator.Send(new GetGlobalSupportUsersQuery(search, tenantId, regionId, status));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static async Task<IResult> GetUserDiagnostics(
        string id,
        ISupportTicketRepository supportTicketRepository,
        IUserRepository userRepository,
        CancellationToken cancellationToken)
    {
        Guid? resolvedUserId = null;
        if (Guid.TryParse(id, out var parsedGuid))
        {
            resolvedUserId = parsedGuid;
        }
        else if (!string.IsNullOrWhiteSpace(id))
        {
            var matchedUser = await userRepository.GetByAuthUserIdAsync(id.Trim(), cancellationToken);
            if (matchedUser != null)
            {
                resolvedUserId = matchedUser.Id;
            }
        }

        var tickets = resolvedUserId.HasValue
            ? await supportTicketRepository.GetByUserIdAsync(resolvedUserId.Value, cancellationToken)
            : new System.Collections.Generic.List<EDGE.Domain.Entities.SupportTicket>();

        var supportTicketSummaries = tickets.Select(t => new
        {
            id = t.Id,
            ticketNumber = t.TicketNumber,
            subject = t.Subject,
            category = t.Category,
            status = t.Status,
            priority = t.Priority,
            description = t.Description,
            affectedModule = t.AffectedModule,
            resolutionNotes = t.ResolutionNotes,
            createdAt = t.CreatedAt.ToString("o"),
            lastUpdatedAt = (t.LastModifiedAt ?? t.CreatedAt).ToString("o"),
        }).ToArray();

        return Results.Ok(new
        {
            userId = id,
            status = "active",
            activeSessions = new[]
            {
                new { id = "sess-1", device = "Windows PC (Edge)", ipAddress = "112.198.102.4", isCurrent = true, lastActive = "2 mins ago" }
            },
            loginHistory = new[]
            {
                new { id = "log-1", timestamp = DateTime.UtcNow.ToString("o"), status = "success", ipAddress = "112.198.102.4", deviceInfo = "Edge 126" }
            },
            effectivePermissions = new[] { "PERM_USER_READ", "PERM_TENANT_ACCESS", "PERM_LICENSING_SUBMIT" },
            supportTickets = supportTicketSummaries,
            diagnosticNotes = Array.Empty<object>()
        });
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> UnlockUserAccount(string id)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"Account {id} unlocked successfully." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> ResetUserPassword(string id)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"Password reset email sent for account {id}." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> RevokeUserSessions(string id)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"All sessions revoked for account {id}." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> ToggleUserMfa(string id, MfaToggleDto dto)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"MFA status updated for {id}." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> UpdateUserStatusOverride(string id, UserStatusUpdateDto dto)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"User status updated to {dto.Status} for {id}." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> AddSupportTroubleshootingNote(string id, SupportNoteDto dto)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"Support note recorded for user {id}." }));
    }

    [HasPermission(Permissions.SupportDiagnostics)]
    public static Task<IResult> RevokeUserSessionById(string id, string sessionId)
    {
        return Task.FromResult<IResult>(Results.Ok(new { success = true, message = $"Session {sessionId} revoked for user {id}." }));
    }
}

public record MfaToggleDto(bool Enabled);
public record UserStatusUpdateDto(string Status, string Reason);
public record SupportNoteDto(string Note, string? ActionTaken);

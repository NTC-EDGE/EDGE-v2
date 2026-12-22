using System;
using System.Threading;
using Microsoft.AspNetCore.Mvc;
using EDGE.Application.Common.Interfaces;
using System.Collections.Generic;
using FluentValidation;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Authorization;
using EDGE.Application.Tenants.Commands;
using EDGE.Application.Tenants.Queries;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Application.Common.Models;
using EDGE.Application.Auth.Commands.VerifyStaffSession;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using EDGE.Application.Tenants.DTOs;
using EDGE.Application.TenantMembers.DTOs;
using EDGE.Application.Tenants.Queries.GetTenantClients;
using EDGE.Application.Tenants.Queries.GetTenantClientDetails;
using EDGE.Application.Tenants.Queries.GetTenantTransactions;
using EDGE.Application.Tenants.Queries.GetPublicTenantDirectory;
using EDGE.Application.Tenants.Commands.UpdateTenantNumberingMode;
using EDGE.Application.Tenants.Commands.UpdateTenantServiceVisibility;

namespace EDGE.Api.Endpoints;

public static class TenantEndpoints
{
    public static RouteGroupBuilder MapTenantEndpoints(this RouteGroupBuilder group)
    {
        var tenants = group.MapGroup("tenants")
            .WithTags("Tenants");

        tenants.MapPost("/", CreateTenant)
            .WithName("CreateTenant")
            .WithTags("Tenants")
            .WithSummary("Create new tenant organization")
            .WithDescription("Creates a new Tenant organization, company, or regional branch.")
            .Produces<TenantDto>(StatusCodes.Status201Created)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status409Conflict);

        tenants.MapGet("/", GetAllTenants)
            .AllowAnonymous()
            .WithName("GetAllTenants")
            .WithTags("Tenants")
            .WithSummary("Retrieve all tenants")
            .WithDescription("Retrieves paginated Tenant organizations registered across regions.")
            .Produces<PaginatedApiResponse<TenantDto>>(StatusCodes.Status200OK);

        tenants.MapGet("/public-directory", GetPublicTenantDirectory)
            .AllowAnonymous()
            .WithName("GetPublicTenantDirectory")
            .WithTags("Tenants")
            .WithSummary("Retrieve public NTC Regional Office directory")
            .WithDescription("Retrieves active NTC Regional Office tenants and their active Field Office contact details for public Help Center and Send Feedback routing.")
            .Produces<ApiResponse<List<PublicRegionalOfficeDto>>>(StatusCodes.Status200OK);

        tenants.MapGet("/my-memberships", GetMyTenantMemberships)
            .WithName("GetMyTenantMemberships")
            .WithTags("Tenants")
            .WithSummary("Retrieve caller's active regional office memberships")
            .WithDescription("Fetches all active Regional Office tenants and regions that the authenticated caller is a member of.")
            .Produces<ApiResponse<List<TenantRegionMembershipDto>>>(StatusCodes.Status200OK);

        tenants.MapGet("/{id:guid}", GetTenantById)
            .WithName("GetTenantById")
            .WithTags("Tenants")
            .WithSummary("Retrieve tenant by ID")
            .WithDescription("Retrieves detailed profile information for a specific Tenant by its unique identifier.")
            .Produces<TenantDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        tenants.MapPut("/{id:guid}", UpdateTenant)
            .WithName("UpdateTenant")
            .WithTags("Tenants")
            .WithSummary("Update tenant details")
            .WithDescription("Updates an existing Tenant's name, code, description, or active status.")
            .Produces<TenantDto>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        tenants.MapDelete("/{id:guid}", DeleteTenant)
            .WithName("DeleteTenant")
            .WithTags("Tenants")
            .WithSummary("Delete tenant organization")
            .WithDescription("Deletes a Tenant organization by its unique ID.")
            .Produces(StatusCodes.Status204NoContent)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        tenants.MapPost("/{id:guid}/toggle-active", ToggleTenantActive)
            .WithName("ToggleTenantActive")
            .WithTags("Tenants")
            .WithSummary("Toggle tenant active status")
            .WithDescription("Toggles the IsActive status (active/deactivate) of a tenant organization.")
            .Produces<TenantDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound)
            .Produces(StatusCodes.Status409Conflict);

        tenants.MapGet("/{id:guid}/clients", GetTenantClients)
            .WithName("GetTenantClients")
            .WithTags("Tenants")
            .WithSummary("Retrieve tenant client profiles (paginated)")
            .WithDescription("Retrieves paginated client and applicant entities who have submitted applications or transactions in this tenant office.")
            .Produces<PaginatedApiResponse<TenantClientDto>>(StatusCodes.Status200OK);

        tenants.MapGet("/{id:guid}/clients/{clientId:guid}", GetTenantClientDetails)
            .WithName("GetTenantClientDetails")
            .WithTags("Tenants")
            .WithSummary("Retrieve detailed client/applicant record for a tenant")
            .WithDescription("Retrieves biographical, corporate, service, and transaction breakdown for a client of this tenant.")
            .Produces<TenantClientDetailsDto>(StatusCodes.Status200OK)
            .Produces(StatusCodes.Status404NotFound);

        tenants.MapGet("/{id:guid}/transactions", GetTenantTransactions)
            .WithName("GetTenantTransactions")
            .WithTags("Tenants")
            .WithSummary("Retrieve tenant regulatory and fee transactions (paginated)")
            .WithDescription("Retrieves paginated financial, permit, and fee transactions recorded for this tenant office.")
            .Produces<PaginatedApiResponse<TenantTransactionDto>>(StatusCodes.Status200OK);

        tenants.MapPost("/verify-membership", VerifyTenantMembership)
            .WithName("VerifyTenantMembership")
            .WithTags("Tenants")
            .WithSummary("Verify staff tenant and region membership")
            .WithDescription("Validates that an authenticated staff member belongs to the selected Regional Office tenant.")
            .Produces<ApiResponse<VerifyStaffSessionDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest)
            .Produces<ApiResponse<VerifyStaffSessionDto>>(StatusCodes.Status403Forbidden);

        tenants.MapGet("/{id:guid}/config", GetTenantConfig)
            .WithName("GetTenantConfigById")
            .WithTags("Tenants")
            .WithSummary("Retrieve tenant regional configuration")
            .WithDescription("Retrieves RCCodeSOA, RCCodeOP, FundCluster, and RequestAndComplaintRouting for a specific tenant.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK);

        tenants.MapPut("/{id:guid}/config", UpdateTenantConfig)
            .WithName("UpdateTenantConfigById")
            .WithTags("Tenants")
            .WithSummary("Update tenant regional configuration")
            .WithDescription("Updates RCCodeSOA, RCCodeOP, FundCluster, and RequestAndComplaintRouting for a specific tenant.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK);

        tenants.MapGet("/config", GetCurrentTenantConfig)
            .WithName("GetCurrentTenantConfig")
            .WithTags("Tenants")
            .WithSummary("Retrieve current tenant regional configuration")
            .WithDescription("Retrieves RCCodeSOA, RCCodeOP, FundCluster, and RequestAndComplaintRouting for the current or default tenant.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK);

        tenants.MapPut("/config", UpdateCurrentTenantConfig)
            .WithName("UpdateCurrentTenantConfig")
            .WithTags("Tenants")
            .WithSummary("Update current tenant regional configuration")
            .WithDescription("Updates RCCodeSOA, RCCodeOP, FundCluster, RequestAndComplaintRouting, AllowManualSoaNumber, and AllowManualOpNumber.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK);

        tenants.MapPatch("/{id:guid}/config/numbering-mode", UpdateTenantNumberingModeById)
            .WithName("UpdateTenantNumberingModeById")
            .WithTags("Tenants")
            .WithSummary("Configure manual SOA and OP numbering mode for a regional tenant")
            .WithDescription("Allows Regional Administrators to enable or disable manual SOA and OP number entry and editing for a specific regional office.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        tenants.MapPatch("/config/numbering-mode", UpdateCurrentTenantNumberingMode)
            .WithName("UpdateCurrentTenantNumberingMode")
            .WithTags("Tenants")
            .WithSummary("Configure manual SOA and OP numbering mode for current regional tenant")
            .WithDescription("Allows Regional Administrators to enable or disable manual SOA and OP number entry and editing for the current regional office.")
            .Produces<ApiResponse<RegionalConfigurationDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        tenants.MapGet("/{id:guid}/service-visibility", GetTenantServiceVisibility)
            .AllowAnonymous()
            .WithName("GetTenantServiceVisibility")
            .WithTags("Tenants")
            .WithSummary("Get service and prerequisite visibility configuration for a tenant")
            .WithDescription("Retrieves hidden service, variant, requirement, and guidance note IDs configured for client-side visibility in a regional office.")
            .Produces<ApiResponse<ServicePrerequisiteVisibilityDto>>(StatusCodes.Status200OK);

        tenants.MapPut("/{id:guid}/service-visibility", UpdateTenantServiceVisibility)
            .WithName("UpdateTenantServiceVisibility")
            .WithTags("Tenants")
            .WithSummary("Update service and prerequisite visibility configuration for a tenant")
            .WithDescription("Saves which services, variants, requirements, and guidance notes are hidden on the client side for a regional office.")
            .Produces<ApiResponse<ServicePrerequisiteVisibilityDto>>(StatusCodes.Status200OK)
            .Produces<HttpValidationProblemDetails>(StatusCodes.Status400BadRequest);

        return group;
    }

    public static async Task<IResult> GetPublicTenantDirectory(IMediator mediator)
    {
        var result = await mediator.Send(new GetPublicTenantDirectoryQuery());
        return Results.Ok(ApiResponse<List<PublicRegionalOfficeDto>>.Success(result));
    }

    [Microsoft.AspNetCore.Authorization.Authorize]
    public static async Task<IResult> GetMyTenantMemberships(IMediator mediator)
    {
        var result = await mediator.Send(new GetMyTenantMembershipsQuery());
        return Results.Ok(result);
    }

    [Microsoft.AspNetCore.Authorization.Authorize]
    public static async Task<IResult> VerifyTenantMembership(
        VerifyStaffSessionCommand command,
        IValidator<VerifyStaffSessionCommand> validator,
        IMediator mediator)
    {
        var validationResult = await validator.ValidateAsync(command);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command);
        if (!result.Succeeded)
        {
            return Results.Json(result, statusCode: StatusCodes.Status403Forbidden);
        }

        return Results.Ok(result);
    }

    [HasPermission(Permissions.CreateTenants)]
    public static async Task<IResult> CreateTenant(
        CreateTenantCommand command,
        IValidator<CreateTenantCommand> validator,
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
            return Results.Created($"/api/v2/tenants/{result.Id}", result);
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    public static async Task<IResult> GetAllTenants(
        IMediator mediator,
        [Microsoft.AspNetCore.Mvc.FromQuery] int pageNumber = 1,
        [Microsoft.AspNetCore.Mvc.FromQuery] int pageSize = 10,
        [Microsoft.AspNetCore.Mvc.FromQuery] string? searchTerm = null,
        [Microsoft.AspNetCore.Mvc.FromQuery] bool? isActive = null)
    {
        var result = await mediator.Send(new GetAllTenantsQuery(pageNumber, pageSize, searchTerm, isActive));
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantById(Guid id, IMediator mediator)
    {
        try
        {
            var result = await mediator.Send(new GetTenantByIdQuery(id));
            return Results.Ok(result);
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { message = $"Tenant with ID '{id}' was not found." });
        }
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateTenant(
        Guid id,
        UpdateTenantCommand command,
        IValidator<UpdateTenantCommand> validator,
        IMediator mediator)
    {
        if (id != command.Id)
        {
            return Results.BadRequest(new { message = "The path ID does not match the request body ID." });
        }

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
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { message = $"Tenant with ID '{id}' was not found." });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.DeleteTenants)]
    public static async Task<IResult> DeleteTenant(Guid id, IMediator mediator)
    {
        try
        {
            await mediator.Send(new DeleteTenantCommand(id));
            return Results.NoContent();
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { message = $"Tenant with ID '{id}' was not found." });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> ToggleTenantActive(Guid id, IMediator mediator)
    {
        try
        {
            var result = await mediator.Send(new ToggleTenantActiveCommand(id));
            return Results.Ok(result);
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { message = $"Tenant with ID '{id}' was not found." });
        }
        catch (InvalidOperationException ex)
        {
            return Results.Conflict(new { message = ex.Message });
        }
    }

    private static IResult CreateTenantDataPrivacyRestrictedResult() =>
        Results.Json(
            new
            {
                code = "TENANT_DATA_PRIVACY_RESTRICTED",
                message = "This regional office has restricted System Admin access to its transaction and operational data."
            },
            statusCode: StatusCodes.Status403Forbidden);

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantClients(
        Guid id,
        IMediator mediator,
        ITenantDataVisibilityService visibilityService,
        ITenantContextService tenantContext,
        CancellationToken cancellationToken,
        int pageNumber = 1,
        int pageSize = 10,
        string? searchTerm = null,
        string? search = null)
    {
        if (!await tenantContext.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            if (id == Guid.Empty || !await tenantContext.IsUserActiveMemberAsync(id, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_ACCESS_FORBIDDEN",
                        message = "Access denied: You can only view client records belonging to your assigned regional office."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        if (!await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(id, cancellationToken))
        {
            return CreateTenantDataPrivacyRestrictedResult();
        }

        var term = !string.IsNullOrWhiteSpace(searchTerm) ? searchTerm : search;
        var result = await mediator.Send(new GetTenantClientsQuery(id, term, pageNumber, pageSize), cancellationToken);
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantClientDetails(
        Guid id,
        Guid clientId,
        IMediator mediator,
        ITenantDataVisibilityService visibilityService,
        ITenantContextService tenantContext,
        CancellationToken cancellationToken)
    {
        if (!await tenantContext.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            if (id == Guid.Empty || !await tenantContext.IsUserActiveMemberAsync(id, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_ACCESS_FORBIDDEN",
                        message = "Access denied: You can only view client details belonging to your assigned regional office."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        if (!await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(id, cancellationToken))
        {
            return CreateTenantDataPrivacyRestrictedResult();
        }

        var result = await mediator.Send(new GetTenantClientDetailsQuery(id, clientId), cancellationToken);
        if (result == null)
        {
            return Results.NotFound(new { message = $"Client record with ID '{clientId}' not found in this tenant." });
        }
        return Results.Ok(result);
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantConfig(
        Guid id,
        IRegionalConfigurationService configService,
        CancellationToken cancellationToken)
    {
        var result = await configService.GetConfigurationAsync(id, cancellationToken);
        return Results.Ok(ApiResponse<RegionalConfigurationDto>.Success(result));
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateTenantConfig(
        Guid id,
        RegionalConfigurationDto command,
        IValidator<RegionalConfigurationDto> validator,
        IRegionalConfigurationService configService,
        ITenantDataVisibilityService visibilityService,
        CancellationToken cancellationToken)
    {
        command.TenantId = id;
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var existingConfig = await configService.GetConfigurationAsync(id, cancellationToken);
        var resolvedTenantId = existingConfig.TenantId != Guid.Empty ? existingConfig.TenantId : id;
        if (command.AllowSystemAdminDataVisibility != existingConfig.AllowSystemAdminDataVisibility &&
            !await visibilityService.CanCurrentUserModifySystemAdminVisibilityAsync(resolvedTenantId, cancellationToken))
        {
            return Results.Json(
                new
                {
                    code = "TENANT_DATA_PRIVACY_ADMIN_ONLY",
                    message = "Only an active Regional Administrator of this regional office can change System Admin data visibility settings."
                },
                statusCode: StatusCodes.Status403Forbidden);
        }

        var result = await configService.UpdateConfigurationAsync(command, cancellationToken);
        return Results.Ok(ApiResponse<RegionalConfigurationDto>.Success(result));
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetCurrentTenantConfig(
        [FromQuery] Guid? tenantId,
        IRegionalConfigurationService configService,
        ITenantContextService tenantContext,
        CancellationToken cancellationToken)
    {
        var targetTenantId = tenantId.HasValue && tenantId.Value != Guid.Empty
            ? tenantId.Value
            : (tenantContext.TenantId ?? Guid.Empty);
        var result = await configService.GetConfigurationAsync(targetTenantId, cancellationToken);
        return Results.Ok(ApiResponse<RegionalConfigurationDto>.Success(result));
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateCurrentTenantConfig(
        RegionalConfigurationDto command,
        IValidator<RegionalConfigurationDto> validator,
        IRegionalConfigurationService configService,
        ITenantContextService tenantContext,
        ITenantDataVisibilityService visibilityService,
        CancellationToken cancellationToken)
    {
        if (command.TenantId == Guid.Empty)
        {
            command.TenantId = tenantContext.TenantId ?? Guid.Empty;
        }
        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var existingConfig = await configService.GetConfigurationAsync(command.TenantId, cancellationToken);
        var resolvedTenantId = existingConfig.TenantId != Guid.Empty ? existingConfig.TenantId : command.TenantId;
        if (command.AllowSystemAdminDataVisibility != existingConfig.AllowSystemAdminDataVisibility &&
            !await visibilityService.CanCurrentUserModifySystemAdminVisibilityAsync(resolvedTenantId, cancellationToken))
        {
            return Results.Json(
                new
                {
                    code = "TENANT_DATA_PRIVACY_ADMIN_ONLY",
                    message = "Only an active Regional Administrator of this regional office can change System Admin data visibility settings."
                },
                statusCode: StatusCodes.Status403Forbidden);
        }

        var result = await configService.UpdateConfigurationAsync(command, cancellationToken);
        return Results.Ok(ApiResponse<RegionalConfigurationDto>.Success(result));
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateTenantNumberingModeById(
        Guid id,
        [FromBody] UpdateTenantNumberingModeRequest request,
        IValidator<UpdateTenantNumberingModeCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new UpdateTenantNumberingModeCommand(
            TenantId: id,
            AllowManualSoaNumber: request.AllowManualSoaNumber,
            AllowManualOpNumber: request.AllowManualOpNumber,
            RcCodeSoa: request.RcCodeSoa,
            RcCodeOp: request.RcCodeOp);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateCurrentTenantNumberingMode(
        [FromBody] UpdateTenantNumberingModeRequest request,
        IValidator<UpdateTenantNumberingModeCommand> validator,
        IMediator mediator,
        ITenantContextService tenantContext,
        CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
            ? request.TenantId.Value
            : (tenantContext.TenantId ?? Guid.Empty);

        var command = new UpdateTenantNumberingModeCommand(
            TenantId: resolvedTenantId,
            AllowManualSoaNumber: request.AllowManualSoaNumber,
            AllowManualOpNumber: request.AllowManualOpNumber,
            RcCodeSoa: request.RcCodeSoa,
            RcCodeOp: request.RcCodeOp);

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    public static async Task<IResult> GetTenantServiceVisibility(
        Guid id,
        IRegionalConfigurationService configService,
        CancellationToken cancellationToken)
    {
        var result = await configService.GetServiceVisibilityAsync(id, cancellationToken);
        return Results.Ok(ApiResponse<ServicePrerequisiteVisibilityDto>.Success(result));
    }

    [HasPermission(Permissions.UpdateTenants)]
    public static async Task<IResult> UpdateTenantServiceVisibility(
        Guid id,
        [FromBody] UpdateTenantServiceVisibilityRequest request,
        IValidator<UpdateTenantServiceVisibilityCommand> validator,
        IMediator mediator,
        CancellationToken cancellationToken)
    {
        var command = new UpdateTenantServiceVisibilityCommand(
            TenantId: id,
            HiddenServiceIds: request.HiddenServiceIds ?? new List<Guid>(),
            HiddenVariantIds: request.HiddenVariantIds ?? new List<Guid>(),
            HiddenRequirementIds: request.HiddenRequirementIds ?? new List<Guid>(),
            HiddenNoteIds: request.HiddenNoteIds ?? new List<Guid>());

        var validationResult = await validator.ValidateAsync(command, cancellationToken);
        if (!validationResult.IsValid)
        {
            return Results.ValidationProblem(validationResult.ToDictionary());
        }

        var result = await mediator.Send(command, cancellationToken);
        return result.Succeeded ? Results.Ok(result) : Results.BadRequest(result);
    }

    [HasPermission(Permissions.ReadTenants)]
    public static async Task<IResult> GetTenantTransactions(
        Guid id,
        IMediator mediator,
        ITenantDataVisibilityService visibilityService,
        ITenantContextService tenantContext,
        CancellationToken cancellationToken,
        int pageNumber = 1,
        int pageSize = 10,
        string? searchTerm = null,
        string? search = null)
    {
        if (!await tenantContext.IsCurrentUserSuperAdminAsync(cancellationToken))
        {
            if (id == Guid.Empty || !await tenantContext.IsUserActiveMemberAsync(id, cancellationToken))
            {
                return Results.Json(
                    new
                    {
                        code = "TENANT_ACCESS_FORBIDDEN",
                        message = "Access denied: You can only view transactions belonging to your assigned regional office."
                    },
                    statusCode: StatusCodes.Status403Forbidden);
            }
        }

        if (!await visibilityService.CanCurrentUserViewTenantOperationalDataAsync(id, cancellationToken))
        {
            return CreateTenantDataPrivacyRestrictedResult();
        }

        var term = !string.IsNullOrWhiteSpace(searchTerm) ? searchTerm : search;
        var result = await mediator.Send(new GetTenantTransactionsQuery(id, term, pageNumber, pageSize), cancellationToken);
        return Results.Ok(result);
    }
}

public record UpdateTenantNumberingModeRequest(
    bool AllowManualSoaNumber,
    bool AllowManualOpNumber,
    Guid? TenantId = null,
    string? RcCodeSoa = null,
    string? RcCodeOp = null);

public record UpdateTenantServiceVisibilityRequest(
    List<Guid>? HiddenServiceIds = null,
    List<Guid>? HiddenVariantIds = null,
    List<Guid>? HiddenRequirementIds = null,
    List<Guid>? HiddenNoteIds = null);

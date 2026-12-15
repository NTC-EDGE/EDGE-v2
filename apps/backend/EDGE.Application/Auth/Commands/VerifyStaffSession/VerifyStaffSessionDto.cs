using System;
using System.Collections.Generic;

namespace EDGE.Application.Auth.Commands.VerifyStaffSession;

public record VerifyStaffSessionDto(
    Guid UserId,
    string Email,
    Guid TenantId,
    string TenantName,
    string RegionCode,
    string RegionName,
    bool IsAuthorized,
    List<string> AssignedRoles,
    List<string> EffectivePermissions,
    bool IsSuperAdmin = false,
    string? FullName = null,
    string? FirstName = null,
    string? MiddleName = null,
    string? LastName = null,
    string? Suffix = null,
    List<string>? AssignedRoleKeys = null
);

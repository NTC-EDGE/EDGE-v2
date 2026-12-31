using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Domain.Entities;

namespace EDGE.Application.Common.Helpers;

/// <summary>
/// Authoritative eligibility rules ensuring Chat and Meet are restricted exclusively to
/// active, non-vacant, non-client internal regional officers (TenantMembers with an active TenantId).
/// </summary>
public static class TenantParticipantPolicyHelper
{
    public const string OfficerAccessRequiredMessage =
        "Only active internal regional officers can access Chat and Meet.";

    public const string NonMemberParticipantRejectedMessage =
        "Only active regional staff members can be added to chats or meetings.";

    public static bool IsEligibleTenantMember(TenantMember? membership)
    {
        if (membership == null) return false;
        if (membership.IsDeleted || membership.IsVacant) return false;
        if (membership.TenantId == Guid.Empty) return false;
        if (!membership.UserId.HasValue || membership.UserId.Value == Guid.Empty) return false;
        if (membership.Tenant != null && (membership.Tenant.IsDeleted || !membership.Tenant.IsActive)) return false;
        if (membership.Role == null || membership.Role.IsDeleted) return false;

        return !GetMembersByTenantQueryHandler.IsExcludedNonEmployeeRole(
            membership.Role.Key,
            membership.Role.Name);
    }

    public static TenantMember? SelectPrimaryEligibleMembership(
        IEnumerable<TenantMember>? memberships,
        Guid? preferredTenantId = null)
    {
        if (memberships == null) return null;

        var eligible = memberships.Where(IsEligibleTenantMember).ToList();
        if (eligible.Count == 0) return null;

        if (preferredTenantId.HasValue && preferredTenantId.Value != Guid.Empty)
        {
            var preferred = eligible.FirstOrDefault(m => m.TenantId == preferredTenantId.Value);
            if (preferred != null) return preferred;
        }

        return eligible[0];
    }

    public static bool IsEligibleInternalOfficer(
        User? user,
        IEnumerable<TenantMember>? memberships)
    {
        if (user == null || user.IsDeleted) return false;
        if (user.IsSuperAdmin) return true;

        if (SelectPrimaryEligibleMembership(memberships) != null)
        {
            return true;
        }

        return SelectPrimaryEligibleMembership(user.TenantMemberships) != null;
    }
}

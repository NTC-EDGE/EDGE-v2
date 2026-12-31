using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Domain.Authorization;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;
using EDGE.Infrastructure.Services;

namespace EDGE.Infrastructure.Persistence;

public static class RolePermissionDataSeeder
{
    public static async Task SeedAsync(
        ApplicationDbContext context,
        bool forceResetPermissions = true,
        IClerkUserService? clerkUserService = null,
        ILogger? logger = null,
        bool throwOnPartialFailure = false,
        bool seedDemoUsers = true)
    {
        var staticDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        // ── 1. Seed Default Tenant ────────────────────────────────────────────────
        var defaultTenantId = SeedConstants.DefaultTenantId;
        if (!await context.Tenants.AnyAsync(t => t.Id == defaultTenantId))
        {
            var defaultTenant = new Tenant
            {
                Id = defaultTenantId,
                Name = "NTC Central Office",
                Code = "NTC-CENTRAL",
                Description = "National Telecommunications Commission Main Office",
                IsActive = true,
                RegionId = SeedConstants.CentralRegionId,
                CreatedAt = staticDate
            };
            try
            {
                await context.Tenants.AddAsync(defaultTenant);
                await context.SaveChangesAsync();
            }
            catch (Exception ex) when (ex is DbUpdateException || ex.InnerException is PostgresException)
            {
                context.Entry(defaultTenant).State = EntityState.Detached;
            }
        }

        // ── 2. Seed Roles (Idempotent per role with duplicate key catch) ──────────
        var superAdminRoleId       = SeedConstants.Roles.SuperAdminRoleId;
        var clientRoleId           = SeedConstants.Roles.ClientRoleId;
        var evaluatorRoleId        = SeedConstants.Roles.EvaluatorRoleId;
        var chiefEodRoleId         = SeedConstants.Roles.ChiefEodRoleId;
        var accountantRoleId       = SeedConstants.Roles.AccountantRoleId;
        var cashierRoleId          = SeedConstants.Roles.CashierRoleId;
        var adminRoleId            = SeedConstants.Roles.AdminRoleId;
        var regionalDirectorRoleId = SeedConstants.Roles.RegionalDirectorRoleId;
        var legalRoleId            = SeedConstants.Roles.LegalRoleId;

        var defaultRoles = new List<Role>
        {
            new() { Id = superAdminRoleId,       TenantId = null, IsSystemRole = true,  Name = "Super Administrator", Key = "superadmin",        Description = "System-wide administrator with full root access",     CreatedAt = staticDate },
            new() { Id = adminRoleId,            TenantId = null, IsSystemRole = false, Name = "Administrator",       Key = "admin",             Description = "Tenant / Regional administrator with full office access", CreatedAt = staticDate },
            new() { Id = regionalDirectorRoleId, TenantId = null, IsSystemRole = false, Name = "Regional Director",   Key = "regional_director", Description = "Regional executive authority and final approver",     CreatedAt = staticDate },
            new() { Id = chiefEodRoleId,         TenantId = null, IsSystemRole = false, Name = "Chief of EOD",        Key = "chief_of_eod",      Description = "Chief of Enforcement and Operations Division",        CreatedAt = staticDate },
            new() { Id = legalRoleId,            TenantId = null, IsSystemRole = false, Name = "Legal Officer",       Key = "legal",             Description = "Legal and compliance officer",                        CreatedAt = staticDate },
            new() { Id = accountantRoleId,       TenantId = null, IsSystemRole = false, Name = "Accountant",          Key = "accountant",        Description = "Financial and billing administrator",                 CreatedAt = staticDate },
            new() { Id = cashierRoleId,          TenantId = null, IsSystemRole = false, Name = "Cashier",             Key = "cashier",           Description = "Payment collection and receipt administrator",        CreatedAt = staticDate },
            new() { Id = evaluatorRoleId,        TenantId = null, IsSystemRole = false, Name = "Evaluator",           Key = "evaluator",         Description = "Staff reviewer and application evaluator",            CreatedAt = staticDate },
            new() { Id = clientRoleId,           TenantId = null, IsSystemRole = false, Name = "Client",              Key = "client",            Description = "External portal user and public applicant",           CreatedAt = staticDate },
        };

        foreach (var role in defaultRoles)
        {
            var existingRole = await context.Roles.FirstOrDefaultAsync(r => r.Id == role.Id || r.Key == role.Key);
            if (existingRole == null)
            {
                try
                {
                    await context.Roles.AddAsync(role);
                    await context.SaveChangesAsync();
                }
                catch (Exception ex) when (ex is DbUpdateException || ex.InnerException is PostgresException)
                {
                    context.Entry(role).State = EntityState.Detached;
                }
            }
            else if (existingRole.TenantId != null && defaultRoles.Any(d => d.Key == existingRole.Key))
            {
                existingRole.TenantId = null;
                await context.SaveChangesAsync();
            }
        }

        // Fetch actual role mappings from database
        var dbRoles = await context.Roles.AsNoTracking().ToListAsync();
        var roleKeyToIdMap = dbRoles.ToDictionary(r => r.Key.ToLowerInvariant(), r => r.Id);

        var actualSuperAdminRoleId       = roleKeyToIdMap.GetValueOrDefault("superadmin", superAdminRoleId);
        var actualClientRoleId           = roleKeyToIdMap.GetValueOrDefault("client", clientRoleId);
        var actualEvaluatorRoleId        = roleKeyToIdMap.GetValueOrDefault("evaluator", evaluatorRoleId);
        var actualChiefEodRoleId         = roleKeyToIdMap.GetValueOrDefault("chief_of_eod", roleKeyToIdMap.GetValueOrDefault("higherups", chiefEodRoleId));
        var actualRegionalDirectorRoleId = roleKeyToIdMap.GetValueOrDefault("regional_director", regionalDirectorRoleId);
        var actualLegalRoleId            = roleKeyToIdMap.GetValueOrDefault("legal", legalRoleId);
        var actualAccountantRoleId       = roleKeyToIdMap.GetValueOrDefault("accountant", accountantRoleId);
        var actualCashierRoleId          = roleKeyToIdMap.GetValueOrDefault("cashier", cashierRoleId);
        var actualAdminRoleId            = roleKeyToIdMap.GetValueOrDefault("admin", adminRoleId);

        var seedRoleIds = new List<Guid>
        {
            actualSuperAdminRoleId,
            actualClientRoleId,
            actualEvaluatorRoleId,
            actualChiefEodRoleId,
            actualRegionalDirectorRoleId,
            actualLegalRoleId,
            actualAccountantRoleId,
            actualCashierRoleId,
            actualAdminRoleId
        };

        if (forceResetPermissions)
        {
            var validKeys = Permissions.AllKeys.ToList();
            var invalidOrSeededRolePermissions = await context.RolePermissions
                .Where(rp => seedRoleIds.Contains(rp.RoleId) || !validKeys.Contains(rp.PermissionKey))
                .ToListAsync();

            if (invalidOrSeededRolePermissions.Count > 0)
            {
                context.RolePermissions.RemoveRange(invalidOrSeededRolePermissions);
                await context.SaveChangesAsync();
            }
        }

        // ── 3. Seed RolePermissions ───────────────────────────────────────────────
        var targetRolePermissions = new List<(Guid RoleId, string PermissionKey)>
        {
            // Client (Public Applicant)
            (actualClientRoleId, Permissions.ReadTenants),
            (actualClientRoleId, Permissions.ReadRoles),
            (actualClientRoleId, Permissions.SubmitApplication),
            (actualClientRoleId, Permissions.ViewOwnApplications),
            (actualClientRoleId, Permissions.ReadApplication),
            (actualClientRoleId, Permissions.ReadServices),
            (actualClientRoleId, Permissions.ReadRequirements),
            (actualClientRoleId, Permissions.UploadStorage),
            (actualClientRoleId, Permissions.ReadStorage),
            (actualClientRoleId, Permissions.DownloadStorage),
            (actualClientRoleId, Permissions.ReadSchedules),
            (actualClientRoleId, Permissions.ReadServiceVariantElements),
            (actualClientRoleId, Permissions.ReadChat),
            (actualClientRoleId, Permissions.SendChat),
            (actualClientRoleId, Permissions.ReadMeetings),
            (actualClientRoleId, Permissions.ReceiptsRead),

            // Evaluator (Frontline Staff Evaluator)
            (actualEvaluatorRoleId, Permissions.ReadTenants),
            (actualEvaluatorRoleId, Permissions.ReadRoles),
            (actualEvaluatorRoleId, Permissions.ReadUsers),
            (actualEvaluatorRoleId, Permissions.SubmitApplication),
            (actualEvaluatorRoleId, Permissions.ViewAllApplications),
            (actualEvaluatorRoleId, Permissions.ViewOwnApplications),
            (actualEvaluatorRoleId, Permissions.ReadApplication),
            (actualEvaluatorRoleId, Permissions.UpdateApplication),
            (actualEvaluatorRoleId, Permissions.EvaluateApplication),
            (actualEvaluatorRoleId, Permissions.IssueApplication),
            (actualEvaluatorRoleId, Permissions.CreateBilling),
            (actualEvaluatorRoleId, Permissions.ReturnSoa),
            (actualEvaluatorRoleId, Permissions.ReadServices),
            (actualEvaluatorRoleId, Permissions.ReadRequirements),
            (actualEvaluatorRoleId, Permissions.ReadStorage),
            (actualEvaluatorRoleId, Permissions.DownloadStorage),
            (actualEvaluatorRoleId, Permissions.UploadStorage),
            (actualEvaluatorRoleId, Permissions.ReadServiceNotes),
            (actualEvaluatorRoleId, Permissions.CreateServiceNotes),
            (actualEvaluatorRoleId, Permissions.UpdateServiceNotes),
            (actualEvaluatorRoleId, Permissions.ReadSoaNotes),
            (actualEvaluatorRoleId, Permissions.CreateSoaNotes),
            (actualEvaluatorRoleId, Permissions.UpdateSoaNotes),
            (actualEvaluatorRoleId, Permissions.DeleteSoaNotes),
            (actualEvaluatorRoleId, Permissions.ReadSchedules),
            (actualEvaluatorRoleId, Permissions.ReadChat),
            (actualEvaluatorRoleId, Permissions.CreateChat),
            (actualEvaluatorRoleId, Permissions.ManageChatParticipants),
            (actualEvaluatorRoleId, Permissions.ReceiptsRead),
            (actualEvaluatorRoleId, Permissions.SendChat),
            (actualEvaluatorRoleId, Permissions.ReadMeetings),
            (actualEvaluatorRoleId, Permissions.CreateMeetings),
            (actualEvaluatorRoleId, Permissions.ManageMeetingParticipants),
            (actualEvaluatorRoleId, Permissions.ManageMeetingHostControls),

            // Chief of EOD (Enforcement & Operations Division Head)
            (actualChiefEodRoleId, Permissions.ReadTenants),
            (actualChiefEodRoleId, Permissions.ReadRoles),
            (actualChiefEodRoleId, Permissions.ReadUsers),
            (actualChiefEodRoleId, Permissions.ViewAllApplications),
            (actualChiefEodRoleId, Permissions.ViewOwnApplications),
            (actualChiefEodRoleId, Permissions.ReadApplication),
            (actualChiefEodRoleId, Permissions.UpdateApplication),
            (actualChiefEodRoleId, Permissions.EvaluateApplication),
            (actualChiefEodRoleId, Permissions.ApproveApplication),
            (actualChiefEodRoleId, Permissions.IssueApplication),
            (actualChiefEodRoleId, Permissions.CreateBilling),
            (actualChiefEodRoleId, Permissions.ApproveSoa),
            (actualChiefEodRoleId, Permissions.ReturnSoa),
            (actualChiefEodRoleId, Permissions.ReadServices),
            (actualChiefEodRoleId, Permissions.ReadRequirements),
            (actualChiefEodRoleId, Permissions.ReadStorage),
            (actualChiefEodRoleId, Permissions.DownloadStorage),
            (actualChiefEodRoleId, Permissions.UploadStorage),
            (actualChiefEodRoleId, Permissions.ReceiptsRead),
            (actualChiefEodRoleId, Permissions.ReadServiceNotes),
            (actualChiefEodRoleId, Permissions.ReadSoaNotes),
            (actualChiefEodRoleId, Permissions.CreateSoaNotes),
            (actualChiefEodRoleId, Permissions.UpdateSoaNotes),
            (actualChiefEodRoleId, Permissions.DeleteSoaNotes),
            (actualChiefEodRoleId, Permissions.ReadSchedules),
            (actualChiefEodRoleId, Permissions.ReadChat),
            (actualChiefEodRoleId, Permissions.CreateChat),
            (actualChiefEodRoleId, Permissions.ManageChatParticipants),
            (actualChiefEodRoleId, Permissions.SendChat),
            (actualChiefEodRoleId, Permissions.ReadMeetings),
            (actualChiefEodRoleId, Permissions.CreateMeetings),
            (actualChiefEodRoleId, Permissions.ManageMeetingParticipants),
            (actualChiefEodRoleId, Permissions.ManageMeetingHostControls),

            // Regional Director (Regional Executive Authority & Approver)
            (actualRegionalDirectorRoleId, Permissions.ReadTenants),
            (actualRegionalDirectorRoleId, Permissions.UpdateTenants),
            (actualRegionalDirectorRoleId, Permissions.ReadRoles),
            (actualRegionalDirectorRoleId, Permissions.CreateRoles),
            (actualRegionalDirectorRoleId, Permissions.UpdateRoles),
            (actualRegionalDirectorRoleId, Permissions.DeleteRoles),
            (actualRegionalDirectorRoleId, Permissions.AssignRolePermissions),
            (actualRegionalDirectorRoleId, Permissions.RevokeRolePermissions),
            (actualRegionalDirectorRoleId, Permissions.ReadUsers),
            (actualRegionalDirectorRoleId, Permissions.CreateUsers),
            (actualRegionalDirectorRoleId, Permissions.UpdateUsers),
            (actualRegionalDirectorRoleId, Permissions.ManageUsers),
            (actualRegionalDirectorRoleId, Permissions.ViewAllApplications),
            (actualRegionalDirectorRoleId, Permissions.ViewOwnApplications),
            (actualRegionalDirectorRoleId, Permissions.ReadApplication),
            (actualRegionalDirectorRoleId, Permissions.UpdateApplication),
            (actualRegionalDirectorRoleId, Permissions.EvaluateApplication),
            (actualRegionalDirectorRoleId, Permissions.ApproveApplication),
            (actualRegionalDirectorRoleId, Permissions.IssueApplication),
            (actualRegionalDirectorRoleId, Permissions.CreateBilling),
            (actualRegionalDirectorRoleId, Permissions.ApproveSoa),
            (actualRegionalDirectorRoleId, Permissions.ReturnSoa),
            (actualRegionalDirectorRoleId, Permissions.ReadServices),
            (actualRegionalDirectorRoleId, Permissions.ReadRequirements),
            (actualRegionalDirectorRoleId, Permissions.ReadStorage),
            (actualRegionalDirectorRoleId, Permissions.DownloadStorage),
            (actualRegionalDirectorRoleId, Permissions.UploadStorage),
            (actualRegionalDirectorRoleId, Permissions.ReadServiceNotes),
            (actualRegionalDirectorRoleId, Permissions.ReadSoaNotes),
            (actualRegionalDirectorRoleId, Permissions.CreateSoaNotes),
            (actualRegionalDirectorRoleId, Permissions.UpdateSoaNotes),
            (actualRegionalDirectorRoleId, Permissions.DeleteSoaNotes),
            (actualRegionalDirectorRoleId, Permissions.ReadSchedules),
            (actualRegionalDirectorRoleId, Permissions.CreateSchedules),
            (actualRegionalDirectorRoleId, Permissions.UpdateSchedules),
            (actualRegionalDirectorRoleId, Permissions.DeleteSchedules),
            (actualRegionalDirectorRoleId, Permissions.PublishSchedules),
            (actualRegionalDirectorRoleId, Permissions.ReceiptsRead),
            (actualRegionalDirectorRoleId, Permissions.ReadChat),
            (actualRegionalDirectorRoleId, Permissions.CreateChat),
            (actualRegionalDirectorRoleId, Permissions.ManageChatParticipants),
            (actualRegionalDirectorRoleId, Permissions.SendChat),
            (actualRegionalDirectorRoleId, Permissions.ReadMeetings),
            (actualRegionalDirectorRoleId, Permissions.CreateMeetings),
            (actualRegionalDirectorRoleId, Permissions.ManageMeetingParticipants),
            (actualRegionalDirectorRoleId, Permissions.ManageMeetingHostControls),
            (actualRegionalDirectorRoleId, Permissions.ManageAnnouncements),
            (actualRegionalDirectorRoleId, Permissions.ViewAuditLogs),
            (actualRegionalDirectorRoleId, Permissions.ManageTenantMembers),

            // Legal Officer (Compliance & Legal Reviews)
            (actualLegalRoleId, Permissions.ReadTenants),
            (actualLegalRoleId, Permissions.ReadRoles),
            (actualLegalRoleId, Permissions.ReadUsers),
            (actualLegalRoleId, Permissions.ViewAllApplications),
            (actualLegalRoleId, Permissions.ViewOwnApplications),
            (actualLegalRoleId, Permissions.ReadApplication),
            (actualLegalRoleId, Permissions.UpdateApplication),
            (actualLegalRoleId, Permissions.ApproveApplication),
            (actualLegalRoleId, Permissions.EvaluateApplication),
            (actualLegalRoleId, Permissions.ReadServices),
            (actualLegalRoleId, Permissions.ReadRequirements),
            (actualLegalRoleId, Permissions.ReadStorage),
            (actualLegalRoleId, Permissions.DownloadStorage),
            (actualLegalRoleId, Permissions.ReadServiceNotes),
            (actualLegalRoleId, Permissions.ReadChat),
            (actualLegalRoleId, Permissions.CreateChat),
            (actualLegalRoleId, Permissions.ManageChatParticipants),
            (actualLegalRoleId, Permissions.SendChat),
            (actualLegalRoleId, Permissions.ReadMeetings),
            (actualLegalRoleId, Permissions.CreateMeetings),
            (actualLegalRoleId, Permissions.ManageMeetingParticipants),
            (actualLegalRoleId, Permissions.ManageMeetingHostControls),

            // Accountant (Billing & Financial Reviews)
            (actualAccountantRoleId, Permissions.ReadTenants),
            (actualAccountantRoleId, Permissions.ReadRoles),
            (actualAccountantRoleId, Permissions.ReadUsers),
            (actualAccountantRoleId, Permissions.ViewAllApplications),
            (actualAccountantRoleId, Permissions.ViewOwnApplications),
            (actualAccountantRoleId, Permissions.ReadApplication),
            (actualAccountantRoleId, Permissions.UpdateApplication),
            (actualAccountantRoleId, Permissions.CreateBilling),
            (actualAccountantRoleId, Permissions.ApproveSoa),
            (actualAccountantRoleId, Permissions.ReturnSoa),
            (actualAccountantRoleId, Permissions.ReadServices),
            (actualAccountantRoleId, Permissions.ReadRequirements),
            (actualAccountantRoleId, Permissions.ReadStorage),
            (actualAccountantRoleId, Permissions.DownloadStorage),
            (actualAccountantRoleId, Permissions.UploadStorage),
            (actualAccountantRoleId, Permissions.ReadSoaNotes),
            (actualAccountantRoleId, Permissions.ReceiptsRead),
            (actualAccountantRoleId, Permissions.ReadChat),
            (actualAccountantRoleId, Permissions.CreateChat),
            (actualAccountantRoleId, Permissions.ManageChatParticipants),
            (actualAccountantRoleId, Permissions.SendChat),
            (actualAccountantRoleId, Permissions.ReadMeetings),
            (actualAccountantRoleId, Permissions.CreateMeetings),
            (actualAccountantRoleId, Permissions.ManageMeetingParticipants),
            (actualAccountantRoleId, Permissions.ManageMeetingHostControls),

            // Cashier (Payments & Official Receipts)
            (actualCashierRoleId, Permissions.ReadTenants),
            (actualCashierRoleId, Permissions.ReadRoles),
            (actualCashierRoleId, Permissions.ReadUsers),
            (actualCashierRoleId, Permissions.ViewAllApplications),
            (actualCashierRoleId, Permissions.ViewOwnApplications),
            (actualCashierRoleId, Permissions.ReadApplication),
            (actualCashierRoleId, Permissions.UpdateApplication),
            (actualCashierRoleId, Permissions.CollectPayment),
            (actualCashierRoleId, Permissions.ReturnOp),
            (actualCashierRoleId, Permissions.CreateBilling),
            (actualCashierRoleId, Permissions.ReadServices),
            (actualCashierRoleId, Permissions.ReadRequirements),
            (actualCashierRoleId, Permissions.ReadStorage),
            (actualCashierRoleId, Permissions.DownloadStorage),
            (actualCashierRoleId, Permissions.UploadStorage),
            (actualCashierRoleId, Permissions.ReceiptsRead),
            (actualCashierRoleId, Permissions.ReceiptsBundleEntry),
            (actualCashierRoleId, Permissions.ReceiptsIssue),
            (actualCashierRoleId, Permissions.ReceiptsEdit),
            (actualCashierRoleId, Permissions.ReceiptsCancel),
            (actualCashierRoleId, Permissions.ReceiptsDeposit),
            (actualCashierRoleId, Permissions.BankAccountsManage),
            (actualCashierRoleId, Permissions.CashierReports),
            (actualCashierRoleId, Permissions.ReadChat),
            (actualCashierRoleId, Permissions.CreateChat),
            (actualCashierRoleId, Permissions.ManageChatParticipants),
            (actualCashierRoleId, Permissions.SendChat),
            (actualCashierRoleId, Permissions.ReadMeetings),
            (actualCashierRoleId, Permissions.CreateMeetings),
            (actualCashierRoleId, Permissions.ManageMeetingParticipants),
            (actualCashierRoleId, Permissions.ManageMeetingHostControls),
        };

        // SuperAdmin receives all permissions (Internal + SystemAdmin).
        // Regional/Tenant Administrator receives all Internal (regional-scoped) permissions so it follows DB RBAC cleanly without leaking global SystemAdmin rights.
        foreach (var permKey in Permissions.AllKeys)
        {
            targetRolePermissions.Add((actualSuperAdminRoleId, permKey));
        }

        foreach (var permDef in Permissions.InternalPermissions)
        {
            targetRolePermissions.Add((actualAdminRoleId, permDef.Key));
        }

        // Ensure every role in the database (including custom tenant roles) has ReadTenants permission,
        // and every internal staff role (non-client) can access Chat and Meetings.
        var collaborationPermissions = new[]
        {
            Permissions.ReadChat,
            Permissions.CreateChat,
            Permissions.ManageChatParticipants,
            Permissions.SendChat,
            Permissions.ReadMeetings,
            Permissions.CreateMeetings,
            Permissions.ManageMeetingParticipants,
            Permissions.ManageMeetingHostControls,
        };

        foreach (var dbRole in dbRoles)
        {
            targetRolePermissions.Add((dbRole.Id, Permissions.ReadTenants));
            if (!GetMembersByTenantQueryHandler.IsExcludedNonEmployeeRole(dbRole.Key, dbRole.Name))
            {
                foreach (var collabPerm in collaborationPermissions)
                {
                    targetRolePermissions.Add((dbRole.Id, collabPerm));
                }
            }
        }

        var uniqueTargetRolePermissions = targetRolePermissions.Distinct().ToList();

        var existingInDb = await context.RolePermissions
            .IgnoreQueryFilters()
            .ToListAsync();
        var existingMap = existingInDb.ToDictionary(rp => (rp.RoleId, rp.PermissionKey));

        foreach (var (roleId, permKey) in uniqueTargetRolePermissions)
        {
            if (existingMap.TryGetValue((roleId, permKey), out var existingRp))
            {
                if (existingRp.IsDeleted)
                {
                    existingRp.IsDeleted = false;
                    existingRp.IsDeletedBy = string.Empty;
                    existingRp.LastModifiedAt = staticDate;
                }
            }
            else
            {
                var rpEntity = new RolePermission
                {
                    Id = Guid.NewGuid(),
                    RoleId = roleId,
                    PermissionKey = permKey,
                    CreatedAt = staticDate
                };
                context.RolePermissions.Add(rpEntity);
            }
        }
        await context.SaveChangesAsync();

        // ── 4. Seed Users ─────────────────────────────────────────────────────────
        var defaultUsers = new List<User>
        {
            new() { Id = SeedConstants.Users.SuperAdminUserId, AuthUserId = "user_superadmin123", Email = "superadmin@ntcedge.com", FirstName = "Super", LastName = "Administrator", IsSuperAdmin = true, CreatedAt = staticDate },
        };

        if (seedDemoUsers)
        {
            defaultUsers.AddRange(new List<User>
            {
                new() { Id = SeedConstants.Users.ClientUserId, AuthUserId = "user_client123", Email = "client@ntcedge.com", FirstName = "John", LastName = "Client", AccountType = ApplicantType.Individual, IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.LiaisonUserId, AuthUserId = "user_liaison123", Email = "rdizon@apexconsulting.ph", FirstName = "Engr. Ricardo", LastName = "Dizon (Liaison Representative)", AccountType = ApplicantType.Company, IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.EvaluatorUserId, AuthUserId = "user_evaluator123", Email = "evaluator@ntcedge.com", FirstName = "Jane", LastName = "Evaluator", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.ChiefEodUserId, AuthUserId = "user_chiefeod123", Email = "chiefeod@ntcedge.com", FirstName = "Engr. Roberto", LastName = "Chief (EOD)", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.AccountantUserId, AuthUserId = "user_accountant123", Email = "accountant@ntcedge.com", FirstName = "Alice", LastName = "Accountant", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.CashierUserId, AuthUserId = "user_cashier123", Email = "cashier@ntcedge.com", FirstName = "Bob", LastName = "Cashier", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.RegionalDirectorUserId, AuthUserId = "user_director123", Email = "director@ntcedge.com", FirstName = "Director", LastName = "Regional", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.LegalUserId, AuthUserId = "user_legal123", Email = "legal@ntcedge.com", FirstName = "Atty. Clara", LastName = "Legal", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.AdminUserId, AuthUserId = "user_admin123", Email = "admin@ntcedge.com", FirstName = "Regional", LastName = "Admin", IsSuperAdmin = false, CreatedAt = staticDate },
                new() { Id = SeedConstants.Users.LegacyHigherUpsUserId, AuthUserId = "user_higherups123", Email = "higherups@ntcedge.com", FirstName = "Chief", LastName = "Officer (Legacy)", IsSuperAdmin = false, CreatedAt = staticDate },
            });
        }

        foreach (var user in defaultUsers)
        {
            user.Email = user.Email.Trim().ToLowerInvariant();
            var dbUser = await context.Users.FirstOrDefaultAsync(u => u.Id == user.Id || u.Email.ToLower() == user.Email);
            if (dbUser == null)
            {
                try
                {
                    await context.Users.AddAsync(user);
                    await context.SaveChangesAsync();
                }
                catch (Exception ex) when (ex is DbUpdateException || ex.InnerException is PostgresException)
                {
                    context.Entry(user).State = EntityState.Detached;
                }
            }
        }

        // ── 5. Seed Tenant Memberships ────────────────────────────────────────────
        var defaultTenantMembers = new List<TenantMember>
        {
            new() { Id = SeedConstants.TenantMembers.SuperAdminMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.SuperAdminUserId, RoleId = actualSuperAdminRoleId, CreatedAt = staticDate },
        };

        if (seedDemoUsers)
        {
            defaultTenantMembers.AddRange(new List<TenantMember>
            {
                new() { Id = SeedConstants.TenantMembers.ClientMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.ClientUserId, RoleId = actualClientRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.EvaluatorMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.EvaluatorUserId, RoleId = actualEvaluatorRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.ChiefEodMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.ChiefEodUserId, RoleId = actualChiefEodRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.AccountantMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.AccountantUserId, RoleId = actualAccountantRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.CashierMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.CashierUserId, RoleId = actualCashierRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.RegionalDirectorMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.RegionalDirectorUserId, RoleId = actualRegionalDirectorRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.LegalMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.LegalUserId, RoleId = actualLegalRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.AdminMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.AdminUserId, RoleId = actualAdminRoleId, CreatedAt = staticDate },
                new() { Id = SeedConstants.TenantMembers.LegacyHigherUpsMemberId, TenantId = defaultTenantId, UserId = SeedConstants.Users.LegacyHigherUpsUserId, RoleId = actualChiefEodRoleId, CreatedAt = staticDate },
            });
        }

        foreach (var member in defaultTenantMembers)
        {
            var exists = await context.TenantMembers.AnyAsync(m => m.Id == member.Id || (m.TenantId == member.TenantId && m.UserId == member.UserId));
            if (!exists)
            {
                try
                {
                    await context.TenantMembers.AddAsync(member);
                    await context.SaveChangesAsync();
                }
                catch (Exception ex) when (ex is DbUpdateException || ex.InnerException is PostgresException)
                {
                    context.Entry(member).State = EntityState.Detached;
                }
            }
        }

        // ── 5b. Ensure Every Tenant Has a Main Office FieldOffice & Every Employee Has a FieldOfficeId ──
        var allTenants = await context.Tenants.ToListAsync();
        var allMembers = await context.TenantMembers.ToListAsync();
        var allFieldOffices = await context.FieldOffices.ToListAsync();
        var validRegionIds = (await context.Regions.Select(r => r.Id).ToListAsync()).ToHashSet();
        var fallbackRegionId = validRegionIds.Contains(SeedConstants.CentralRegionId)
            ? SeedConstants.CentralRegionId
            : validRegionIds.FirstOrDefault();
        var fallbackGlobalMemberId = allMembers.FirstOrDefault()?.Id ?? SeedConstants.TenantMembers.SuperAdminMemberId;

        foreach (var tenant in allTenants)
        {
            var tenantOffices = allFieldOffices.Where(fo => fo.TenantId == tenant.Id && !fo.IsDeleted).ToList();
            var mainOffice = tenantOffices.FirstOrDefault(fo => fo.Category == FieldOfficeCategory.Main)
                             ?? tenantOffices.FirstOrDefault();

            if (mainOffice == null && fallbackRegionId != Guid.Empty)
            {
                var tenantMembersForOic = allMembers.Where(m => m.TenantId == tenant.Id && !m.IsDeleted).ToList();
                var oicMemberId = tenantMembersForOic.FirstOrDefault(m => m.RoleId == actualRegionalDirectorRoleId)?.Id
                                  ?? tenantMembersForOic.FirstOrDefault(m => m.RoleId == actualAdminRoleId)?.Id
                                  ?? tenantMembersForOic.FirstOrDefault()?.Id
                                  ?? fallbackGlobalMemberId;

                var cleanName = tenant.Name.Trim();
                var mainOfficeName = cleanName.EndsWith("Main Office", StringComparison.OrdinalIgnoreCase)
                    ? cleanName
                    : $"{cleanName} - Main Office";
                var mainOfficeCode = $"{(string.IsNullOrWhiteSpace(tenant.Code) ? "NTC" : tenant.Code.Trim().ToUpperInvariant())}-MAIN";
                var resolvedRegionId = validRegionIds.Contains(tenant.RegionId) ? tenant.RegionId : fallbackRegionId;

                mainOffice = new FieldOffice
                {
                    Id = Guid.NewGuid(),
                    TenantId = tenant.Id,
                    Name = mainOfficeName,
                    Code = mainOfficeCode,
                    Category = FieldOfficeCategory.Main,
                    Description = !string.IsNullOrWhiteSpace(tenant.Description)
                        ? tenant.Description
                        : $"Regional Main Office for {cleanName}",
                    RegionId = resolvedRegionId,
                    Address = cleanName,
                    ContactPhone = string.Empty,
                    ContactEmail = string.Empty,
                    OfficerInChargeId = oicMemberId,
                    IsActive = true,
                    AllowSpectrumInspection = true,
                    AllowPermitIssuance = true,
                    AllowComplaintReception = true,
                    CreatedAt = staticDate
                };

                try
                {
                    await context.FieldOffices.AddAsync(mainOffice);
                    await context.SaveChangesAsync();
                    allFieldOffices.Add(mainOffice);
                }
                catch (Exception ex) when (ex is DbUpdateException || ex.InnerException is PostgresException)
                {
                    context.Entry(mainOffice).State = EntityState.Detached;
                    mainOffice = await context.FieldOffices.FirstOrDefaultAsync(fo => fo.TenantId == tenant.Id);
                }
            }

            if (mainOffice != null)
            {
                var validTenantOfficeIds = allFieldOffices
                    .Where(fo => fo.TenantId == tenant.Id && !fo.IsDeleted)
                    .Select(fo => fo.Id)
                    .ToHashSet();
                validTenantOfficeIds.Add(mainOffice.Id);

                var unassignedMembers = allMembers
                    .Where(m => m.TenantId == tenant.Id && (!m.FieldOfficeId.HasValue || m.FieldOfficeId.Value == Guid.Empty || !validTenantOfficeIds.Contains(m.FieldOfficeId.Value)))
                    .ToList();

                if (unassignedMembers.Count > 0)
                {
                    foreach (var member in unassignedMembers)
                    {
                        member.FieldOfficeId = mainOffice.Id;
                    }
                    await context.SaveChangesAsync();
                }
            }
        }

        // ── 6. Sync/Provision Default Seed Users to Clerk (if Clerk service available) ──
        if (clerkUserService != null)
        {
            logger?.LogInformation("Syncing seed users to Clerk authentication service...");
            var syncResults = new List<(string Email, bool Success, string? Error)>();

            foreach (var user in defaultUsers)
            {
                var cleanEmail = user.Email.Trim().ToLowerInvariant();
                var succeeded = false;
                string? lastError = null;

                for (var attempt = 1; attempt <= 3; attempt++)
                {
                    try
                    {
                        var existingClerkUsers = await clerkUserService.GetUsersByEmailAsync(cleanEmail);
                        if (existingClerkUsers != null && existingClerkUsers.Count > 0)
                        {
                            var clerkUser = existingClerkUsers[0];
                            var dbUser = await context.Users.FirstOrDefaultAsync(u => u.Email.ToLower() == cleanEmail);
                            if (dbUser != null)
                            {
                                bool updated = false;
                                if (dbUser.AuthUserId != clerkUser.Id)
                                {
                                    dbUser.AuthUserId = clerkUser.Id;
                                    updated = true;
                                }
                                var clerkRealName = string.Join(" ", new[] { clerkUser.FirstName, clerkUser.LastName }
                                    .Where(s => !string.IsNullOrWhiteSpace(s))
                                    .Select(s => s!.Trim()));
                                if (User.IsPlaceholderDisplayName(dbUser.GetFullName()) && !User.IsPlaceholderDisplayName(clerkRealName))
                                {
                                    if (!string.IsNullOrWhiteSpace(clerkUser.FirstName)) dbUser.FirstName = clerkUser.FirstName.Trim();
                                    if (!string.IsNullOrWhiteSpace(clerkUser.LastName)) dbUser.LastName = clerkUser.LastName.Trim();
                                    updated = true;
                                }
                                if (updated)
                                {
                                    await context.SaveChangesAsync();
                                    logger?.LogInformation("Linked seed user '{Email}' to existing Clerk ID: {ClerkId}", cleanEmail, clerkUser.Id);
                                }
                            }
                        }
                        else
                        {
                            var payload = new CreateClerkUserPayload
                            {
                                EmailAddress = cleanEmail,
                                Password = "Password123!",
                                FirstName = user.FirstName,
                                LastName = user.LastName,
                                Username = ClerkUserService.GenerateSafeFallbackUsername(user.FirstName, user.LastName, cleanEmail),
                                PublicMetadata = new Dictionary<string, object>
                                {
                                    { "is_super_admin", user.IsSuperAdmin },
                                    { "seeded", true }
                                }
                            };

                            var created = await clerkUserService.CreateUserAsync(payload);
                            var dbUser = await context.Users.FirstOrDefaultAsync(u => u.Email.ToLower() == cleanEmail);
                            if (dbUser != null && created != null)
                            {
                                dbUser.AuthUserId = created.Id;
                                await context.SaveChangesAsync();
                                logger?.LogInformation("Successfully provisioned seed user '{Email}' in Clerk with ID: {ClerkId}", cleanEmail, created.Id);
                            }
                        }

                        succeeded = true;
                        break;
                    }
                    catch (Exception ex)
                    {
                        lastError = ex.Message;
                        if (attempt < 3)
                        {
                            var backoffMs = (int)(200 * Math.Pow(2, attempt - 1) + Random.Shared.Next(50, 150));
                            await Task.Delay(backoffMs);
                        }
                    }
                }

                if (succeeded)
                {
                    syncResults.Add((user.Email, true, null));
                }
                else
                {
                    syncResults.Add((user.Email, false, lastError));
                    logger?.LogWarning("Clerk sync for seed user '{Email}' skipped after retries: {Error}", user.Email, lastError);
                }
            }

            var failedSyncs = syncResults.Where(r => !r.Success).ToList();
            if (failedSyncs.Count > 0)
            {
                var failedEmails = string.Join(", ", failedSyncs.Select(f => $"{f.Email} ({f.Error})"));
                logger?.LogError("Seed synchronization finished with {FailedCount}/{TotalCount} failures. Affected accounts: {FailedEmails}",
                    failedSyncs.Count, syncResults.Count, failedEmails);

                if (throwOnPartialFailure)
                {
                    throw new InvalidOperationException(
                        $"Clerk seed synchronization failed for {failedSyncs.Count} user account(s): {failedEmails}");
                }
            }
            else
            {
                logger?.LogInformation("Clerk synchronization successfully verified/provisioned all {Count} seed users.", syncResults.Count);
            }
        }

        // ── 7. Clean up legacy seeded mock conversations & meetings if present ──
        var legacyMeetingId = Guid.Parse("ee000000-0000-0000-0000-000000000001");
        var legacyMeetings = await context.Meetings
            .IgnoreQueryFilters()
            .Where(m => m.Id == legacyMeetingId || m.MeetingCode == "NTC-OPS-2026")
            .ToListAsync();

        if (legacyMeetings.Count > 0)
        {
            context.Meetings.RemoveRange(legacyMeetings);
            await context.SaveChangesAsync();
            logger?.LogInformation("Removed {Count} legacy seeded mock meeting(s).", legacyMeetings.Count);
        }

        var legacyConversationId = Guid.Parse("cc000000-0000-0000-0000-000000000001");
        var legacyConversations = await context.Conversations
            .IgnoreQueryFilters()
            .Where(c => c.Id == legacyConversationId)
            .ToListAsync();

        if (legacyConversations.Count > 0)
        {
            context.Conversations.RemoveRange(legacyConversations);
            await context.SaveChangesAsync();
            logger?.LogInformation("Removed {Count} legacy seeded mock conversation(s).", legacyConversations.Count);
        }
    }
}

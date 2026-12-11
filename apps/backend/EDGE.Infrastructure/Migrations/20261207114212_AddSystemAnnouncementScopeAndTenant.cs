using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSystemAnnouncementScopeAndTenant : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Normalize legacy free-text TargetAudience and Type values before tightening column maxLength.
            migrationBuilder.Sql(@"
                UPDATE public.""SystemAnnouncements""
                SET ""TargetAudience"" = CASE
                    WHEN LOWER(COALESCE(""TargetAudience"", '')) LIKE '%all%' OR TRIM(COALESCE(""TargetAudience"", '')) = '' THEN 'All'
                    WHEN LOWER(""TargetAudience"") LIKE '%staff%' OR LOWER(""TargetAudience"") LIKE '%officer%' OR LOWER(""TargetAudience"") LIKE '%employee%' OR LOWER(""TargetAudience"") LIKE '%internal%' THEN 'Staff'
                    WHEN LOWER(""TargetAudience"") LIKE '%client%' OR LOWER(""TargetAudience"") LIKE '%applicant%' OR LOWER(""TargetAudience"") LIKE '%public%' THEN 'Clients'
                    ELSE 'All'
                END;

                UPDATE public.""SystemAnnouncements""
                SET ""Type"" = CASE
                    WHEN LOWER(COALESCE(""Type"", '')) = 'reminder' THEN 'Reminder'
                    WHEN LOWER(COALESCE(""Type"", '')) = 'warning' THEN 'Warning'
                    WHEN LOWER(COALESCE(""Type"", '')) = 'maintenance' THEN 'Maintenance'
                    WHEN LOWER(COALESCE(""Type"", '')) IN ('emergency', 'critical') THEN 'Emergency'
                    ELSE 'Info'
                END;

                UPDATE public.""SystemAnnouncements""
                SET ""Title"" = LEFT(""Title"", 200)
                WHERE LENGTH(""Title"") > 200;
            ");

            migrationBuilder.AlterColumn<string>(
                name: "Type",
                schema: "public",
                table: "SystemAnnouncements",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "Info",
                oldClrType: typeof(string),
                oldType: "text");

            migrationBuilder.AlterColumn<string>(
                name: "Title",
                schema: "public",
                table: "SystemAnnouncements",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "text");

            migrationBuilder.AlterColumn<string>(
                name: "TargetAudience",
                schema: "public",
                table: "SystemAnnouncements",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "All",
                oldClrType: typeof(string),
                oldType: "text");

            migrationBuilder.AddColumn<bool>(
                name: "CreatedBySystemAdmin",
                schema: "public",
                table: "SystemAnnouncements",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Scope",
                schema: "public",
                table: "SystemAnnouncements",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "SystemWide");

            migrationBuilder.AddColumn<Guid>(
                name: "TenantId",
                schema: "public",
                table: "SystemAnnouncements",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_SystemAnnouncements_IsActive_StartDate_EndDate",
                schema: "public",
                table: "SystemAnnouncements",
                columns: new[] { "IsActive", "StartDate", "EndDate" });

            migrationBuilder.CreateIndex(
                name: "IX_SystemAnnouncements_Scope_TenantId_IsActive",
                schema: "public",
                table: "SystemAnnouncements",
                columns: new[] { "Scope", "TenantId", "IsActive" });

            migrationBuilder.CreateIndex(
                name: "IX_SystemAnnouncements_TenantId",
                schema: "public",
                table: "SystemAnnouncements",
                column: "TenantId");

            migrationBuilder.AddForeignKey(
                name: "FK_SystemAnnouncements_Tenants_TenantId",
                schema: "public",
                table: "SystemAnnouncements",
                column: "TenantId",
                principalSchema: "public",
                principalTable: "Tenants",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            // Preserve existing pre-migration system-wide announcements as System Admin authored.
            migrationBuilder.Sql(@"
                UPDATE public.""SystemAnnouncements""
                SET ""CreatedBySystemAdmin"" = TRUE
                WHERE ""TenantId"" IS NULL AND ""Scope"" = 'SystemWide';
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_SystemAnnouncements_Tenants_TenantId",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropIndex(
                name: "IX_SystemAnnouncements_IsActive_StartDate_EndDate",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropIndex(
                name: "IX_SystemAnnouncements_Scope_TenantId_IsActive",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropIndex(
                name: "IX_SystemAnnouncements_TenantId",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropColumn(
                name: "CreatedBySystemAdmin",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropColumn(
                name: "Scope",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.DropColumn(
                name: "TenantId",
                schema: "public",
                table: "SystemAnnouncements");

            migrationBuilder.AlterColumn<string>(
                name: "Type",
                schema: "public",
                table: "SystemAnnouncements",
                type: "text",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(30)",
                oldMaxLength: 30,
                oldDefaultValue: "Info");

            migrationBuilder.AlterColumn<string>(
                name: "Title",
                schema: "public",
                table: "SystemAnnouncements",
                type: "text",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(200)",
                oldMaxLength: 200);

            migrationBuilder.AlterColumn<string>(
                name: "TargetAudience",
                schema: "public",
                table: "SystemAnnouncements",
                type: "text",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(30)",
                oldMaxLength: 30,
                oldDefaultValue: "All");
        }
    }
}

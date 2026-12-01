using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddTenantMemberVacancyTracking : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_TenantMembers_TenantId_UserId",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.AlterColumn<Guid>(
                name: "UserId",
                schema: "public",
                table: "TenantMembers",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AddColumn<bool>(
                name: "IsVacant",
                schema: "public",
                table: "TenantMembers",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "PreviousOccupantEmail",
                schema: "public",
                table: "TenantMembers",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PreviousOccupantName",
                schema: "public",
                table: "TenantMembers",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PreviousOccupantUserId",
                schema: "public",
                table: "TenantMembers",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "VacatedAt",
                schema: "public",
                table: "TenantMembers",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VacatedReason",
                schema: "public",
                table: "TenantMembers",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VacatedRemarks",
                schema: "public",
                table: "TenantMembers",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_TenantMembers_TenantId_IsVacant",
                schema: "public",
                table: "TenantMembers",
                columns: new[] { "TenantId", "IsVacant" });

            migrationBuilder.CreateIndex(
                name: "IX_TenantMembers_TenantId_UserId",
                schema: "public",
                table: "TenantMembers",
                columns: new[] { "TenantId", "UserId" },
                unique: true,
                filter: "\"UserId\" IS NOT NULL AND \"IsDeleted\" = false");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_TenantMembers_TenantId_IsVacant",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropIndex(
                name: "IX_TenantMembers_TenantId_UserId",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "IsVacant",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "PreviousOccupantEmail",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "PreviousOccupantName",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "PreviousOccupantUserId",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "VacatedAt",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "VacatedReason",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.DropColumn(
                name: "VacatedRemarks",
                schema: "public",
                table: "TenantMembers");

            migrationBuilder.AlterColumn<Guid>(
                name: "UserId",
                schema: "public",
                table: "TenantMembers",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_TenantMembers_TenantId_UserId",
                schema: "public",
                table: "TenantMembers",
                columns: new[] { "TenantId", "UserId" },
                unique: true);
        }
    }
}

using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddIssuanceApprovalWorkflowToIssuedDocumentDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ApprovalStage",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "Released");

            migrationBuilder.AddColumn<DateTime>(
                name: "ChiefApprovedAt",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ChiefApprovedByName",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ChiefApprovedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EndorsedToName",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EndorsedToRole",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "EndorsedToUserId",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "IssuanceReturnRemarks",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "PreparedAt",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PreparedByStaffName",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PreparedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RdApprovedAt",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RdApprovedByName",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "RdApprovedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_IssuedDocumentDetails_ApprovalStage",
                schema: "public",
                table: "IssuedDocumentDetails",
                column: "ApprovalStage");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_IssuedDocumentDetails_ApprovalStage",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ApprovalStage",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ChiefApprovedAt",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ChiefApprovedByName",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ChiefApprovedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "EndorsedToName",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "EndorsedToRole",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "EndorsedToUserId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "IssuanceReturnRemarks",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "PreparedAt",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "PreparedByStaffName",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "PreparedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "RdApprovedAt",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "RdApprovedByName",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "RdApprovedByUserId",
                schema: "public",
                table: "IssuedDocumentDetails");
        }
    }
}

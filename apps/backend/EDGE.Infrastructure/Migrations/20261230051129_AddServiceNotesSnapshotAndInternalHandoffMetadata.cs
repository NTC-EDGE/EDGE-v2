using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddServiceNotesSnapshotAndInternalHandoffMetadata : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ServiceNotes_ServiceId",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.AddColumn<Guid>(
                name: "ServiceId",
                schema: "public",
                table: "SoaNotes",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsDefault",
                schema: "public",
                table: "ServiceNotes",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "TenantId",
                schema: "public",
                table: "ServiceNotes",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Title",
                schema: "public",
                table: "ServiceNotes",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsServiceNotesLocked",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ServiceNotes",
                schema: "public",
                table: "IssuedDocumentDetails",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsServiceNotesLocked",
                schema: "public",
                table: "Applications",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "ServiceNoteId",
                schema: "public",
                table: "Applications",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ServiceNotes",
                schema: "public",
                table: "Applications",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsInternalOnly",
                schema: "public",
                table: "ApplicationHistories",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "TargetStage",
                schema: "public",
                table: "ApplicationHistories",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_SoaNotes_ServiceId",
                schema: "public",
                table: "SoaNotes",
                column: "ServiceId");

            migrationBuilder.CreateIndex(
                name: "IX_ServiceNotes_ServiceId_ServiceVariantId_TenantId",
                schema: "public",
                table: "ServiceNotes",
                columns: new[] { "ServiceId", "ServiceVariantId", "TenantId" });

            migrationBuilder.CreateIndex(
                name: "IX_ServiceNotes_TenantId",
                schema: "public",
                table: "ServiceNotes",
                column: "TenantId");

            migrationBuilder.CreateIndex(
                name: "IX_IssuedDocumentDetails_ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails",
                column: "ServiceNoteId");

            migrationBuilder.CreateIndex(
                name: "IX_Applications_ServiceNoteId",
                schema: "public",
                table: "Applications",
                column: "ServiceNoteId");

            migrationBuilder.AddForeignKey(
                name: "FK_Applications_ServiceNotes_ServiceNoteId",
                schema: "public",
                table: "Applications",
                column: "ServiceNoteId",
                principalSchema: "public",
                principalTable: "ServiceNotes",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_IssuedDocumentDetails_ServiceNotes_ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails",
                column: "ServiceNoteId",
                principalSchema: "public",
                principalTable: "ServiceNotes",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_ServiceNotes_Tenants_TenantId",
                schema: "public",
                table: "ServiceNotes",
                column: "TenantId",
                principalSchema: "public",
                principalTable: "Tenants",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_SoaNotes_Services_ServiceId",
                schema: "public",
                table: "SoaNotes",
                column: "ServiceId",
                principalSchema: "public",
                principalTable: "Services",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Applications_ServiceNotes_ServiceNoteId",
                schema: "public",
                table: "Applications");

            migrationBuilder.DropForeignKey(
                name: "FK_IssuedDocumentDetails_ServiceNotes_ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropForeignKey(
                name: "FK_ServiceNotes_Tenants_TenantId",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropForeignKey(
                name: "FK_SoaNotes_Services_ServiceId",
                schema: "public",
                table: "SoaNotes");

            migrationBuilder.DropIndex(
                name: "IX_SoaNotes_ServiceId",
                schema: "public",
                table: "SoaNotes");

            migrationBuilder.DropIndex(
                name: "IX_ServiceNotes_ServiceId_ServiceVariantId_TenantId",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropIndex(
                name: "IX_ServiceNotes_TenantId",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropIndex(
                name: "IX_IssuedDocumentDetails_ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropIndex(
                name: "IX_Applications_ServiceNoteId",
                schema: "public",
                table: "Applications");

            migrationBuilder.DropColumn(
                name: "ServiceId",
                schema: "public",
                table: "SoaNotes");

            migrationBuilder.DropColumn(
                name: "IsDefault",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropColumn(
                name: "TenantId",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropColumn(
                name: "Title",
                schema: "public",
                table: "ServiceNotes");

            migrationBuilder.DropColumn(
                name: "IsServiceNotesLocked",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ServiceNoteId",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "ServiceNotes",
                schema: "public",
                table: "IssuedDocumentDetails");

            migrationBuilder.DropColumn(
                name: "IsServiceNotesLocked",
                schema: "public",
                table: "Applications");

            migrationBuilder.DropColumn(
                name: "ServiceNoteId",
                schema: "public",
                table: "Applications");

            migrationBuilder.DropColumn(
                name: "ServiceNotes",
                schema: "public",
                table: "Applications");

            migrationBuilder.DropColumn(
                name: "IsInternalOnly",
                schema: "public",
                table: "ApplicationHistories");

            migrationBuilder.DropColumn(
                name: "TargetStage",
                schema: "public",
                table: "ApplicationHistories");

            migrationBuilder.CreateIndex(
                name: "IX_ServiceNotes_ServiceId",
                schema: "public",
                table: "ServiceNotes",
                column: "ServiceId");
        }
    }
}

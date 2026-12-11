using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddApplicantCombinationModifiers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IncludeDuplicate",
                schema: "public",
                table: "Applicants",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IncludeModification",
                schema: "public",
                table: "Applicants",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Applicants_SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants",
                column: "SecondaryServiceVariantId");

            migrationBuilder.AddForeignKey(
                name: "FK_Applicants_ServiceVariants_SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants",
                column: "SecondaryServiceVariantId",
                principalSchema: "public",
                principalTable: "ServiceVariants",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Applicants_ServiceVariants_SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants");

            migrationBuilder.DropIndex(
                name: "IX_Applicants_SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants");

            migrationBuilder.DropColumn(
                name: "IncludeDuplicate",
                schema: "public",
                table: "Applicants");

            migrationBuilder.DropColumn(
                name: "IncludeModification",
                schema: "public",
                table: "Applicants");

            migrationBuilder.DropColumn(
                name: "SecondaryServiceVariantId",
                schema: "public",
                table: "Applicants");
        }
    }
}

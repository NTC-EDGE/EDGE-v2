using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddApplicationFeedbackLink : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ApplicationId",
                schema: "public",
                table: "Feedbacks",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "FeedbackContext",
                schema: "public",
                table: "Feedbacks",
                type: "character varying(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "General");

            migrationBuilder.AddColumn<string>(
                name: "ReferenceNumber",
                schema: "public",
                table: "Feedbacks",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ServiceName",
                schema: "public",
                table: "Feedbacks",
                type: "character varying(250)",
                maxLength: 250,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SurveyRatingsJson",
                schema: "public",
                table: "Feedbacks",
                type: "text",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Feedbacks_ApplicationId_FeedbackContext",
                schema: "public",
                table: "Feedbacks",
                columns: new[] { "ApplicationId", "FeedbackContext" });

            migrationBuilder.AddForeignKey(
                name: "FK_Feedbacks_Applications_ApplicationId",
                schema: "public",
                table: "Feedbacks",
                column: "ApplicationId",
                principalSchema: "public",
                principalTable: "Applications",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Feedbacks_Applications_ApplicationId",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropIndex(
                name: "IX_Feedbacks_ApplicationId_FeedbackContext",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropColumn(
                name: "ApplicationId",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropColumn(
                name: "FeedbackContext",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropColumn(
                name: "ReferenceNumber",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropColumn(
                name: "ServiceName",
                schema: "public",
                table: "Feedbacks");

            migrationBuilder.DropColumn(
                name: "SurveyRatingsJson",
                schema: "public",
                table: "Feedbacks");
        }
    }
}

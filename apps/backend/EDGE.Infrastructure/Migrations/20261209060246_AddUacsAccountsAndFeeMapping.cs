using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddUacsAccountsAndFeeMapping : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "UacsAccountId",
                schema: "public",
                table: "Fees",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "UacsAccounts",
                schema: "public",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    Title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Description = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    LegalBasis = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    FundClusterLabel = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    AccountCategory = table.Column<string>(type: "text", nullable: false),
                    NgcdsBucket = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    DailyReportColumn = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    SoaDisplayCode = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true),
                    LegacyAliasCodes = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    MappedToUacsAccountId = table.Column<Guid>(type: "uuid", nullable: true),
                    DisplayOrder = table.Column<int>(type: "integer", nullable: false, defaultValue: 100),
                    IsTax = table.Column<bool>(type: "boolean", nullable: false),
                    IsSystemSeeded = table.Column<bool>(type: "boolean", nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    LastModifiedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    LastModifiedBy = table.Column<string>(type: "text", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false),
                    IsDeletedBy = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UacsAccounts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_UacsAccounts_UacsAccounts_MappedToUacsAccountId",
                        column: x => x.MappedToUacsAccountId,
                        principalSchema: "public",
                        principalTable: "UacsAccounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Fees_UacsAccountId",
                schema: "public",
                table: "Fees",
                column: "UacsAccountId");

            migrationBuilder.CreateIndex(
                name: "IX_UacsAccounts_Code",
                schema: "public",
                table: "UacsAccounts",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UacsAccounts_MappedToUacsAccountId",
                schema: "public",
                table: "UacsAccounts",
                column: "MappedToUacsAccountId");

            migrationBuilder.AddForeignKey(
                name: "FK_Fees_UacsAccounts_UacsAccountId",
                schema: "public",
                table: "Fees",
                column: "UacsAccountId",
                principalSchema: "public",
                principalTable: "UacsAccounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Fees_UacsAccounts_UacsAccountId",
                schema: "public",
                table: "Fees");

            migrationBuilder.DropTable(
                name: "UacsAccounts",
                schema: "public");

            migrationBuilder.DropIndex(
                name: "IX_Fees_UacsAccountId",
                schema: "public",
                table: "Fees");

            migrationBuilder.DropColumn(
                name: "UacsAccountId",
                schema: "public",
                table: "Fees");
        }
    }
}

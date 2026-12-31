using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddNgcdsSeparatedDepositSupport : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "DepositCategory",
                schema: "public",
                table: "BankDeposits",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "General");

            migrationBuilder.AddColumn<Guid>(
                name: "DstDepositId",
                schema: "public",
                table: "OfficialReceipts",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_OfficialReceipts_DstDepositId",
                schema: "public",
                table: "OfficialReceipts",
                column: "DstDepositId");

            migrationBuilder.AddForeignKey(
                name: "FK_OfficialReceipts_BankDeposits_DstDepositId",
                schema: "public",
                table: "OfficialReceipts",
                column: "DstDepositId",
                principalSchema: "public",
                principalTable: "BankDeposits",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_OfficialReceipts_BankDeposits_DstDepositId",
                schema: "public",
                table: "OfficialReceipts");

            migrationBuilder.DropIndex(
                name: "IX_OfficialReceipts_DstDepositId",
                schema: "public",
                table: "OfficialReceipts");

            migrationBuilder.DropColumn(
                name: "DstDepositId",
                schema: "public",
                table: "OfficialReceipts");

            migrationBuilder.DropColumn(
                name: "DepositCategory",
                schema: "public",
                table: "BankDeposits");
        }
    }
}

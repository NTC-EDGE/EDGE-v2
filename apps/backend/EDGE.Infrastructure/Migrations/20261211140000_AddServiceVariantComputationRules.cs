using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddServiceVariantComputationRules : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ServiceVariantComputationRules",
                schema: "public",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ServiceVariantId = table.Column<Guid>(type: "uuid", nullable: false),
                    FormId = table.Column<Guid>(type: "uuid", nullable: true),
                    RuleName = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: false),
                    Description = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    Priority = table.Column<int>(type: "integer", nullable: false, defaultValue: 100),
                    RuleMode = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false, defaultValue: "Primary"),
                    ConditionsJson = table.Column<string>(type: "jsonb", nullable: false, defaultValue: "{}"),
                    FormulaExpression = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    FeeRatesJson = table.Column<string>(type: "jsonb", nullable: false, defaultValue: "{}"),
                    ApplyLateRenewalSurcharge = table.Column<bool>(type: "boolean", nullable: false),
                    ApplySpectrumUserFee = table.Column<bool>(type: "boolean", nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                    IsSystemSeeded = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    LastModifiedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    LastModifiedBy = table.Column<string>(type: "text", nullable: true),
                    IsDeleted = table.Column<bool>(type: "boolean", nullable: false),
                    IsDeletedBy = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ServiceVariantComputationRules", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ServiceVariantComputationRules_Forms_FormId",
                        column: x => x.FormId,
                        principalSchema: "public",
                        principalTable: "Forms",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_ServiceVariantComputationRules_ServiceVariants_ServiceVariantId",
                        column: x => x.ServiceVariantId,
                        principalSchema: "public",
                        principalTable: "ServiceVariants",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ServiceVariantComputationRules_FormId",
                schema: "public",
                table: "ServiceVariantComputationRules",
                column: "FormId");

            migrationBuilder.CreateIndex(
                name: "IX_ServiceVariantComputationRules_ServiceVariantId_Priority",
                schema: "public",
                table: "ServiceVariantComputationRules",
                columns: new[] { "ServiceVariantId", "Priority" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ServiceVariantComputationRules",
                schema: "public");
        }
    }
}

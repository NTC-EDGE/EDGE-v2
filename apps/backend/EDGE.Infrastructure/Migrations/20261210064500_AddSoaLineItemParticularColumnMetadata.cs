using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSoaLineItemParticularColumnMetadata : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "ParticularColumnIndex",
                schema: "public",
                table: "SoaLineItems",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<string>(
                name: "ParticularGroupHeader",
                schema: "public",
                table: "SoaLineItems",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Percentage",
                schema: "public",
                table: "SoaLineItems",
                type: "decimal(10,4)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ParticularColumnIndex",
                schema: "public",
                table: "SoaLineItems");

            migrationBuilder.DropColumn(
                name: "ParticularGroupHeader",
                schema: "public",
                table: "SoaLineItems");

            migrationBuilder.DropColumn(
                name: "Percentage",
                schema: "public",
                table: "SoaLineItems");
        }
    }
}

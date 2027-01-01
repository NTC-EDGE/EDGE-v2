using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddFieldKeyAndMigrateRulesToFieldKey : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "FieldKey",
                schema: "public",
                table: "Fields",
                type: "character varying(100)",
                maxLength: 100,
                nullable: false,
                defaultValue: "");

            // Deterministic, collision-free backfill for all existing Fields rows before creating the unique index
            migrationBuilder.Sql(@"
WITH normalized AS (
    SELECT
        ""Id"",
        CASE
            WHEN slug = '' THEN 'field'
            WHEN slug ~ '^[0-9]' THEN 'f_' || slug
            ELSE slug
        END AS base_key,
        ""CreatedAt""
    FROM (
        SELECT
            ""Id"",
            ""CreatedAt"",
            LEFT(
                TRIM(BOTH '_' FROM REGEXP_REPLACE(LOWER(COALESCE(""Label"", '')), '[^a-z0-9]+', '_', 'g')),
                90
            ) AS slug
        FROM public.""Fields""
        WHERE COALESCE(""FieldKey"", '') = ''
    ) s
),
ranked AS (
    SELECT
        ""Id"",
        base_key,
        ROW_NUMBER() OVER (PARTITION BY base_key ORDER BY ""CreatedAt"", ""Id"") AS rn
    FROM normalized
)
UPDATE public.""Fields"" AS f
SET ""FieldKey"" = CASE
    WHEN r.rn = 1 THEN r.base_key
    ELSE LEFT(r.base_key, 90) || '_' || r.rn::text
END
FROM ranked r
WHERE f.""Id"" = r.""Id"";
");

            migrationBuilder.CreateIndex(
                name: "IX_Fields_FieldKey",
                schema: "public",
                table: "Fields",
                column: "FieldKey",
                unique: true,
                filter: "\"IsDeleted\" = false");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Fields_FieldKey",
                schema: "public",
                table: "Fields");

            migrationBuilder.DropColumn(
                name: "FieldKey",
                schema: "public",
                table: "Fields");
        }
    }
}

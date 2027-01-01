using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EDGE.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class EnsureUniqueFieldKeysAcrossAllFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Idempotent cross-partition PL/pgSQL deduplication across ALL rows in public."Fields"
            // (both active and soft-deleted) so cross-partition collisions (e.g. "Remarks" x2 + "Remarks 2")
            // or empty/invalid keys are resolved globally before/after unique index enforcement.
            migrationBuilder.Sql(@"
DO $$
DECLARE
    rec RECORD;
    base_key TEXT;
    candidate TEXT;
    suffix TEXT;
    counter INT;
    allocated_keys TEXT[] := ARRAY[]::TEXT[];
    has_valid_key BOOLEAN;
BEGIN
    -- Pass 1: Reserve already-valid, unique active keys first so live forms never get keys shifted
    FOR rec IN
        SELECT ""Id"", ""FieldKey"", ""Label"", ""IsDeleted""
        FROM public.""Fields""
        ORDER BY ""IsDeleted"" ASC, ""CreatedAt"" ASC, ""Id"" ASC
    LOOP
        has_valid_key := rec.""FieldKey"" IS NOT NULL
            AND btrim(rec.""FieldKey"") <> ''
            AND rec.""FieldKey"" ~ '^[a-z][a-z0-9_]{0,99}$';

        IF has_valid_key AND NOT (lower(rec.""FieldKey"") = ANY(allocated_keys)) THEN
            allocated_keys := array_append(allocated_keys, lower(rec.""FieldKey""));
            CONTINUE;
        END IF;

        IF has_valid_key THEN
            base_key := lower(btrim(rec.""FieldKey""));
        ELSE
            base_key := regexp_replace(lower(COALESCE(NULLIF(btrim(rec.""FieldKey""), ''), NULLIF(btrim(rec.""Label""), ''), 'field')), '[^a-z0-9]+', '_', 'g');
            base_key := trim(both '_' from base_key);
            IF base_key = '' THEN
                base_key := 'field';
            END IF;
            IF left(base_key, 1) !~ '[a-z]' THEN
                base_key := 'f_' || base_key;
            END IF;
            base_key := rtrim(left(base_key, 100), '_');
            IF base_key = '' THEN
                base_key := 'field';
            END IF;
        END IF;

        candidate := base_key;
        counter := 2;
        WHILE candidate = ANY(allocated_keys) LOOP
            suffix := '_' || counter::TEXT;
            candidate := rtrim(left(base_key, 100 - length(suffix)), '_') || suffix;
            counter := counter + 1;
        END LOOP;

        allocated_keys := array_append(allocated_keys, candidate);

        IF rec.""FieldKey"" IS DISTINCT FROM candidate THEN
            UPDATE public.""Fields""
            SET ""FieldKey"" = candidate
            WHERE ""Id"" = rec.""Id"";
        END IF;
    END LOOP;
END $$;
");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {

        }
    }
}

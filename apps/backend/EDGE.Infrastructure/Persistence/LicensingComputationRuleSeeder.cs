using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence.SeederData;

namespace EDGE.Infrastructure.Persistence;

/// <summary>
/// Idempotently seeds statutory NTC conditional computation rules for all 7 Licensing Services
/// and all 47 Licensing Service Variants so every Licensing service/variant has transparent,
/// Admin-editable, Form-Builder-connected conditional rules in the database.
/// Never overwrites rules modified by an Admin (LastModifiedAt.HasValue).
/// </summary>
public static class LicensingComputationRuleSeeder
{
    private sealed record RuleSeedDef(
        Guid VariantId,
        int Priority,
        string RuleName,
        string ConditionsJson,
        string FormulaExpression,
        string FeeRatesJson,
        bool ApplyLateRenewalSurcharge = false,
        bool ApplySpectrumUserFee = false,
        string RuleMode = "Primary",
        string? Description = null
    );

    public static async Task SeedAsync(ApplicationDbContext context, ILogger? logger = null)
    {
        var existingVariantIds = (await context.ServiceVariants
            .IgnoreQueryFilters()
            .Where(v => !v.IsDeleted)
            .Select(v => v.Id)
            .ToListAsync())
            .ToHashSet();

        var defs = BuildAllLicensingRules()
            .Where(d => existingVariantIds.Contains(d.VariantId))
            .ToList();

        if (defs.Count == 0)
        {
            return;
        }

        var variantIds = defs.Select(d => d.VariantId).Distinct().ToList();
        var existingRules = await context.ServiceVariantComputationRules
            .IgnoreQueryFilters()
            .Where(r => variantIds.Contains(r.ServiceVariantId))
            .ToListAsync();

        var existingByKey = existingRules
            .GroupBy(r => (r.ServiceVariantId, r.RuleName.Trim().ToLowerInvariant()))
            .ToDictionary(g => g.Key, g => g.First());

        var added = 0;
        var updated = 0;

        foreach (var def in defs)
        {
            var key = (def.VariantId, def.RuleName.Trim().ToLowerInvariant());
            if (!existingByKey.TryGetValue(key, out var existing))
            {
                context.ServiceVariantComputationRules.Add(new ServiceVariantComputationRule
                {
                    Id = Guid.NewGuid(),
                    ServiceVariantId = def.VariantId,
                    FormId = null,
                    RuleName = def.RuleName,
                    Description = def.Description ?? def.RuleName,
                    Priority = def.Priority,
                    RuleMode = def.RuleMode,
                    ConditionsJson = def.ConditionsJson,
                    FormulaExpression = def.FormulaExpression,
                    FeeRatesJson = def.FeeRatesJson,
                    ApplyLateRenewalSurcharge = def.ApplyLateRenewalSurcharge,
                    ApplySpectrumUserFee = def.ApplySpectrumUserFee,
                    IsActive = true,
                    IsSystemSeeded = true
                });
                added++;
            }
            else if (existing.IsSystemSeeded && !existing.LastModifiedAt.HasValue && !existing.IsDeleted)
            {
                if (existing.Priority != def.Priority ||
                    existing.ConditionsJson != def.ConditionsJson ||
                    existing.FormulaExpression != def.FormulaExpression ||
                    existing.FeeRatesJson != def.FeeRatesJson ||
                    existing.ApplyLateRenewalSurcharge != def.ApplyLateRenewalSurcharge ||
                    existing.ApplySpectrumUserFee != def.ApplySpectrumUserFee ||
                    existing.RuleMode != def.RuleMode)
                {
                    existing.Priority = def.Priority;
                    existing.ConditionsJson = def.ConditionsJson;
                    existing.FormulaExpression = def.FormulaExpression;
                    existing.FeeRatesJson = def.FeeRatesJson;
                    existing.ApplyLateRenewalSurcharge = def.ApplyLateRenewalSurcharge;
                    existing.ApplySpectrumUserFee = def.ApplySpectrumUserFee;
                    existing.RuleMode = def.RuleMode;
                    updated++;
                }
            }
        }

        if (added > 0 || updated > 0)
        {
            await context.SaveChangesAsync();
            logger?.LogInformation("Seeded Licensing conditional computation rules: {Added} added, {Updated} updated.", added, updated);
        }
    }

    private static string Cond(params string[] predicates) =>
        predicates.Length == 0
            ? "{}"
            : $"{{\"combinator\":\"AND\",\"predicates\":[{string.Join(",", predicates)}]}}";

    private static string SigEq(string key, string value) =>
        $"{{\"source\":\"signal\",\"key\":\"{key}\",\"operator\":\"equals\",\"value\":\"{value}\"}}";

    private static string SigIn(string key, params string[] values) =>
        $"{{\"source\":\"signal\",\"key\":\"{key}\",\"operator\":\"in\",\"values\":[{string.Join(",", values.Select(v => $"\"{v}\""))}]}}";

    private static List<RuleSeedDef> BuildAllLicensingRules()
    {
        var list = new List<RuleSeedDef>();

        // 1. AMATEUR SERVICE (8 variants)
        AddAmateurRules(list);
        // 2. AERONAUTICAL SERVICE (6 variants)
        AddAeronauticalRules(list);
        // 3. MARITIME SERVICE (14 variants)
        AddMaritimeRules(list);
        // 4. FIXED & LAND MOBILE SERVICE (3 variants)
        AddFlmRules(list);
        // 5. OTHER RADIO STATION LICENSES (13 variants)
        AddOtherRadioRules(list);
        // 6. TVRO / CATV STATION LICENSE (6 variants)
        AddTvroCatvRules(list);
        // 7. COPY OF LICENSES (2 variants)
        AddCopyLicenseRules(list);

        return list;
    }

    private static void AddAmateurRules(List<RuleSeedDef> list)
    {
        var classes = new[]
        {
            ("Class A", FeeConstants.Amounts.AmateurLicenseClassARate, 10),
            ("Class B", FeeConstants.Amounts.AmateurLicenseClassBRate, 20),
            ("Class C", FeeConstants.Amounts.AmateurLicenseClassCRate, 30),
            ("Class D", FeeConstants.Amounts.AmateurLicenseClassDRate, 40)
        };

        foreach (var (cls, rate, prio) in classes)
        {
            list.Add(new(LicensesCategorySeederData.VarAmaRslNew, prio, $"Amateur RSL New — {cls}",
                Cond(SigEq("amateurClass", cls)),
                FeeConstants.Formulas.LicenseAmateurNew,
                $"{{\"FF\":{FeeConstants.Amounts.AmateurLicenseFilingFee},\"LF\":{rate},\"DST\":30}}"));

            list.Add(new(LicensesCategorySeederData.VarAmaRslRen, prio, $"Amateur RSL Renewal — {cls}",
                Cond(SigEq("amateurClass", cls)),
                FeeConstants.Formulas.LicenseAmateurRenewal,
                $"{{\"LF\":{rate},\"DST\":30}}",
                ApplyLateRenewalSurcharge: true));
        }

        // Default fallback rules (Class A)
        list.Add(new(LicensesCategorySeederData.VarAmaRslNew, 99, "Amateur RSL New — Default (Class A)",
            Cond(), FeeConstants.Formulas.LicenseAmateurNew,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurLicenseFilingFee},\"LF\":{FeeConstants.Amounts.AmateurLicenseClassARate},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarAmaRslRen, 99, "Amateur RSL Renewal — Default (Class A)",
            Cond(), FeeConstants.Formulas.LicenseAmateurRenewal,
            $"{{\"LF\":{FeeConstants.Amounts.AmateurLicenseClassARate},\"DST\":30}}", ApplyLateRenewalSurcharge: true));

        list.Add(new(LicensesCategorySeederData.VarAmaRslMod, 10, "Amateur RSL Modification",
            Cond(), FeeConstants.Formulas.LicenseAmateurModification,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurLicenseFilingFee},\"MOD\":{FeeConstants.Amounts.AmateurLicenseModificationFee},\"DST\":30}}"));

        list.Add(new(LicensesCategorySeederData.VarAmaLifetimeNew, 10, "Lifetime Amateur Class A — New",
            Cond(), FeeConstants.Formulas.LicenseAmateurLifetimeNew,
            $"{{\"LF\":{FeeConstants.Amounts.AmateurLifetimeLicenseFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarAmaLifetimeMod, 10, "Lifetime Amateur Class A — Modification",
            Cond(), FeeConstants.Formulas.LicenseAmateurLifetimeModification,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurLicenseFilingFee},\"MOD\":{FeeConstants.Amounts.AmateurLicenseModificationFee},\"DST\":30}}"));

        // Amateur Club
        list.Add(new(LicensesCategorySeederData.VarAmaClubNew, 10, "Amateur Club New — Duplex",
            Cond(SigEq("operationMode", "Duplex")), FeeConstants.Formulas.LicenseAmateurClubNew,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurClubFilingFee},\"CPF\":{FeeConstants.Amounts.AmateurClubConstructionPermitFee},\"LF\":{FeeConstants.Amounts.AmateurClubDuplexLicenseFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarAmaClubNew, 20, "Amateur Club New — Simplex (Default)",
            Cond(), FeeConstants.Formulas.LicenseAmateurClubNew,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurClubFilingFee},\"CPF\":{FeeConstants.Amounts.AmateurClubConstructionPermitFee},\"LF\":{FeeConstants.Amounts.AmateurClubSimplexLicenseFee},\"DST\":30}}"));

        list.Add(new(LicensesCategorySeederData.VarAmaClubRen, 10, "Amateur Club Renewal — Duplex",
            Cond(SigEq("operationMode", "Duplex")), FeeConstants.Formulas.LicenseAmateurClubRenewal,
            $"{{\"LF\":{FeeConstants.Amounts.AmateurClubDuplexLicenseFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
        list.Add(new(LicensesCategorySeederData.VarAmaClubRen, 20, "Amateur Club Renewal — Simplex (Default)",
            Cond(), FeeConstants.Formulas.LicenseAmateurClubRenewal,
            $"{{\"LF\":{FeeConstants.Amounts.AmateurClubSimplexLicenseFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));

        list.Add(new(LicensesCategorySeederData.VarAmaClubMod, 10, "Amateur Club Modification — Administrative Only",
            Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseAmateurModification,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurClubFilingFee},\"MOD\":{FeeConstants.Amounts.AmateurClubModificationFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarAmaClubMod, 20, "Amateur Club Modification — Technical (with CPF)",
            Cond(), FeeConstants.Formulas.LicenseAmateurClubModification,
            $"{{\"FF\":{FeeConstants.Amounts.AmateurClubFilingFee},\"CPF\":{FeeConstants.Amounts.AmateurClubModificationCpf},\"MOD\":{FeeConstants.Amounts.AmateurClubModificationFee},\"DST\":30}}"));
    }

    private static void AddAeronauticalRules(List<RuleSeedDef> list)
    {
        void AddPowerTiers(
            Guid newId, Guid renId, Guid modId, string label,
            string newFormula, string renFormula, string modFormula,
            (string Tier, decimal Cpf, decimal Lf, int Prio)[] tiers)
        {
            foreach (var (tier, cpf, lf, prio) in tiers)
            {
                var cond = tier == "High" ? Cond(SigEq("powerTier", "High")) : Cond(SigEq("powerTier", tier));
                list.Add(new(newId, prio, $"{label} New — {tier} Power", cond, newFormula,
                    $"{{\"CPF\":{cpf},\"LF\":{lf},\"IF\":{FeeConstants.Amounts.AeroInspectionFee},\"DST\":30}}"));
                list.Add(new(renId, prio, $"{label} Renewal — {tier} Power", cond, renFormula,
                    $"{{\"LF\":{lf},\"IF\":{FeeConstants.Amounts.AeroInspectionFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
                list.Add(new(modId, prio + 10, $"{label} Modification (Technical) — {tier} Power", cond, modFormula,
                    $"{{\"FF\":{FeeConstants.Amounts.AeroFilingFee},\"CPF\":{cpf},\"MOD\":{FeeConstants.Amounts.AeroModificationFee},\"DST\":30}}"));
            }

            // Administrative-only modification (no CPF) evaluates first
            list.Add(new(modId, 5, $"{label} Modification — Administrative Only (No CPF)",
                Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
                $"{{\"FF\":{FeeConstants.Amounts.AeroFilingFee},\"MOD\":{FeeConstants.Amounts.AeroModificationFee},\"DST\":30}}"));

            // Default fallbacks (High Power)
            var high = tiers[0];
            list.Add(new(newId, 99, $"{label} New — Default (High Power)", Cond(), newFormula,
                $"{{\"CPF\":{high.Cpf},\"LF\":{high.Lf},\"IF\":{FeeConstants.Amounts.AeroInspectionFee},\"DST\":30}}"));
            list.Add(new(renId, 99, $"{label} Renewal — Default (High Power)", Cond(), renFormula,
                $"{{\"LF\":{high.Lf},\"IF\":{FeeConstants.Amounts.AeroInspectionFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
            list.Add(new(modId, 99, $"{label} Modification — Default (High Power Technical)", Cond(), modFormula,
                $"{{\"FF\":{FeeConstants.Amounts.AeroFilingFee},\"CPF\":{high.Cpf},\"MOD\":{FeeConstants.Amounts.AeroModificationFee},\"DST\":30}}"));
        }

        AddPowerTiers(
            LicensesCategorySeederData.VarAeroFixedNew, LicensesCategorySeederData.VarAeroFixedRen, LicensesCategorySeederData.VarAeroFixedMod,
            "Fixed Aeronautical",
            FeeConstants.Formulas.LicenseAeroFixedNew, FeeConstants.Formulas.LicenseAeroFixedRenewal, FeeConstants.Formulas.LicenseAeroFixedModification,
            new[]
            {
                ("High", FeeConstants.Amounts.AeroFixedHighCpf, FeeConstants.Amounts.AeroFixedHighLf, 10),
                ("Medium", FeeConstants.Amounts.AeroFixedMedCpf, FeeConstants.Amounts.AeroFixedMedLf, 20),
                ("Low", FeeConstants.Amounts.AeroFixedLowCpf, FeeConstants.Amounts.AeroFixedLowLf, 30)
            });

        AddPowerTiers(
            LicensesCategorySeederData.VarAeroAircraftNew, LicensesCategorySeederData.VarAeroAircraftRen, LicensesCategorySeederData.VarAeroAircraftMod,
            "Aircraft Station",
            FeeConstants.Formulas.LicenseAeroAircraftNew, FeeConstants.Formulas.LicenseAeroAircraftRenewal, FeeConstants.Formulas.LicenseAeroAircraftModification,
            new[]
            {
                ("High", FeeConstants.Amounts.AeroAircraftHighCpf, FeeConstants.Amounts.AeroAircraftHighLf, 10),
                ("Medium", FeeConstants.Amounts.AeroAircraftMedCpf, FeeConstants.Amounts.AeroAircraftMedLf, 20),
                ("Low", FeeConstants.Amounts.AeroAircraftLowCpf, FeeConstants.Amounts.AeroAircraftLowLf, 30)
            });
    }

    private static void AddMaritimeRules(List<RuleSeedDef> list)
    {
        var domTiers = new[]
        {
            ("High", FeeConstants.Amounts.MaritimeDomHighCpf, FeeConstants.Amounts.MaritimeDomHighLf, FeeConstants.Amounts.PowerHighPurchaseRate, FeeConstants.Amounts.PowerHighPossessRate, 10),
            ("Medium", FeeConstants.Amounts.MaritimeDomMedCpf, FeeConstants.Amounts.MaritimeDomMedLf, FeeConstants.Amounts.PowerMediumPurchaseRate, FeeConstants.Amounts.PowerMediumPossessRate, 20),
            ("Low", FeeConstants.Amounts.MaritimeDomLowCpf, FeeConstants.Amounts.MaritimeDomLowLf, FeeConstants.Amounts.PowerLowPurchaseRate, FeeConstants.Amounts.PowerLowPossessRate, 30)
        };

        // Ship Domestic Admin Mod (no CPF)
        list.Add(new(LicensesCategorySeederData.VarMarDomMod, 5, "Ship Domestic Modification — Administrative Only (No CPF)",
            Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
            $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));

        foreach (var (tier, cpf, lf, pur, pos, prio) in domTiers)
        {
            var cond = Cond(SigEq("powerTier", tier));
            list.Add(new(LicensesCategorySeederData.VarMarDomWithoutNew, prio, $"Ship Domestic New (No Orig Equip) — {tier} Power", cond,
                FeeConstants.Formulas.LicenseMaritimeDomesticWithoutEquipNew,
                $"{{\"CPF\":{cpf},\"LF\":{lf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}"));
            list.Add(new(LicensesCategorySeederData.VarMarDomWithNew, prio, $"Ship Domestic New (With Orig Equip) — {tier} Power", cond,
                FeeConstants.Formulas.LicenseMaritimeDomesticWithEquipNew,
                $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"PUR\":{pur},\"POS\":{pos},\"CPF\":{cpf},\"LF\":{lf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}"));
            list.Add(new(LicensesCategorySeederData.VarMarDomRen, prio, $"Ship Domestic Renewal — {tier} Power", cond,
                FeeConstants.Formulas.LicenseMaritimeDomesticRenewal,
                $"{{\"LF\":{lf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
            list.Add(new(LicensesCategorySeederData.VarMarDomMod, prio + 10, $"Ship Domestic Modification (Technical) — {tier} Power", cond,
                FeeConstants.Formulas.LicenseMaritimeDomesticModification,
                $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"CPF\":{cpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));

            // Ship Intl & Ship Earth Intl Modifications
            foreach (var intlModId in new[] { LicensesCategorySeederData.VarMarIntlMod, LicensesCategorySeederData.VarMarIntlEarthMod })
            {
                list.Add(new(intlModId, prio, $"International Ship Modification — {tier} Power", cond,
                    FeeConstants.Formulas.LicenseMaritimeIntlModification,
                    $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"PUR\":{pur},\"POS\":{pos},\"CPF\":{FeeConstants.Amounts.MaritimeIntlModCpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));
            }
        }

        // Ship Domestic & International Defaults
        list.Add(new(LicensesCategorySeederData.VarMarDomWithoutNew, 99, "Ship Domestic New (No Orig Equip) — Default (High)", Cond(),
            FeeConstants.Formulas.LicenseMaritimeDomesticWithoutEquipNew,
            $"{{\"CPF\":{FeeConstants.Amounts.MaritimeDomHighCpf},\"LF\":{FeeConstants.Amounts.MaritimeDomHighLf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarMarDomWithNew, 99, "Ship Domestic New (With Orig Equip) — Default (High)", Cond(),
            FeeConstants.Formulas.LicenseMaritimeDomesticWithEquipNew,
            $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"PUR\":{FeeConstants.Amounts.PowerHighPurchaseRate},\"POS\":{FeeConstants.Amounts.PowerHighPossessRate},\"CPF\":{FeeConstants.Amounts.MaritimeDomHighCpf},\"LF\":{FeeConstants.Amounts.MaritimeDomHighLf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarMarDomRen, 99, "Ship Domestic Renewal — Default (High)", Cond(),
            FeeConstants.Formulas.LicenseMaritimeDomesticRenewal,
            $"{{\"LF\":{FeeConstants.Amounts.MaritimeDomHighLf},\"IF\":{FeeConstants.Amounts.MaritimeInspectionFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
        list.Add(new(LicensesCategorySeederData.VarMarDomMod, 99, "Ship Domestic Modification — Default (High Technical)", Cond(),
            FeeConstants.Formulas.LicenseMaritimeDomesticModification,
            $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"CPF\":{FeeConstants.Amounts.MaritimeDomHighCpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));

        foreach (var intlRenId in new[] { LicensesCategorySeederData.VarMarIntlRen, LicensesCategorySeederData.VarMarIntlEarthRen })
        {
            list.Add(new(intlRenId, 10, "International Ship Renewal", Cond(),
                FeeConstants.Formulas.LicenseMaritimeIntlRenewal,
                $"{{\"LF\":{FeeConstants.Amounts.MaritimeIntlLf},\"IF\":{FeeConstants.Amounts.MaritimeIntlIf},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
        }
        foreach (var intlModId in new[] { LicensesCategorySeederData.VarMarIntlMod, LicensesCategorySeederData.VarMarIntlEarthMod })
        {
            list.Add(new(intlModId, 99, "International Ship Modification — Default (High)", Cond(),
                FeeConstants.Formulas.LicenseMaritimeIntlModification,
                $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"PUR\":{FeeConstants.Amounts.PowerHighPurchaseRate},\"POS\":{FeeConstants.Amounts.PowerHighPossessRate},\"CPF\":{FeeConstants.Amounts.MaritimeIntlModCpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));
        }

        // Private Coastal (New / Ren / Mod)
        void AddPrivateCoastal(string name, int prio, string cond, decimal cpf, decimal lf, decimal ifRate)
        {
            list.Add(new(LicensesCategorySeederData.VarMarPrivCoastNew, prio, $"Private Coastal New — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePrivateCoastalNew, $"{{\"CPF\":{cpf},\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}"));
            list.Add(new(LicensesCategorySeederData.VarMarPrivCoastRen, prio, $"Private Coastal Renewal — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePrivateCoastalRenewal, $"{{\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
            list.Add(new(LicensesCategorySeederData.VarMarPrivCoastMod, prio + 10, $"Private Coastal Modification — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePrivateCoastalModification, $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"CPF\":{cpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));
        }

        list.Add(new(LicensesCategorySeederData.VarMarPrivCoastMod, 5, "Private Coastal Modification — Administrative Only (No CPF)",
            Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
            $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));

        AddPrivateCoastal("VHF Telephony", 10, Cond(SigEq("transmissionMode", "VHF Telephony")), FeeConstants.Amounts.MarPrivCoastVhfCpf, FeeConstants.Amounts.MarPrivCoastVhfLf, FeeConstants.Amounts.MarPrivCoastVhfIf);
        AddPrivateCoastal("HF Telephony", 20, Cond(SigEq("transmissionMode", "HF Telephony")), FeeConstants.Amounts.MarPrivCoastHfCpf, FeeConstants.Amounts.MarPrivCoastHfLf, FeeConstants.Amounts.MarPrivCoastHfIf);
        AddPrivateCoastal("CW High Power", 30, Cond(SigEq("powerTier", "High")), FeeConstants.Amounts.MarPrivCoastHighCpf, FeeConstants.Amounts.MarPrivCoastHighLf, FeeConstants.Amounts.MaritimeInspectionFee);
        AddPrivateCoastal("CW Medium Power", 40, Cond(SigEq("powerTier", "Medium")), FeeConstants.Amounts.MarPrivCoastMedCpf, FeeConstants.Amounts.MarPrivCoastMedLf, FeeConstants.Amounts.MaritimeInspectionFee);
        AddPrivateCoastal("CW Low Power", 50, Cond(SigEq("powerTier", "Low")), FeeConstants.Amounts.MarPrivCoastLowCpf, FeeConstants.Amounts.MarPrivCoastLowLf, FeeConstants.Amounts.MaritimeInspectionFee);
        AddPrivateCoastal("Default (CW High Power)", 99, Cond(), FeeConstants.Amounts.MarPrivCoastHighCpf, FeeConstants.Amounts.MarPrivCoastHighLf, FeeConstants.Amounts.MaritimeInspectionFee);

        // Public Coastal (New / Ren / Mod)
        void AddPublicCoastal(string name, int prio, string cond, decimal cpf, decimal lf, decimal ifRate)
        {
            list.Add(new(LicensesCategorySeederData.VarMarPubCoastNew, prio, $"Public Coastal New — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePublicCoastalNew, $"{{\"CPF\":{cpf},\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}"));
            list.Add(new(LicensesCategorySeederData.VarMarPubCoastRen, prio, $"Public Coastal Renewal — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePublicCoastalRenewal, $"{{\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
            list.Add(new(LicensesCategorySeederData.VarMarPubCoastMod, prio + 10, $"Public Coastal Modification — {name}", cond,
                FeeConstants.Formulas.LicenseMaritimePublicCoastalModification, $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"CPF\":{cpf},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));
        }

        list.Add(new(LicensesCategorySeederData.VarMarPubCoastMod, 5, "Public Coastal Modification — Administrative Only (No CPF)",
            Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
            $"{{\"FF\":{FeeConstants.Amounts.MaritimeFilingFee},\"MOD\":{FeeConstants.Amounts.MaritimeModificationFee},\"DST\":30}}"));

        AddPublicCoastal("VHF Telephony", 10, Cond(SigEq("transmissionMode", "VHF Telephony")), FeeConstants.Amounts.MarPubCoastVhfCpf, FeeConstants.Amounts.MarPubCoastVhfLf, FeeConstants.Amounts.MarPubCoastVhfIf);
        AddPublicCoastal("HF Telephony — High Power", 20, Cond(SigEq("transmissionMode", "HF Telephony"), SigEq("powerTier", "High")), FeeConstants.Amounts.MarPubCoastHfCpf, FeeConstants.Amounts.MarPubCoastHfHighLf, FeeConstants.Amounts.MarPubCoastHfIf);
        AddPublicCoastal("HF Telephony — Medium Power", 21, Cond(SigEq("transmissionMode", "HF Telephony"), SigEq("powerTier", "Medium")), FeeConstants.Amounts.MarPubCoastHfCpf, FeeConstants.Amounts.MarPubCoastHfMedLf, FeeConstants.Amounts.MarPubCoastHfIf);
        AddPublicCoastal("HF Telephony — Low Power", 22, Cond(SigEq("transmissionMode", "HF Telephony"), SigEq("powerTier", "Low")), FeeConstants.Amounts.MarPubCoastHfCpf, FeeConstants.Amounts.MarPubCoastHfLowLf, FeeConstants.Amounts.MarPubCoastHfIf);
        AddPublicCoastal("HF Telephony — Default (High)", 25, Cond(SigEq("transmissionMode", "HF Telephony")), FeeConstants.Amounts.MarPubCoastHfCpf, FeeConstants.Amounts.MarPubCoastHfHighLf, FeeConstants.Amounts.MarPubCoastHfIf);
        AddPublicCoastal("CW High Power", 30, Cond(SigEq("powerTier", "High")), FeeConstants.Amounts.MarPubCoastHighCpf, FeeConstants.Amounts.MarPubCoastHighLf, FeeConstants.Amounts.MarPubCoastIf);
        AddPublicCoastal("CW Medium Power", 40, Cond(SigEq("powerTier", "Medium")), FeeConstants.Amounts.MarPubCoastMedCpf, FeeConstants.Amounts.MarPubCoastMedLf, FeeConstants.Amounts.MarPubCoastIf);
        AddPublicCoastal("CW Low Power", 50, Cond(SigEq("powerTier", "Low")), FeeConstants.Amounts.MarPubCoastLowCpf, FeeConstants.Amounts.MarPubCoastLowLf, FeeConstants.Amounts.MarPubCoastIf);
        AddPublicCoastal("Default (CW High Power)", 99, Cond(), FeeConstants.Amounts.MarPubCoastHighCpf, FeeConstants.Amounts.MarPubCoastHighLf, FeeConstants.Amounts.MarPubCoastIf);
    }

    private static void AddFlmRules(List<RuleSeedDef> list)
    {
        void AddFlmPair(string name, int prio, string cond, decimal cpf, decimal lf, decimal ifRate)
        {
            var newRates = cpf > 0m
                ? $"{{\"CPF\":{cpf},\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}"
                : $"{{\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}";
            list.Add(new(LicensesCategorySeederData.VarFlmRslNew, prio, $"FLM New — {name}", cond,
                FeeConstants.Formulas.LicenseFlmNew, newRates, ApplySpectrumUserFee: true));
            list.Add(new(LicensesCategorySeederData.VarFlmRslRen, prio, $"FLM Renewal — {name}", cond,
                FeeConstants.Formulas.LicenseFlmRenewal, $"{{\"LF\":{lf},\"IF\":{ifRate},\"DST\":30}}",
                ApplyLateRenewalSurcharge: true, ApplySpectrumUserFee: true));
        }

        // Repeater (RT)
        AddFlmPair("Repeater (RT)", 10, Cond(SigEq("stationClass", "RT")), FeeConstants.Amounts.FlmCpfRepeater, 1320m, 480m);

        // Duplex Fixed (FX)
        AddFlmPair("Fixed (FX) — Duplex High Power", 20, Cond(SigEq("stationClass", "FX"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "High")), 240m, 1200m, 480m);
        AddFlmPair("Fixed (FX) — Duplex Medium Power", 21, Cond(SigEq("stationClass", "FX"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Medium")), 240m, 960m, 480m);
        AddFlmPair("Fixed (FX) — Duplex Low Power", 22, Cond(SigEq("stationClass", "FX"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Low")), 240m, 720m, 480m);
        AddFlmPair("Fixed (FX) — Duplex Default (High)", 23, Cond(SigEq("stationClass", "FX"), SigEq("operationMode", "Duplex")), 240m, 1200m, 480m);

        // Duplex Land Base (FB / FX/FB)
        AddFlmPair("Land Base (FB) — Duplex High Power", 25, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "High")), 240m, 1440m, 480m);
        AddFlmPair("Land Base (FB) — Duplex Medium Power", 26, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Medium")), 240m, 1200m, 480m);
        AddFlmPair("Land Base (FB) — Duplex Low Power", 27, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Low")), 240m, 960m, 480m);
        AddFlmPair("Land Base (FB) — Duplex Default (High)", 28, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("operationMode", "Duplex")), 240m, 1440m, 480m);

        // Duplex Land Mobile (ML)
        AddFlmPair("Land Mobile (ML) — Duplex High Power", 30, Cond(SigEq("stationClass", "ML"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "High")), 240m, 960m, 240m);
        AddFlmPair("Land Mobile (ML) — Duplex Medium Power", 31, Cond(SigEq("stationClass", "ML"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Medium")), 240m, 720m, 240m);
        AddFlmPair("Land Mobile (ML) — Duplex Low Power", 32, Cond(SigEq("stationClass", "ML"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "Low")), 240m, 480m, 240m);
        AddFlmPair("Land Mobile (ML) — Duplex Default (High)", 33, Cond(SigEq("stationClass", "ML"), SigEq("operationMode", "Duplex")), 240m, 960m, 240m);

        // Duplex Portable (P)
        AddFlmPair("Portable (P) — Duplex High Power", 35, Cond(SigEq("stationClass", "P"), SigEq("operationMode", "Duplex"), SigEq("powerTier", "High")), 0m, 960m, 240m);
        AddFlmPair("Portable (P) — Duplex Standard (<=100W)", 36, Cond(SigEq("stationClass", "P"), SigEq("operationMode", "Duplex")), 0m, 480m, 240m);

        // Simplex Fixed (FX)
        AddFlmPair("Fixed (FX) — Simplex High Power", 40, Cond(SigEq("stationClass", "FX"), SigEq("powerTier", "High")), 240m, 600m, 480m);
        AddFlmPair("Fixed (FX) — Simplex Medium Power", 41, Cond(SigEq("stationClass", "FX"), SigEq("powerTier", "Medium")), 240m, 480m, 480m);
        AddFlmPair("Fixed (FX) — Simplex Low Power", 42, Cond(SigEq("stationClass", "FX"), SigEq("powerTier", "Low")), 240m, 360m, 480m);
        AddFlmPair("Fixed (FX) — Simplex Default (High)", 43, Cond(SigEq("stationClass", "FX")), 240m, 600m, 480m);

        // Simplex Land Base (FB / FX/FB)
        AddFlmPair("Land Base (FB) — Simplex High Power", 45, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("powerTier", "High")), 240m, 720m, 480m);
        AddFlmPair("Land Base (FB) — Simplex Medium Power", 46, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("powerTier", "Medium")), 240m, 600m, 480m);
        AddFlmPair("Land Base (FB) — Simplex Low Power", 47, Cond(SigIn("stationClass", "FB", "FX/FB"), SigEq("powerTier", "Low")), 240m, 480m, 480m);
        AddFlmPair("Land Base (FB) — Simplex Default (High)", 48, Cond(SigIn("stationClass", "FB", "FX/FB")), 240m, 720m, 480m);

        // Simplex Land Mobile (ML)
        AddFlmPair("Land Mobile (ML) — Simplex High Power", 50, Cond(SigEq("stationClass", "ML"), SigEq("powerTier", "High")), 240m, 480m, 240m);
        AddFlmPair("Land Mobile (ML) — Simplex Medium Power", 51, Cond(SigEq("stationClass", "ML"), SigEq("powerTier", "Medium")), 240m, 360m, 240m);
        AddFlmPair("Land Mobile (ML) — Simplex Low Power", 52, Cond(SigEq("stationClass", "ML"), SigEq("powerTier", "Low")), 240m, 240m, 240m);
        AddFlmPair("Land Mobile (ML) — Simplex Default (High)", 53, Cond(SigEq("stationClass", "ML")), 240m, 480m, 240m);

        // Simplex Portable (P)
        AddFlmPair("Portable (P) — Simplex High Power", 55, Cond(SigEq("stationClass", "P"), SigEq("powerTier", "High")), 0m, 480m, 240m);
        AddFlmPair("Portable (P) — Simplex Medium Power", 56, Cond(SigEq("stationClass", "P"), SigEq("powerTier", "Medium")), 0m, 360m, 240m);
        AddFlmPair("Portable (P) — Simplex Low Power", 57, Cond(SigEq("stationClass", "P"), SigEq("powerTier", "Low")), 0m, 240m, 240m);
        AddFlmPair("Portable (P) — Simplex Default (Low/Handheld)", 58, Cond(SigEq("stationClass", "P")), 0m, 240m, 240m);

        // FLM Default Fallback (FX Simplex High Power)
        AddFlmPair("Default (FX Simplex High Power)", 99, Cond(), 240m, 600m, 480m);

        // FLM Modification rules
        list.Add(new(LicensesCategorySeederData.VarFlmRslMod, 10, "FLM Modification — Portable (P)",
            Cond(SigEq("stationClass", "P")), FeeConstants.Formulas.LicenseFlmPortableModification,
            $"{{\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarFlmRslMod, 20, "FLM Modification — Administrative Only (No CPF)",
            Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
            $"{{\"FF\":{FeeConstants.Amounts.FlmFilingFee},\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarFlmRslMod, 30, "FLM Modification — Repeater (RT) Technical",
            Cond(SigEq("stationClass", "RT")), FeeConstants.Formulas.LicenseFlmModification,
            $"{{\"FF\":{FeeConstants.Amounts.FlmFilingFee},\"CPF\":{FeeConstants.Amounts.FlmCpfRepeater},\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarFlmRslMod, 99, "FLM Modification — Standard Technical (FX/FB/ML)",
            Cond(), FeeConstants.Formulas.LicenseFlmModification,
            $"{{\"FF\":{FeeConstants.Amounts.FlmFilingFee},\"CPF\":{FeeConstants.Amounts.FlmCpfStandard},\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));
    }

    private static void AddOtherRadioRules(List<RuleSeedDef> list)
    {
        var specs = new (string Name, Guid? NewId, Guid RenId, Guid ModId, decimal Lf, decimal If, decimal Cpf)[]
        {
            ("Microwave", null, LicensesCategorySeederData.VarOtherMicrowaveRen, LicensesCategorySeederData.VarOtherMicrowaveMod, FeeConstants.Amounts.OtherMicrowaveLf, FeeConstants.Amounts.OtherMicrowaveIf, FeeConstants.Amounts.OtherDefaultModCpf),
            ("VSAT", null, LicensesCategorySeederData.VarOtherVsatRen, LicensesCategorySeederData.VarOtherVsatMod, FeeConstants.Amounts.OtherVsatLf, FeeConstants.Amounts.OtherVsatIf, FeeConstants.Amounts.OtherDefaultModCpf),
            ("Public Trunked", null, LicensesCategorySeederData.VarOtherTrunkedRen, LicensesCategorySeederData.VarOtherTrunkedMod, FeeConstants.Amounts.OtherTrunkedLf, FeeConstants.Amounts.OtherTrunkedIf, FeeConstants.Amounts.OtherDefaultModCpf),
            ("BWA", null, LicensesCategorySeederData.VarOtherBwaRen, LicensesCategorySeederData.VarOtherBwaMod, FeeConstants.Amounts.OtherBwaLf, FeeConstants.Amounts.OtherBwaIf, FeeConstants.Amounts.OtherDefaultModCpf),
            ("WDN", LicensesCategorySeederData.VarOtherWdnNew, LicensesCategorySeederData.VarOtherWdnRen, LicensesCategorySeederData.VarOtherWdnMod, FeeConstants.Amounts.OtherWdnLf, FeeConstants.Amounts.OtherWdnIf, FeeConstants.Amounts.OtherWdnCpf),
            ("BTS", null, LicensesCategorySeederData.VarOtherBtsRen, LicensesCategorySeederData.VarOtherBtsMod, FeeConstants.Amounts.OtherBtsLf, FeeConstants.Amounts.OtherBtsIf, FeeConstants.Amounts.OtherBtsCpf)
        };

        foreach (var s in specs)
        {
            if (s.NewId.HasValue)
            {
                list.Add(new(s.NewId.Value, 10, $"{s.Name} — New", Cond(), FeeConstants.Formulas.LicenseOtherNew,
                    $"{{\"CPF\":{s.Cpf},\"LF\":{s.Lf},\"IF\":{s.If},\"DST\":30}}", ApplySpectrumUserFee: true));
            }

            list.Add(new(s.RenId, 10, $"{s.Name} — Renewal", Cond(), FeeConstants.Formulas.LicenseOtherRenewal,
                $"{{\"LF\":{s.Lf},\"IF\":{s.If},\"DST\":30}}", ApplyLateRenewalSurcharge: true, ApplySpectrumUserFee: true));

            list.Add(new(s.ModId, 10, $"{s.Name} Modification — Administrative Only (No CPF)",
                Cond(SigEq("modificationScope", "Administrative")), FeeConstants.Formulas.LicenseOtherModificationAdminOnly,
                $"{{\"FF\":{FeeConstants.Amounts.FlmFilingFee},\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));

            list.Add(new(s.ModId, 20, $"{s.Name} Modification — Technical (with CPF)",
                Cond(), FeeConstants.Formulas.LicenseOtherModification,
                $"{{\"FF\":{FeeConstants.Amounts.FlmFilingFee},\"CPF\":{s.Cpf},\"MOD\":{FeeConstants.Amounts.FlmModificationFee},\"DST\":30}}"));
        }
    }

    private static void AddTvroCatvRules(List<RuleSeedDef> list)
    {
        list.Add(new(LicensesCategorySeederData.VarTvroNew, 10, "TVRO Station License — New", Cond(),
            FeeConstants.Formulas.LicenseTvroNew, $"{{\"LF\":{FeeConstants.Amounts.TvroLicenseFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarTvroRen, 10, "TVRO Station License — Renewal", Cond(),
            FeeConstants.Formulas.LicenseTvroRenewal, $"{{\"LF\":{FeeConstants.Amounts.TvroLicenseFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
        list.Add(new(LicensesCategorySeederData.VarTvroMod, 10, "TVRO Station License — Modification", Cond(),
            FeeConstants.Formulas.LicenseTvroModification, $"{{\"MOD\":{FeeConstants.Amounts.TvroModificationFee},\"DST\":30}}"));

        list.Add(new(LicensesCategorySeederData.VarCatvNew, 10, "CATV Station License — New", Cond(),
            FeeConstants.Formulas.LicenseCatvNew,
            $"{{\"FF\":{FeeConstants.Amounts.CatvFilingFee},\"CPF\":{FeeConstants.Amounts.CatvConstructionPermitFee},\"LF\":{FeeConstants.Amounts.CatvLicenseFee},\"IF\":{FeeConstants.Amounts.CatvInspectionFee},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarCatvRen, 10, "CATV Station License — Renewal", Cond(),
            FeeConstants.Formulas.LicenseCatvRenewal,
            $"{{\"LF\":{FeeConstants.Amounts.CatvLicenseFee},\"IF\":{FeeConstants.Amounts.CatvInspectionFee},\"DST\":30}}", ApplyLateRenewalSurcharge: true));
        list.Add(new(LicensesCategorySeederData.VarCatvMod, 10, "CATV Station License — Modification", Cond(),
            FeeConstants.Formulas.LicenseCatvModification, $"{{\"MOD\":{FeeConstants.Amounts.CatvModificationFee},\"DST\":30}}"));
    }

    private static void AddCopyLicenseRules(List<RuleSeedDef> list)
    {
        list.Add(new(LicensesCategorySeederData.VarLicTrueCopy, 10, "Copy of License — Certified True Copy", Cond(),
            FeeConstants.Formulas.LicenseCertifiedTrueCopy,
            $"{{\"FC\":{FeeConstants.Amounts.PermitCertifiedTrueCopyFirstPage},\"SC\":{FeeConstants.Amounts.PermitCertifiedTrueCopySucceedingPage},\"DST\":30}}"));
        list.Add(new(LicensesCategorySeederData.VarLicDuplicate, 10, "Copy of License — Duplicate Copy", Cond(),
            FeeConstants.Formulas.LicenseDuplicateCopy,
            $"{{\"DUP\":{FeeConstants.Amounts.DuplicateCopyRate},\"DST\":30}}"));
    }
}

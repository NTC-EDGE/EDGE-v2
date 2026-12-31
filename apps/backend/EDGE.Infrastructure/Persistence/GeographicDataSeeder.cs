using System.Reflection;
using System.Text.Json;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace EDGE.Infrastructure.Persistence;

public static class GeographicDataSeeder
{
    public const string NirRegionCode = "PH18";
    public const string NirRegionName = "Negros Island Region (NIR)";

    private static readonly (Guid Id, string Code, string Name)[] NirProvinceSpecs =
    {
        (Guid.Parse("9699a7b6-822c-4b07-8c1a-b43beecd3a4f"), "PH06045", "Negros Occidental"),
        (Guid.Parse("ad9ae43e-10a8-4850-8773-321af3ba248e"), "PH07046", "Negros Oriental"),
        (Guid.Parse("c876186d-3de8-4228-9e67-66dc205c2c48"), "PH07061", "Siquijor")
    };

    public static async Task SeedAsync(ApplicationDbContext context)
    {
        // If regions already exist, do NOT alter existing regions/tenants —
        // only ensure Negros Island Region (NIR, RA 12000) and its 3 provinces are reconciled idempotently.
        if (await context.Regions.AnyAsync())
        {
            await EnsureNegrosIslandRegionAsync(context);
            return;
        }

        // geographic-data.json was generated from the OCHA Philippine admin boundary GeoJSON files
        // and updated for RA 12000 (Negros Island Region Act).
        // It contains 18 regions, 88 provinces, 1,642 municipalities, and 42,048 barangays — no geometry included.
        var regionsData = await LoadEmbeddedSeedDataAsync();
        if (regionsData == null) return;

        int counter = 0;
        foreach (var rData in regionsData)
        {
            var region = new Region
            {
                Id = rData.Id,
                Code = rData.Code,
                Name = rData.Name,
                IsActive = rData.IsActive
            };

            await context.Regions.AddAsync(region);

            if (rData.Provinces != null)
            {
                foreach (var pData in rData.Provinces)
                {
                    var province = new Province
                    {
                        Id = pData.Id,
                        RegionId = region.Id,
                        Code = pData.Code,
                        Name = pData.Name,
                        IsActive = pData.IsActive
                    };

                    await context.Provinces.AddAsync(province);

                    if (pData.Municipalities != null)
                    {
                        foreach (var mData in pData.Municipalities)
                        {
                            var municipality = new Municipality
                            {
                                Id = mData.Id,
                                ProvinceId = province.Id,
                                Code = mData.Code,
                                Name = mData.Name,
                                IsActive = mData.IsActive
                            };

                            await context.Municipalities.AddAsync(municipality);

                            if (mData.Barangays != null)
                            {
                                foreach (var bData in mData.Barangays)
                                {
                                    var barangay = new Barangay
                                    {
                                        Id = bData.Id,
                                        MunicipalityId = municipality.Id,
                                        Code = bData.Code,
                                        Name = bData.Name,
                                        IsActive = bData.IsActive
                                    };

                                    await context.Barangays.AddAsync(barangay);
                                    counter++;
                                    if (counter % 1000 == 0)
                                    {
                                        await context.SaveChangesAsync();
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        await context.SaveChangesAsync();
    }

    /// <summary>
    /// Idempotently ensures Negros Island Region (NIR, PH18) exists on already-seeded databases
    /// and re-parents only Negros Occidental, Negros Oriental, and Siquijor to NIR while preserving
    /// every existing Region, Province, Municipality, and Barangay GUID and Code.
    /// Never modifies, deletes, or re-keys any other region, tenant, field office, or application.
    /// </summary>
    private static async Task EnsureNegrosIslandRegionAsync(ApplicationDbContext context)
    {
        var existingRegions = await context.Regions.ToListAsync();
        var nirRegion = existingRegions.FirstOrDefault(r =>
            r.Id == SeedConstants.NegrosIslandRegionId ||
            string.Equals(r.Code?.Trim(), NirRegionCode, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(r.Code?.Trim(), "NIR", StringComparison.OrdinalIgnoreCase) ||
            (!string.IsNullOrWhiteSpace(r.Name) && r.Name.Contains("Negros Island", StringComparison.OrdinalIgnoreCase)));

        bool hasChanges = false;
        if (nirRegion == null)
        {
            nirRegion = new Region
            {
                Id = SeedConstants.NegrosIslandRegionId,
                Code = NirRegionCode,
                Name = NirRegionName,
                IsActive = true
            };
            await context.Regions.AddAsync(nirRegion);
            hasChanges = true;
        }

        var nirProvinceIds = NirProvinceSpecs.Select(p => p.Id).ToList();
        var nirProvinceCodes = NirProvinceSpecs.Select(p => p.Code).ToList();
        var existingNirProvinces = await context.Provinces
            .Where(p => nirProvinceIds.Contains(p.Id) || nirProvinceCodes.Contains(p.Code))
            .ToListAsync();

        var missingProvinceCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var spec in NirProvinceSpecs)
        {
            var province = existingNirProvinces.FirstOrDefault(p =>
                p.Id == spec.Id ||
                string.Equals(p.Code, spec.Code, StringComparison.OrdinalIgnoreCase));

            if (province != null)
            {
                if (province.RegionId != nirRegion.Id)
                {
                    province.RegionId = nirRegion.Id;
                    hasChanges = true;
                }
            }
            else
            {
                missingProvinceCodes.Add(spec.Code);
            }
        }

        if (hasChanges)
        {
            await context.SaveChangesAsync();
        }

        // Fast path: all 3 NIR provinces already existed in the database and now belong to NIR.
        if (missingProvinceCodes.Count == 0)
        {
            return;
        }

        // Backfill any missing NIR provinces (and their missing municipalities/barangays) from embedded JSON.
        var regionsData = await LoadEmbeddedSeedDataAsync();
        var nirSeed = regionsData?.FirstOrDefault(r =>
            r.Id == SeedConstants.NegrosIslandRegionId ||
            string.Equals(r.Code, NirRegionCode, StringComparison.OrdinalIgnoreCase));

        if (nirSeed?.Provinces == null)
        {
            return;
        }

        var existingMuniIds = (await context.Municipalities.Select(m => m.Id).ToListAsync()).ToHashSet();
        var existingMuniCodes = (await context.Municipalities.Select(m => m.Code).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var existingBrgyIds = (await context.Barangays.Select(b => b.Id).ToListAsync()).ToHashSet();
        var existingBrgyCodes = (await context.Barangays.Select(b => b.Code).ToListAsync())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        int counter = 0;
        foreach (var pData in nirSeed.Provinces)
        {
            if (!missingProvinceCodes.Contains(pData.Code))
            {
                continue;
            }

            var province = new Province
            {
                Id = pData.Id,
                RegionId = nirRegion.Id,
                Code = pData.Code,
                Name = pData.Name,
                IsActive = pData.IsActive
            };
            await context.Provinces.AddAsync(province);

            if (pData.Municipalities != null)
            {
                foreach (var mData in pData.Municipalities)
                {
                    Guid municipalityId = mData.Id;
                    if (!existingMuniIds.Contains(mData.Id) && !existingMuniCodes.Contains(mData.Code))
                    {
                        var municipality = new Municipality
                        {
                            Id = mData.Id,
                            ProvinceId = province.Id,
                            Code = mData.Code,
                            Name = mData.Name,
                            IsActive = mData.IsActive
                        };
                        await context.Municipalities.AddAsync(municipality);
                        existingMuniIds.Add(mData.Id);
                        existingMuniCodes.Add(mData.Code);
                    }

                    if (mData.Barangays != null)
                    {
                        foreach (var bData in mData.Barangays)
                        {
                            if (existingBrgyIds.Contains(bData.Id) || existingBrgyCodes.Contains(bData.Code))
                            {
                                continue;
                            }

                            var barangay = new Barangay
                            {
                                Id = bData.Id,
                                MunicipalityId = municipalityId,
                                Code = bData.Code,
                                Name = bData.Name,
                                IsActive = bData.IsActive
                            };
                            await context.Barangays.AddAsync(barangay);
                            existingBrgyIds.Add(bData.Id);
                            existingBrgyCodes.Add(bData.Code);
                            counter++;
                            if (counter % 500 == 0)
                            {
                                await context.SaveChangesAsync();
                            }
                        }
                    }
                }
            }
        }

        await context.SaveChangesAsync();
    }

    private static async Task<List<RegionSeedModel>?> LoadEmbeddedSeedDataAsync()
    {
        var assembly = Assembly.GetExecutingAssembly();
        var resourceName = "EDGE.Infrastructure.Persistence.SeedData.geographic-data.json";

        using var stream = assembly.GetManifestResourceStream(resourceName);
        if (stream == null)
        {
            throw new FileNotFoundException($"Embedded resource '{resourceName}' not found.");
        }

        using var reader = new StreamReader(stream);
        var json = await reader.ReadToEndAsync();

        var options = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };

        return JsonSerializer.Deserialize<List<RegionSeedModel>>(json, options);
    }

    private class RegionSeedModel
    {
        public Guid Id { get; set; }
        public string Code { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public bool IsActive { get; set; }
        public List<ProvinceSeedModel>? Provinces { get; set; }
    }

    private class ProvinceSeedModel
    {
        public Guid Id { get; set; }
        public string Code { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public bool IsActive { get; set; }
        public List<MunicipalitySeedModel>? Municipalities { get; set; }
    }

    private class MunicipalitySeedModel
    {
        public Guid Id { get; set; }
        public string Code { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public bool IsActive { get; set; }
        public List<BarangaySeedModel>? Barangays { get; set; }
    }

    private class BarangaySeedModel
    {
        public Guid Id { get; set; }
        public string Code { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public bool IsActive { get; set; }
    }
}

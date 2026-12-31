using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace EDGE.Application.UnitTests.Persistence;

public class GeographicDataSeederTests
{
    private static readonly Guid RegionViId = Guid.Parse("4d630fe1-e64b-4528-8c3d-8bdd4b57775b");
    private static readonly Guid RegionViiId = Guid.Parse("8c523f78-3af4-405b-b718-b7c82490ef35");
    private static readonly Guid NegrosOccidentalId = Guid.Parse("9699a7b6-822c-4b07-8c1a-b43beecd3a4f");
    private static readonly Guid NegrosOrientalId = Guid.Parse("ad9ae43e-10a8-4850-8773-321af3ba248e");
    private static readonly Guid SiquijorId = Guid.Parse("c876186d-3de8-4228-9e67-66dc205c2c48");
    private static readonly Guid BacolodAlangilanBarangayId = Guid.Parse("b71fc607-d520-4608-acc1-59a8a8f1e0c1");

    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: $"GeoSeederTests_{Guid.NewGuid():N}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task SeedAsync_FreshDatabase_SeedsAll18RegionsIncludingNirWithExactCounts()
    {
        await using var context = CreateInMemoryContext();

        await GeographicDataSeeder.SeedAsync(context);

        Assert.Equal(18, await context.Regions.CountAsync());
        Assert.Equal(88, await context.Provinces.CountAsync());
        Assert.Equal(1642, await context.Municipalities.CountAsync());
        Assert.Equal(42048, await context.Barangays.CountAsync());

        // Verify NIR (PH18)
        var nir = await context.Regions
            .Include(r => r.Provinces)
                .ThenInclude(p => p.Municipalities)
                    .ThenInclude(m => m.Barangays)
            .FirstOrDefaultAsync(r => r.Code == GeographicDataSeeder.NirRegionCode);

        Assert.NotNull(nir);
        Assert.Equal(SeedConstants.NegrosIslandRegionId, nir!.Id);
        Assert.Equal("Negros Island Region (NIR)", nir.Name);
        Assert.True(nir.IsActive);
        Assert.Equal(3, nir.Provinces.Count);

        var negOcc = nir.Provinces.Single(p => p.Id == NegrosOccidentalId);
        Assert.Equal("PH06045", negOcc.Code);
        Assert.Equal(32, negOcc.Municipalities.Count);
        Assert.Equal(662, negOcc.Municipalities.Sum(m => m.Barangays.Count));

        var negOr = nir.Provinces.Single(p => p.Id == NegrosOrientalId);
        Assert.Equal("PH07046", negOr.Code);
        Assert.Equal(25, negOr.Municipalities.Count);
        Assert.Equal(557, negOr.Municipalities.Sum(m => m.Barangays.Count));

        var siq = nir.Provinces.Single(p => p.Id == SiquijorId);
        Assert.Equal("PH07061", siq.Code);
        Assert.Equal(6, siq.Municipalities.Count);
        Assert.Equal(134, siq.Municipalities.Sum(m => m.Barangays.Count));

        // Verify Region VI (PH06) keeps its original ID and remaining 5 provinces
        var regionVi = await context.Regions
            .Include(r => r.Provinces)
            .FirstOrDefaultAsync(r => r.Id == RegionViId);
        Assert.NotNull(regionVi);
        Assert.Equal("PH06", regionVi!.Code);
        Assert.Equal(5, regionVi.Provinces.Count);
        Assert.DoesNotContain(regionVi.Provinces, p => p.Id == NegrosOccidentalId);

        // Verify Region VII (PH07) keeps its original ID and remaining 2 provinces
        var regionVii = await context.Regions
            .Include(r => r.Provinces)
            .FirstOrDefaultAsync(r => r.Id == RegionViiId);
        Assert.NotNull(regionVii);
        Assert.Equal("PH07", regionVii!.Code);
        Assert.Equal(2, regionVii.Provinces.Count);
        Assert.DoesNotContain(regionVii.Provinces, p => p.Id == NegrosOrientalId || p.Id == SiquijorId);
    }

    [Fact]
    public async Task SeedAsync_AlreadySeeded17RegionDatabase_AddsNirAndReparents3ProvincesWithoutAffectingExistingRegionsOrReferences()
    {
        await using var context = CreateInMemoryContext();

        // Simulate a legacy already-seeded database where PH06 owns Negros Occidental
        // and PH07 owns Negros Oriental & Siquijor, along with active Tenants, FieldOffices, and ApplicantDetails.
        var regionI = new Region { Id = SeedConstants.CentralRegionId, Code = "PH01", Name = "Region I (Ilocos Region)", IsActive = true };
        var regionVi = new Region { Id = RegionViId, Code = "PH06", Name = "Region VI (Western Visayas)", IsActive = true };
        var regionVii = new Region { Id = RegionViiId, Code = "PH07", Name = "Region VII (Central Visayas)", IsActive = true };
        context.Regions.AddRange(regionI, regionVi, regionVii);

        var iloilo = new Province { Id = Guid.Parse("52d1da2e-6394-415c-aada-ce0e2c3d397e"), RegionId = RegionViId, Code = "PH06030", Name = "Iloilo", IsActive = true };
        var cebu = new Province { Id = Guid.Parse("3f2122ff-166a-4715-9f11-eb8bc0b19b39"), RegionId = RegionViiId, Code = "PH07022", Name = "Cebu", IsActive = true };
        var negOcc = new Province { Id = NegrosOccidentalId, RegionId = RegionViId, Code = "PH06045", Name = "Negros Occidental", IsActive = true };
        var negOr = new Province { Id = NegrosOrientalId, RegionId = RegionViiId, Code = "PH07046", Name = "Negros Oriental", IsActive = true };
        var siq = new Province { Id = SiquijorId, RegionId = RegionViiId, Code = "PH07061", Name = "Siquijor", IsActive = true };
        context.Provinces.AddRange(iloilo, cebu, negOcc, negOr, siq);

        var bacolodMuni = new Municipality
        {
            Id = Guid.NewGuid(),
            ProvinceId = NegrosOccidentalId,
            Code = "PH0604501",
            Name = "Bacolod City (Capital)",
            IsActive = true
        };
        var alangilanBrgy = new Barangay
        {
            Id = BacolodAlangilanBarangayId,
            MunicipalityId = bacolodMuni.Id,
            Code = "PH0604501001",
            Name = "Alangilan",
            IsActive = true
        };
        context.Municipalities.Add(bacolodMuni);
        context.Barangays.Add(alangilanBrgy);

        // Existing Tenants, FieldOffice, and ApplicantDetail bound to existing regions & barangays
        var tenantR6 = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VI", Code = "NTC-R06", RegionId = RegionViId, IsActive = true };
        var tenantR7 = new Tenant { Id = Guid.NewGuid(), Name = "NTC Region VII", Code = "NTC-R07", RegionId = RegionViiId, IsActive = true };
        var fieldOfficeR7 = new FieldOffice
        {
            Id = Guid.NewGuid(),
            TenantId = tenantR7.Id,
            Name = "Dumaguete Extension Office",
            Code = "NTC-R07-DGT",
            Category = FieldOfficeCategory.Extension,
            RegionId = RegionViiId,
            ProvinceId = NegrosOrientalId,
            OfficerInChargeId = Guid.NewGuid(),
            IsActive = true
        };
        var applicantDetail = new ApplicantDetail
        {
            Id = Guid.NewGuid(),
            FirstName = "Juan",
            LastName = "Dela Cruz",
            BarangayId = BacolodAlangilanBarangayId
        };
        context.Tenants.AddRange(tenantR6, tenantR7);
        context.FieldOffices.Add(fieldOfficeR7);
        context.ApplicantDetails.Add(applicantDetail);
        await context.SaveChangesAsync();

        // Act: Run SeedAsync twice to verify idempotency on an already-seeded database
        await GeographicDataSeeder.SeedAsync(context);
        await GeographicDataSeeder.SeedAsync(context);

        // Assert: NIR added cleanly without duplicates
        var nirRegions = await context.Regions.Where(r => r.Code == GeographicDataSeeder.NirRegionCode).ToListAsync();
        Assert.Single(nirRegions);
        var nir = nirRegions[0];
        Assert.Equal(SeedConstants.NegrosIslandRegionId, nir.Id);
        Assert.Equal("Negros Island Region (NIR)", nir.Name);

        // Existing 3 regions are completely untouched
        Assert.Equal(4, await context.Regions.CountAsync());
        Assert.Equal("Region VI (Western Visayas)", (await context.Regions.FindAsync(RegionViId))!.Name);
        Assert.Equal("Region VII (Central Visayas)", (await context.Regions.FindAsync(RegionViiId))!.Name);

        // Only the 3 NIR provinces were re-parented, keeping their exact GUIDs and Codes
        Assert.Equal(nir.Id, (await context.Provinces.FindAsync(NegrosOccidentalId))!.RegionId);
        Assert.Equal(nir.Id, (await context.Provinces.FindAsync(NegrosOrientalId))!.RegionId);
        Assert.Equal(nir.Id, (await context.Provinces.FindAsync(SiquijorId))!.RegionId);

        // Iloilo and Cebu remain on Region VI and Region VII
        Assert.Equal(RegionViId, (await context.Provinces.FindAsync(iloilo.Id))!.RegionId);
        Assert.Equal(RegionViiId, (await context.Provinces.FindAsync(cebu.Id))!.RegionId);

        // Existing Tenants, FieldOffice, and ApplicantDetail remain 100% intact and unbroken
        Assert.Equal(RegionViId, (await context.Tenants.FindAsync(tenantR6.Id))!.RegionId);
        Assert.Equal(RegionViiId, (await context.Tenants.FindAsync(tenantR7.Id))!.RegionId);
        Assert.Equal(RegionViiId, (await context.FieldOffices.FindAsync(fieldOfficeR7.Id))!.RegionId);
        Assert.Equal(NegrosOrientalId, (await context.FieldOffices.FindAsync(fieldOfficeR7.Id))!.ProvinceId);
        Assert.Equal(BacolodAlangilanBarangayId, (await context.ApplicantDetails.FindAsync(applicantDetail.Id))!.BarangayId);
        Assert.NotNull(await context.Barangays.FindAsync(BacolodAlangilanBarangayId));
    }

    [Fact]
    public async Task SeedAsync_WhenAdminManuallyCreatedNirRegion_ReusesExistingNirWithoutDuplicates()
    {
        await using var context = CreateInMemoryContext();

        var manualNirId = Guid.NewGuid();
        context.Regions.AddRange(
            new Region { Id = RegionViId, Code = "PH06", Name = "Region VI (Western Visayas)", IsActive = true },
            new Region { Id = RegionViiId, Code = "PH07", Name = "Region VII (Central Visayas)", IsActive = true },
            new Region { Id = manualNirId, Code = "NIR", Name = "Negros Island Region", IsActive = true });

        context.Provinces.AddRange(
            new Province { Id = NegrosOccidentalId, RegionId = RegionViId, Code = "PH06045", Name = "Negros Occidental", IsActive = true },
            new Province { Id = NegrosOrientalId, RegionId = RegionViiId, Code = "PH07046", Name = "Negros Oriental", IsActive = true },
            new Province { Id = SiquijorId, RegionId = RegionViiId, Code = "PH07061", Name = "Siquijor", IsActive = true });
        await context.SaveChangesAsync();

        await GeographicDataSeeder.SeedAsync(context);

        // Must reuse the existing manual NIR record and NOT create a duplicate PH18 row
        Assert.Equal(3, await context.Regions.CountAsync());
        Assert.Equal(manualNirId, (await context.Provinces.FindAsync(NegrosOccidentalId))!.RegionId);
        Assert.Equal(manualNirId, (await context.Provinces.FindAsync(NegrosOrientalId))!.RegionId);
        Assert.Equal(manualNirId, (await context.Provinces.FindAsync(SiquijorId))!.RegionId);
    }
}

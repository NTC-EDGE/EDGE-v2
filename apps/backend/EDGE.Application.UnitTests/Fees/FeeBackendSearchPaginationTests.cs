using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using EDGE.Application.Fees.Queries;
using EDGE.Application.ServiceFees.Queries;
using EDGE.Application.Services.Queries.GetServices;
using EDGE.Application.ServiceVariantElementFees.Queries.GetServiceVariantElementFees;
using EDGE.Application.ServiceVariantFees.Queries.GetServiceVariantFees;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Fees;

public class FeeBackendSearchPaginationTests
{
    private static ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"FeeSearchTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task GetFees_SearchesAtDatabaseLevel_DeduplicatesCanonicalCodes_AndPaginates()
    {
        await using var context = CreateDbContext();
        context.Fees.AddRange(
            new Fee { Id = Guid.NewGuid(), Code = "FF", Name = "Filing Fee", Description = "Standard filing charge", IsActive = true },
            new Fee { Id = Guid.NewGuid(), Code = "FILING_FEE", Name = "Filing Fee", Description = "Legacy alias", IsActive = true },
            new Fee { Id = Guid.NewGuid(), Code = "DST", Name = "Documentary Stamp Tax", Description = "RA 10963 stamp tax", IsActive = true },
            new Fee { Id = Guid.NewGuid(), Code = "SUF", Name = "Spectrum User Fee", Description = "Annual spectrum charge", IsActive = true }
        );
        await context.SaveChangesAsync();

        var repo = new FeeRepository(context);
        var handler = new GetFeesQueryHandler(repo);

        // 1. Trimmed, case-insensitive search by description
        var stampResult = await handler.Handle(new GetFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "  ra 10963 "), CancellationToken.None);
        stampResult.TotalCount.Should().Be(1);
        stampResult.Data.Should().ContainSingle(f => f.Code == "DST");

        // 2. Canonical deduplication & pagination (3 unique fees, pageSize 2 -> 2 pages)
        var page1 = await handler.Handle(new GetFeesQuery(PageNumber: 1, PageSize: 2), CancellationToken.None);
        page1.TotalCount.Should().Be(3);
        page1.TotalPages.Should().Be(2);
        page1.Data.Should().HaveCount(2);

        var page2 = await handler.Handle(new GetFeesQuery(PageNumber: 2, PageSize: 2), CancellationToken.None);
        page2.TotalCount.Should().Be(3);
        page2.Data.Should().HaveCount(1);
    }

    [Fact]
    public async Task GetServiceFees_SearchesByCodeNameAndAmount_PreservesFullGroupAndPaginates()
    {
        await using var context = CreateDbContext();
        var cat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PERMIT", Type = ServiceCategoryType.Permit };
        var svcA = new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Permit to Import", Code = "NTC-IMP" };
        var svcB = new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Dealer Registration", Code = "NTC-DLR" };
        var feeFf = new Fee { Id = Guid.NewGuid(), Code = "FF", Name = "Filing Fee", IsActive = true };
        var feeDst = new Fee { Id = Guid.NewGuid(), Code = "DST", Name = "Documentary Stamp Tax", IsActive = true };
        var feeReg = new Fee { Id = Guid.NewGuid(), Code = "REG", Name = "Registration Fee", IsActive = true };

        context.ServiceCategories.Add(cat);
        context.Services.AddRange(svcA, svcB);
        context.Fees.AddRange(feeFf, feeDst, feeReg);
        context.ServiceFees.AddRange(
            new ServiceFee { Id = Guid.NewGuid(), ServiceId = svcA.Id, FeeId = feeFf.Id, Amount = 240m, IsActive = true },
            new ServiceFee { Id = Guid.NewGuid(), ServiceId = svcA.Id, FeeId = feeDst.Id, Amount = 30m, IsActive = true },
            new ServiceFee { Id = Guid.NewGuid(), ServiceId = svcB.Id, FeeId = feeReg.Id, Amount = 600m, IsActive = true }
        );
        await context.SaveChangesAsync();

        var repo = new ServiceFeeRepository(context);
        var handler = new GetServiceFeesQueryHandler(repo);

        // Searching by a single component fee ("FF") must preserve ALL sibling fees (FF + DST = 270) in the matched service group
        var byFeeCode = await handler.Handle(new GetServiceFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: " FF "), CancellationToken.None);
        byFeeCode.TotalCount.Should().Be(1);
        var group = byFeeCode.Data.Should().ContainSingle().Subject;
        group.ServiceName.Should().Be("Permit to Import");
        group.Fees.Should().HaveCount(2);
        group.TotalAmount.Should().Be(270m);

        // Searching by rate amount ("₱600") must match Dealer Registration
        var byAmount = await handler.Handle(new GetServiceFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "₱600"), CancellationToken.None);
        byAmount.TotalCount.Should().Be(1);
        byAmount.Data.Should().ContainSingle(g => g.ServiceName == "Dealer Registration");

        // Pagination across groups (2 groups, pageSize 1)
        var page1 = await handler.Handle(new GetServiceFeesQuery(PageNumber: 1, PageSize: 1), CancellationToken.None);
        page1.TotalCount.Should().Be(2);
        page1.TotalPages.Should().Be(2);
        page1.Data.Should().HaveCount(1);
    }

    [Fact]
    public async Task GetServiceVariantFees_SearchesFormulaFormattedTypeAndFeeCode_WithoutCorruptingGroup()
    {
        await using var context = CreateDbContext();
        var cat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Certificates", Code = "CERT", Type = ServiceCategoryType.Certificate };
        var svcExam = new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Radio Operator Exam", Code = "NTC-EXAM" };
        var svcRroc = new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "RROC-RLM Certificate", Code = "NTC-RROC" };

        var varFirstTaker = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = svcExam.Id,
            Type = ServiceVariantType.FirstTaker,
            Description = "Commercial Exam First Taker"
        };
        var varRenewal = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = svcRroc.Id,
            Type = ServiceVariantType.Renewal,
            Description = "RROC-RLM Renewal"
        };

        var feeExam = new Fee { Id = Guid.NewGuid(), Code = "EXAM", Name = "Examination Fee", IsActive = true };
        var feeRoc = new Fee { Id = Guid.NewGuid(), Code = "ROC", Name = "Radio Operator Certificate Fee", IsActive = true };
        var feeDst = new Fee { Id = Guid.NewGuid(), Code = "DST", Name = "Documentary Stamp Tax", IsActive = true };

        context.ServiceCategories.Add(cat);
        context.Services.AddRange(svcExam, svcRroc);
        context.ServiceVariants.AddRange(varFirstTaker, varRenewal);
        context.Fees.AddRange(feeExam, feeRoc, feeDst);
        context.ServiceVariantFees.AddRange(
            new ServiceVariantFee { Id = Guid.NewGuid(), ServiceVariantId = varFirstTaker.Id, FeeId = feeExam.Id, Amount = 50m, IsActive = true },
            new ServiceVariantFee { Id = Guid.NewGuid(), ServiceVariantId = varRenewal.Id, FeeId = feeRoc.Id, Amount = 60m, IsActive = true },
            new ServiceVariantFee { Id = Guid.NewGuid(), ServiceVariantId = varRenewal.Id, FeeId = feeDst.Id, Amount = 30m, IsActive = true }
        );
        context.ServiceVariantFormulas.Add(new ServiceVariantFormula
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = varRenewal.Id,
            FormulaExpression = "TOTAL = (ROC)(YR) + DST + SUR",
            ApplyLateRenewalSurcharge = true
        });
        await context.SaveChangesAsync();

        var repo = new ServiceVariantFeeRepository(context);
        var formulaRepo = new ServiceVariantFormulaRepository(context);
        var handler = new GetServiceVariantFeesQueryHandler(repo, formulaRepo);

        // 1. Search by statutory formula expression
        var byFormula = await handler.Handle(new GetServiceVariantFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "(ROC)(YR)"), CancellationToken.None);
        byFormula.TotalCount.Should().Be(1);
        var renewalGroup = byFormula.Data.Should().ContainSingle().Subject;
        renewalGroup.ServiceVariantId.Should().Be(varRenewal.Id);
        renewalGroup.StatutoryFormula.Should().Be("TOTAL = (ROC)(YR) + DST + SUR");
        renewalGroup.Fees.Should().HaveCount(2);
        renewalGroup.TotalBaseAmount.Should().Be(90m);

        // 2. Search by spaced application type label ("First Taker")
        var bySpacedType = await handler.Handle(new GetServiceVariantFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "First Taker"), CancellationToken.None);
        bySpacedType.TotalCount.Should().Be(1);
        bySpacedType.Data.Should().ContainSingle(g => g.ServiceVariantId == varFirstTaker.Id);

        // 3. Search by single component fee code ("DST") preserves full variant group (ROC + DST)
        var byComponentFee = await handler.Handle(new GetServiceVariantFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "DST"), CancellationToken.None);
        byComponentFee.TotalCount.Should().Be(1);
        byComponentFee.Data[0].Fees.Should().HaveCount(2);
        byComponentFee.Data[0].TotalBaseAmount.Should().Be(90m);
    }

    [Fact]
    public async Task GetServiceVariantElementFees_SearchesElementFormulaAndAmount_AndPaginates()
    {
        await using var context = CreateDbContext();
        var cat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC", Type = ServiceCategoryType.License };
        var svc = new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Fixed Land Mobile Radio", Code = "NTC-FLM" };
        var variant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = svc.Id,
            Type = ServiceVariantType.CivicActionGroup,
            Description = "Civic Action Group Station"
        };
        var elemFx = new Element { Id = Guid.NewGuid(), Code = "FX_LOW", Name = "Fixed Station Low Power", Description = "Up to 50W" };
        var elemMl = new Element { Id = Guid.NewGuid(), Code = "ML_LOW", Name = "Mobile Land Low Power", Description = "Mobile VHF" };
        var feeLf = new Fee { Id = Guid.NewGuid(), Code = "LF", Name = "License Fee", IsActive = true };

        context.ServiceCategories.Add(cat);
        context.Services.Add(svc);
        context.ServiceVariants.Add(variant);
        context.Elements.AddRange(elemFx, elemMl);
        context.Fees.Add(feeLf);
        context.ServiceVariantElementFees.AddRange(
            new ServiceVariantElementFee { Id = Guid.NewGuid(), ServiceVariantId = variant.Id, ElementId = elemFx.Id, FeeId = feeLf.Id, Amount = 480m, IsActive = true },
            new ServiceVariantElementFee { Id = Guid.NewGuid(), ServiceVariantId = variant.Id, ElementId = elemMl.Id, FeeId = feeLf.Id, Amount = 480m, IsActive = true }
        );
        context.ServiceVariantElementFormulas.Add(new ServiceVariantElementFormula
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variant.Id,
            ElementId = elemFx.Id,
            FormulaExpression = "TOTAL = FF + (LF)(YR) + (IF)(YR) + DST",
            ApplyLateRenewalSurcharge = true
        });
        await context.SaveChangesAsync();

        var repo = new ServiceVariantElementFeeRepository(context);
        var formulaRepo = new ServiceVariantFormulaRepository(context);
        var handler = new GetServiceVariantElementFeesQueryHandler(repo, formulaRepo);

        // 1. Search by element formula
        var byFormula = await handler.Handle(new GetServiceVariantElementFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "(IF)(YR)"), CancellationToken.None);
        byFormula.TotalCount.Should().Be(1);
        byFormula.Data[0].ElementFees.Should().HaveCount(2);
        byFormula.Data[0].TotalBaseAmount.Should().Be(480m);

        // 2. Search by spaced application type ("Civic Action Group")
        var bySpacedType = await handler.Handle(new GetServiceVariantElementFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "Civic Action Group"), CancellationToken.None);
        bySpacedType.TotalCount.Should().Be(1);

        // 3. Search by element description ("50W")
        var byElemDesc = await handler.Handle(new GetServiceVariantElementFeesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "50W"), CancellationToken.None);
        byElemDesc.TotalCount.Should().Be(1);
    }

    [Fact]
    public async Task GetServices_SearchesAndPaginatesAtDatabaseLevel()
    {
        await using var context = CreateDbContext();
        var cat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC", Type = ServiceCategoryType.License };
        context.ServiceCategories.Add(cat);
        context.Services.AddRange(
            new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Amateur Radio License", Code = "AMA-01", Description = "Amateur service" },
            new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Ship Station License", Code = "MAR-01", Description = "Maritime radio" },
            new Service { Id = Guid.NewGuid(), ServiceCategoryId = cat.Id, Name = "Aeronautical Station License", Code = "AERO-01", Description = "Aviation radio" }
        );
        await context.SaveChangesAsync();

        var repo = new ServiceRepository(context);
        var handler = new GetServicesQueryHandler(repo);

        var searchRes = await handler.Handle(new GetServicesQuery(PageNumber: 1, PageSize: 10, SearchTerm: "  maritime "), CancellationToken.None);
        searchRes.TotalCount.Should().Be(1);
        searchRes.Data.Should().ContainSingle(s => s.Code == "MAR-01");

        var page1 = await handler.Handle(new GetServicesQuery(PageNumber: 1, PageSize: 2), CancellationToken.None);
        page1.TotalCount.Should().Be(3);
        page1.TotalPages.Should().Be(2);
        page1.Data.Should().HaveCount(2);
    }
}

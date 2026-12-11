using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Receipts.Helpers;
using EDGE.Application.Reports.Constants;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Application.UacsAccounts.Commands.CreateUacsAccount;
using EDGE.Application.UacsAccounts.Commands.DeleteUacsAccount;
using EDGE.Application.UacsAccounts.Commands.RemapUacsAccount;
using EDGE.Application.UacsAccounts.Commands.UpdateUacsAccount;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Reports;
using FluentAssertions;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas.Parser;
using Microsoft.EntityFrameworkCore;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace EDGE.Application.UnitTests.UacsAccounts;

public sealed class UacsAccountCrudAndMappingTests
{
    public UacsAccountCrudAndMappingTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"uacs-tests-{Guid.NewGuid():N}")
            .Options;
        return new ApplicationDbContext(options);
    }

    private static string ExtractPdfText(byte[] pdfBytes)
    {
        using var ms = new MemoryStream(pdfBytes);
        using var reader = new PdfReader(ms);
        using var pdf = new PdfDocument(reader);
        var sb = new StringBuilder();
        for (int i = 1; i <= pdf.GetNumberOfPages(); i++)
        {
            sb.AppendLine(PdfTextExtractor.GetTextFromPage(pdf.GetPage(i)));
        }
        return sb.ToString();
    }

    [Fact]
    public async Task Seeder_ShouldSeedAll15AccountsIdempotently_ProtectAdminEdits_AndBackfillFeeLinks()
    {
        await using var context = CreateInMemoryContext();

        // Seed two unlinked Master Fees beforehand
        var permitFee = new Fee { Code = "PUR", Name = "Permit to Purchase", IsActive = true };
        var sufFee = new Fee { Code = "SUF", Name = "Spectrum User's Fee (SUF)", IsActive = true };
        context.Fees.AddRange(permitFee, sufFee);
        await context.SaveChangesAsync();

        // First seed run
        await UacsAccountDataSeeder.SeedAsync(context);

        var seededAccounts = await context.UacsAccounts.ToListAsync();
        seededAccounts.Should().HaveCount(15);
        seededAccounts.Should().Contain(a => a.Code == SoaUacsAccountMapper.CodePermit && !a.IsTax);
        seededAccounts.Should().Contain(a => a.Code == SoaUacsAccountMapper.CodeDstDueToBir && a.IsTax && a.SoaDisplayCode == SoaUacsAccountMapper.CodeDstSoaRevenue);

        // Unlinked fees should have been backfilled automatically
        var refreshedPermit = await context.Fees.Include(f => f.UacsAccount).FirstAsync(f => f.Id == permitFee.Id);
        var refreshedSuf = await context.Fees.Include(f => f.UacsAccount).FirstAsync(f => f.Id == sufFee.Id);
        refreshedPermit.UacsAccount!.Code.Should().Be(SoaUacsAccountMapper.CodePermit);
        refreshedSuf.UacsAccount!.Code.Should().Be(SoaUacsAccountMapper.CodeSpectrumSuf);

        // Simulate Admin modifying an account title
        var permitAccount = seededAccounts.First(a => a.Code == SoaUacsAccountMapper.CodePermit);
        permitAccount.Title = "Permit Fees (Admin Customized)";
        permitAccount.LastModifiedBy = "admin@ntc.gov.ph";
        await context.SaveChangesAsync();

        // Re-run seeder: must stay idempotent (still 15) and preserve Admin's customized title
        await UacsAccountDataSeeder.SeedAsync(context);

        var afterSecondRun = await context.UacsAccounts.ToListAsync();
        afterSecondRun.Should().HaveCount(15);
        afterSecondRun.First(a => a.Code == SoaUacsAccountMapper.CodePermit)
            .Title.Should().Be("Permit Fees (Admin Customized)");
    }

    [Fact]
    public async Task CreateAndUpdate_ShouldEnforceUniqueCodes_AndBlockCircularRemapping()
    {
        await using var context = CreateInMemoryContext();
        var repo = new UacsAccountRepository(context);
        var uow = new UnitOfWork(context);

        var createHandler = new CreateUacsAccountCommandHandler(repo, uow);
        var updateHandler = new UpdateUacsAccountCommandHandler(repo, uow);

        var accA = await createHandler.Handle(new CreateUacsAccountCommand(
            Code: "4-02-01-980",
            Title: "Satellite Broadband Fee",
            LegalBasis: "NTC MC 2026-01",
            NgcdsBucket: "Suf",
            DailyReportColumn: "Suf"), CancellationToken.None);

        var accB = await createHandler.Handle(new CreateUacsAccountCommand(
            Code: "4-02-01-981",
            Title: "Satellite Broadband Consolidated Fee",
            LegalBasis: "NTC MC 2026-02"), CancellationToken.None);

        // Duplicate code must be rejected
        Func<Task> dupAct = () => createHandler.Handle(new CreateUacsAccountCommand(
            Code: "4-02-01-980",
            Title: "Duplicate Code"), CancellationToken.None);
        await dupAct.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*already exists*");

        // Self-mapping must be rejected
        Func<Task> selfMapAct = () => updateHandler.Handle(new UpdateUacsAccountCommand(
            Id: accA.Id,
            Code: accA.Code,
            Title: accA.Title,
            MappedToUacsAccountId: accA.Id), CancellationToken.None);
        await selfMapAct.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*circular*");

        // Map A -> B succeeds
        var updatedA = await updateHandler.Handle(new UpdateUacsAccountCommand(
            Id: accA.Id,
            Code: accA.Code,
            Title: accA.Title,
            MappedToUacsAccountId: accB.Id), CancellationToken.None);
        updatedA!.EffectiveTargetCode.Should().Be("4-02-01-981");

        // Now mapping B -> A creates a cycle (A -> B -> A) and must be rejected
        Func<Task> cycleAct = () => updateHandler.Handle(new UpdateUacsAccountCommand(
            Id: accB.Id,
            Code: accB.Code,
            Title: accB.Title,
            MappedToUacsAccountId: accA.Id), CancellationToken.None);
        await cycleAct.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*circular*");
    }

    [Fact]
    public async Task RemapUacsAccount_ShouldLinkTarget_MigrateLinkedFees_AndDeactivateSource()
    {
        await using var context = CreateInMemoryContext();
        await UacsAccountDataSeeder.SeedAsync(context);

        var repo = new UacsAccountRepository(context);
        var uow = new UnitOfWork(context);

        var seminarAcc = await context.UacsAccounts.FirstAsync(a => a.Code == SoaUacsAccountMapper.CodeSeminar);
        var otherAcc = await context.UacsAccounts.FirstAsync(a => a.Code == SoaUacsAccountMapper.CodeOtherServiceIncome);

        var semFee = new Fee
        {
            Code = "SEM",
            Name = "Amateur Radio Seminar Fee",
            UacsAccountId = seminarAcc.Id,
            IsActive = true
        };
        context.Fees.Add(semFee);
        await context.SaveChangesAsync();

        var remapHandler = new RemapUacsAccountCommandHandler(repo, uow);
        var result = await remapHandler.Handle(new RemapUacsAccountCommand(
            SourceAccountId: seminarAcc.Id,
            TargetAccountId: otherAcc.Id,
            MigrateLinkedFees: true,
            DeactivateSource: true), CancellationToken.None);

        result.Should().NotBeNull();
        result!.MigratedFeeCount.Should().Be(1);
        result.Account.IsActive.Should().BeFalse();
        result.Account.MappedToUacsAccountId.Should().Be(otherAcc.Id);
        result.Account.EffectiveTargetCode.Should().Be(SoaUacsAccountMapper.CodeOtherServiceIncome);

        var refreshedFee = await context.Fees.FirstAsync(f => f.Id == semFee.Id);
        refreshedFee.UacsAccountId.Should().Be(otherAcc.Id);
    }

    [Fact]
    public async Task DeleteUacsAccount_ShouldBlockWhenDependentsExist_AndSucceedWhenUnreferenced()
    {
        await using var context = CreateInMemoryContext();
        var repo = new UacsAccountRepository(context);
        var uow = new UnitOfWork(context);

        var acc = new UacsAccount { Code = "4-02-01-985", Title = "Temporary Custom Account", IsActive = true };
        context.UacsAccounts.Add(acc);
        var fee = new Fee { Code = "TMP_FEE", Name = "Temporary Fee", UacsAccountId = acc.Id, IsActive = true };
        context.Fees.Add(fee);
        await context.SaveChangesAsync();

        var deleteHandler = new DeleteUacsAccountCommandHandler(repo, uow);

        // Blocked while Fee references it
        Func<Task> blockedDelete = () => deleteHandler.Handle(new DeleteUacsAccountCommand(acc.Id), CancellationToken.None);
        await blockedDelete.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*Cannot delete UACS account*");

        // Unlink Fee, then delete succeeds
        fee.UacsAccountId = null;
        await context.SaveChangesAsync();

        var deleted = await deleteHandler.Handle(new DeleteUacsAccountCommand(acc.Id), CancellationToken.None);
        deleted.Should().BeTrue();
        (await context.UacsAccounts.FindAsync(acc.Id)).Should().BeNull();
    }

    [Fact]
    public async Task DynamicUacsCatalog_CustomAndRemappedAccounts_ShouldRenderOnBtrStandardAndNtcSheetPdf_AndEnforceNgcdsBucket()
    {
        await using var context = CreateInMemoryContext();
        await UacsAccountDataSeeder.SeedAsync(context);

        // 1. Add brand-new custom UACS account (4-02-01-980) with NGCDS bucket = "Suf"
        var customAccount = new UacsAccount
        {
            Code = "4-02-01-980",
            Title = "Satellite Broadband Regulatory Fees",
            LegalBasis = "NTC MC 2026-09",
            FundClusterLabel = "BTr-NTC DICT-SAGF",
            AccountCategory = UacsAccountCategory.ServiceIncome,
            NgcdsBucket = "Suf",
            DailyReportColumn = "Suf",
            DisplayOrder = 125,
            IsTax = false,
            IsActive = true
        };
        context.UacsAccounts.Add(customAccount);

        // 2. Link a brand-new Master Fee "SAT_FEE" to the custom UACS account
        var customFee = new Fee
        {
            Code = "SAT_FEE",
            Name = "Satellite Broadband Annual Fee",
            UacsAccountId = customAccount.Id,
            IsActive = true
        };
        context.Fees.Add(customFee);

        // 3. Remap Seminar Fees (4-02-02-040) -> Other Service Income (4-02-01-990)
        var seminarAcc = await context.UacsAccounts.FirstAsync(a => a.Code == SoaUacsAccountMapper.CodeSeminar);
        var otherAcc = await context.UacsAccounts.FirstAsync(a => a.Code == SoaUacsAccountMapper.CodeOtherServiceIncome);
        seminarAcc.MappedToUacsAccountId = otherAcc.Id;
        await context.SaveChangesAsync();

        var repo = new UacsAccountRepository(context);
        var (accounts, fees) = await repo.GetCatalogDataAsync();
        var catalog = UacsCatalogSnapshot.FromEntities(accounts, fees);

        // Verify NGCDS bucket classification honors the DB-configured "Suf" bucket on SAT_FEE
        NgcdsFeeBucketClassifier.Classify("SAT_FEE", "Satellite Broadband Annual Fee", catalog)
            .Should().Be(NgcdsFeeBucket.Suf);

        // Verify remapping rolls historical Seminar Fee (SEM) into 4-02-01-990
        SoaUacsAccountMapper.ResolveUacsAccountCode("SEM", "Seminar Fee", catalog)
            .Should().Be(SoaUacsAccountMapper.CodeOtherServiceIncome);

        // Build an Official Receipt containing SAT_FEE (3,500) + historical SEM (250) + DST (30) = 3,780
        var receiptId = Guid.NewGuid();
        var receipt = new OfficialReceipt
        {
            Id = receiptId,
            OfficialReceiptNumber = "OR-2026-9950",
            Amount = 3780m,
            Status = ReceiptStatus.Deposited,
            IssuedAt = new DateTime(2026, 4, 21, 10, 0, 0, DateTimeKind.Utc),
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { FeeCode = "SAT_FEE", Description = "Satellite Broadband Annual Fee", Amount = 3500m },
                new() { FeeCode = "SEM", Description = "Seminar Fee", Amount = 250m },
                new() { FeeCode = "4-01-04-010", Description = "Documentary Stamp Tax (DST)", Amount = 30m }
            }
        };

        var tx = new TenantTransactionDto(
            Id: receiptId,
            RefNo: "OR-2026-9950",
            ApplicantName: "StarLink Regional Partner",
            ServiceType: "Satellite Broadband Permit",
            Amount: 3780m,
            PaymentStatus: "Paid",
            Date: receipt.IssuedAt);

        // Render NTC-BTR-INC-01 Standard PDF
        var standardModel = new StatutoryReportModel
        {
            Code = "NTC-BTR-INC-01",
            Format = ReportConstants.FormatStandard,
            Title = "Monthly Report of Income Collected and Deposited with the Bureau of the Treasury",
            TenantName = "NTC Region I",
            Period = "April 2026",
            StartDate = "2026-04-01",
            EndDate = "2026-04-30",
            PaidTransactions = new[] { tx },
            OfficialReceipts = new[] { receipt },
            UacsCatalog = catalog
        };

        var standardText = ExtractPdfText(new StatutoryReportDocument(standardModel).GeneratePdf());
        standardText.Should().Contain("4-02-01-980");
        standardText.Should().Contain("Satellite Broadband Regulatory Fees");
        standardText.Should().Contain("3,500.00");
        standardText.Should().Contain("250.00"); // Rolled up into 4-02-01-990
        standardText.Should().NotContain("4-02-02-040"); // Superseded row excluded from active schedule

        // Render NTC-BTR-INC-01 NTC Sheet PDF
        var sheetModel = new StatutoryReportModel
        {
            Code = "NTC-BTR-INC-01",
            Format = ReportConstants.FormatNtcSheet,
            Title = "Monthly Report of Income Collected and Deposited with the Bureau of the Treasury",
            TenantName = "NTC Region I",
            Period = "April 2026",
            StartDate = "2026-04-01",
            EndDate = "2026-04-30",
            PaidTransactions = new[] { tx },
            OfficialReceipts = new[] { receipt },
            YtdPaidTransactions = new[] { tx },
            YtdOfficialReceipts = new[] { receipt },
            UacsCatalog = catalog
        };

        var sheetText = ExtractPdfText(new StatutoryReportDocument(sheetModel).GeneratePdf());
        sheetText.Should().Contain("4-02-01-980");
        sheetText.Should().Contain("Satellite Broadband Regulatory Fees");
        sheetText.Should().Contain("3,500.00");
        sheetText.Should().Contain("3,750.00"); // Total non-DST NG income (3500 + 250)
        sheetText.Should().NotContain("4-02-02-040");
    }
}

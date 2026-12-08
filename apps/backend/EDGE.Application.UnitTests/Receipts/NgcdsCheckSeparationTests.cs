using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.SubmitPayment;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Receipts.Commands.Receipts.IssueOfficialReceipt;
using EDGE.Application.Receipts.Helpers;
using EDGE.Application.Storage.Commands.DeleteFile;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Services;

namespace EDGE.Application.UnitTests.Receipts;

public class NgcdsCheckSeparationTests
{
    [Fact]
    public void Classifier_ShouldCategorizeAllFourOfficialNgcdsBuckets_WithExactLbpClearingAccounts()
    {
        var items = new List<SoaLineItem>
        {
            new() { ItemCode = "LIC", Particular = "Radio Station License Renewal Fee", Amount = 1000m },
            new() { ItemCode = "SUF", Particular = "Spectrum Users Fee (SUF)", Amount = 500m },
            new() { ItemCode = "UPLRF", Particular = "UP Legal Research Fund", Amount = 10m },
            new() { ItemCode = "DST", Particular = "Documentary Stamp Tax", Amount = 30m }
        };

        var totals = NgcdsFeeBucketClassifier.ComputeSoaBucketTotals(items);

        totals.Should().HaveCount(4);
        totals[NgcdsFeeBucket.OtherFees].Should().Be(1000m);
        totals[NgcdsFeeBucket.Suf].Should().Be(500m);
        totals[NgcdsFeeBucket.Uplrf].Should().Be(10m);
        totals[NgcdsFeeBucket.Dst].Should().Be(30m);

        NgcdsFeeBucketClassifier.Metadata[NgcdsFeeBucket.Suf].LbpAccountNumber.Should().Be("3402-2848-45");
        NgcdsFeeBucketClassifier.Metadata[NgcdsFeeBucket.Dst].LbpAccountNumber.Should().Be("3402-2829-15");
        NgcdsFeeBucketClassifier.Metadata[NgcdsFeeBucket.Uplrf].LbpAccountNumber.Should().Be("3402-2844-46");
        NgcdsFeeBucketClassifier.Metadata[NgcdsFeeBucket.OtherFees].LbpAccountNumber.Should().Be("3402-2870-11");
    }

    [Fact]
    public async Task SubmitPayment_ShouldRejectLumpedSingleCheck_WhenSoaHasOtherFeesAndDst()
    {
        var (app, op) = BuildPendingPaymentAppWithSoa(otherFees: 1500m, dst: 30m);
        var handler = BuildSubmitPaymentHandler(app);

        var singleCheckRemarks = "Check (BDO #001234): ₱1,530.00. [PAYMENT_BREAKDOWN:{\"isCombination\":false,\"totalAmount\":1530,\"items\":[{\"id\":\"chk-1\",\"mode\":\"Check\",\"amount\":1530,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"}]}:END_PAYMENT_BREAKDOWN]";

        var result = await handler.Handle(
            new SubmitPaymentCommand(
                ApplicationId: app.Id,
                OrderOfPaymentId: op.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "001234",
                PayorName: "Acme Radio Corp",
                AmountPaid: 1530m,
                Remarks: singleCheckRemarks,
                CheckNumber: "001234",
                CheckBank: "BDO",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("007-07-2026");
    }

    [Fact]
    public async Task SubmitPayment_ShouldRejectDuplicateCheckNumber_AcrossSeparatedBuckets()
    {
        var (app, op) = BuildPendingPaymentAppWithSoa(otherFees: 1500m, dst: 30m);
        var handler = BuildSubmitPaymentHandler(app);

        var dupCheckRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":1530,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Check\",\"ngcdsBucket\":\"DST\",\"bucketLabel\":\"DST\",\"amount\":30,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"}]}:END_PAYMENT_BREAKDOWN]";

        var result = await handler.Handle(
            new SubmitPaymentCommand(
                ApplicationId: app.Id,
                OrderOfPaymentId: op.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "001234",
                PayorName: "Acme Radio Corp",
                AmountPaid: 1530m,
                Remarks: dupCheckRemarks,
                CheckNumber: "001234",
                CheckBank: "BDO",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("cannot be reused");
    }

    [Fact]
    public async Task SubmitPayment_ShouldAcceptSeparatedCheckPlusCashDst_AndCheckPlusSeparateCheckDst()
    {
        var (app1, op1) = BuildPendingPaymentAppWithSoa(otherFees: 1500m, dst: 30m);
        var handler1 = BuildSubmitPaymentHandler(app1);

        var checkPlusCashRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":1530,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Cash\",\"ngcdsBucket\":\"DST\",\"bucketLabel\":\"DST\",\"amount\":30}]}:END_PAYMENT_BREAKDOWN]";

        var res1 = await handler1.Handle(
            new SubmitPaymentCommand(
                ApplicationId: app1.Id,
                OrderOfPaymentId: op1.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "001234",
                PayorName: "Acme Radio Corp",
                AmountPaid: 1530m,
                Remarks: checkPlusCashRemarks,
                CheckNumber: "001234",
                CheckBank: "BDO",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        res1.Succeeded.Should().BeTrue();

        var (app2, op2) = BuildPendingPaymentAppWithSoa(otherFees: 1500m, dst: 30m);
        var handler2 = BuildSubmitPaymentHandler(app2);

        var twoChecksRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":1530,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Check\",\"ngcdsBucket\":\"DST\",\"bucketLabel\":\"DST\",\"amount\":30,\"checkNumber\":\"001235\",\"checkBank\":\"BPI\",\"checkDate\":\"2026-07-02\"}]}:END_PAYMENT_BREAKDOWN]";

        var res2 = await handler2.Handle(
            new SubmitPaymentCommand(
                ApplicationId: app2.Id,
                OrderOfPaymentId: op2.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "001234 (All Other Fees), 001235 (DST)",
                PayorName: "Acme Radio Corp",
                AmountPaid: 1530m,
                Remarks: twoChecksRemarks,
                CheckNumber: "001234 (All Other Fees), 001235 (DST)",
                CheckBank: "BDO / BPI",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        res2.Succeeded.Should().BeTrue();
    }

    [Fact]
    public async Task SubmitPayment_FourBuckets_ShouldAcceptFourSeparateChecks_AndTwoChecksPlusSummedCash_AndRejectLumpedCheck()
    {
        // Case 1: Pure Check mode -> 4 separate checks with exact equivalent amounts per fee category
        var (appAllChecks, opAllChecks) = BuildPendingPaymentAppWithFourBuckets(otherFees: 1500m, suf: 500m, uplrf: 10m, dst: 30m);
        var allChecksHandler = BuildSubmitPaymentHandler(appAllChecks);
        var fourChecksRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":2040,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"CHK-101\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Check\",\"ngcdsBucket\":\"SUF\",\"bucketLabel\":\"SUF\",\"amount\":500,\"checkNumber\":\"CHK-102\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-3\",\"mode\":\"Check\",\"ngcdsBucket\":\"UPLRF\",\"bucketLabel\":\"UPLRF\",\"amount\":10,\"checkNumber\":\"CHK-103\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-4\",\"mode\":\"Check\",\"ngcdsBucket\":\"DST\",\"bucketLabel\":\"DST\",\"amount\":30,\"checkNumber\":\"CHK-104\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"}]}:END_PAYMENT_BREAKDOWN]";

        var resAllChecks = await allChecksHandler.Handle(
            new SubmitPaymentCommand(
                ApplicationId: appAllChecks.Id,
                OrderOfPaymentId: opAllChecks.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "CHK-101 (All Other Fees), CHK-102 (SUF), CHK-103 (UPLRF), CHK-104 (DST)",
                PayorName: "Acme Radio Corp",
                AmountPaid: 2040m,
                Remarks: fourChecksRemarks,
                CheckNumber: "CHK-101 (All Other Fees), CHK-102 (SUF), CHK-103 (UPLRF), CHK-104 (DST)",
                CheckBank: "BDO",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        resAllChecks.Succeeded.Should().BeTrue();

        // Case 2: Combination -> 2 separate checks (All Other Fees + SUF) + 1 summed Cash (UPLRF + DST = 40)
        var (appCombo, opCombo) = BuildPendingPaymentAppWithFourBuckets(otherFees: 1500m, suf: 500m, uplrf: 10m, dst: 30m);
        var comboHandler = BuildSubmitPaymentHandler(appCombo);
        var twoChecksPlusCashRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":2040,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"CHK-201\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Check\",\"ngcdsBucket\":\"SUF\",\"bucketLabel\":\"SUF\",\"amount\":500,\"checkNumber\":\"CHK-202\",\"checkBank\":\"BPI\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-cash-sum\",\"mode\":\"Cash\",\"bucketLabel\":\"UPLRF + DST\",\"amount\":40}]}:END_PAYMENT_BREAKDOWN]";

        var resCombo = await comboHandler.Handle(
            new SubmitPaymentCommand(
                ApplicationId: appCombo.Id,
                OrderOfPaymentId: opCombo.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "CHK-201 (All Other Fees), CHK-202 (SUF)",
                PayorName: "Acme Radio Corp",
                AmountPaid: 2040m,
                Remarks: twoChecksPlusCashRemarks,
                CheckNumber: "CHK-201 (All Other Fees), CHK-202 (SUF)",
                CheckBank: "BDO / BPI",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        resCombo.Succeeded.Should().BeTrue();

        // Case 3: Invalid lumped check combining All Other Fees (1500) + SUF (500) = 2000 + Cash (40) -> Rejected
        var (appLumped, opLumped) = BuildPendingPaymentAppWithFourBuckets(otherFees: 1500m, suf: 500m, uplrf: 10m, dst: 30m);
        var lumpedHandler = BuildSubmitPaymentHandler(appLumped);
        var lumpedCheckRemarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":false,\"totalAmount\":2040,\"items\":[{\"id\":\"comb-1\",\"mode\":\"Check\",\"amount\":2000,\"checkNumber\":\"CHK-301\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"comb-2\",\"mode\":\"Cash\",\"amount\":40}]}:END_PAYMENT_BREAKDOWN]";

        var resLumped = await lumpedHandler.Handle(
            new SubmitPaymentCommand(
                ApplicationId: appLumped.Id,
                OrderOfPaymentId: opLumped.Id,
                PaymentMethod: PaymentMethod.Check,
                ReferenceNumber: "CHK-301",
                PayorName: "Acme Radio Corp",
                AmountPaid: 2040m,
                Remarks: lumpedCheckRemarks,
                CheckNumber: "CHK-301",
                CheckBank: "BDO",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        resLumped.Succeeded.Should().BeFalse();
        resLumped.Message.Should().Contain("007-07-2026");
    }

    [Fact]
    public async Task IssueOfficialReceipt_SingleOrPerOp_ShouldMarkAllNgcdsBucketsIssued_AndPrintBothChecks()
    {
        var (app, op) = BuildPendingPaymentAppWithSoa(otherFees: 1500m, dst: 30m);
        op.Remarks = "Combination Payment. [PAYMENT_BREAKDOWN:{\"isCombination\":true,\"isNgcdsSeparated\":true,\"totalAmount\":1530,\"items\":[{\"id\":\"ngcds-1\",\"mode\":\"Check\",\"ngcdsBucket\":\"OTHER_FEES\",\"bucketLabel\":\"All Other Fees\",\"amount\":1500,\"checkNumber\":\"001234\",\"checkBank\":\"BDO\",\"checkDate\":\"2026-07-02\"},{\"id\":\"ngcds-2\",\"mode\":\"Check\",\"ngcdsBucket\":\"DST\",\"bucketLabel\":\"DST\",\"amount\":30,\"checkNumber\":\"001235\",\"checkBank\":\"BPI\",\"checkDate\":\"2026-07-02\"}]}:END_PAYMENT_BREAKDOWN]";
        op.PaymentMethod = PaymentMethod.Check;
        op.CheckNumber = "001234 (All Other Fees), 001235 (DST)";
        op.CheckBank = "BDO / BPI";

        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var bookletRepo = new Mock<IOrBookletRepository>();
        var appRepo = new Mock<IApplicationFullRepository>();
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var uow = new Mock<IUnitOfWork>();

        var cashierId = Guid.NewGuid();
        currentUser.Setup(c => c.UserId).Returns(cashierId.ToString());
        userRepo
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(cashierId, "Maria Cashier", "Cashier"));
        appRepo.Setup(a => a.UserExistsAsync(cashierId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        appRepo.Setup(a => a.GetOpByIdAsync(op.Id, It.IsAny<CancellationToken>())).ReturnsAsync(op);
        appRepo.Setup(a => a.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        receiptRepo.Setup(r => r.ExistsOrNumberAsync(app.TenantId, "OR-2026-7777", null, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        receiptRepo.Setup(r => r.GetByOrderOfPaymentIdAsync(op.Id, It.IsAny<CancellationToken>())).ReturnsAsync(new List<OfficialReceipt>());

        OfficialReceipt? savedReceipt = null;
        receiptRepo
            .Setup(r => r.AddAsync(It.IsAny<OfficialReceipt>(), It.IsAny<CancellationToken>()))
            .Callback<OfficialReceipt, CancellationToken>((rec, _) => savedReceipt = rec)
            .Returns(Task.CompletedTask);

        var handler = new IssueOfficialReceiptCommandHandler(
            receiptRepo.Object,
            bookletRepo.Object,
            appRepo.Object,
            userRepo.Object,
            currentUser.Object,
            uow.Object,
            NullLogger<IssueOfficialReceiptCommandHandler>.Instance);

        var res = await handler.Handle(
            new IssueOfficialReceiptCommand(
                TenantId: app.TenantId,
                OrderOfPaymentId: op.Id,
                ManualOrNumber: "OR-2026-7777",
                PayorName: "Acme Radio Corp",
                Amount: 1530m,
                PaymentMethod: PaymentMethod.Check,
                CheckNumber: "001234 (All Other Fees), 001235 (DST)",
                CheckBank: "BDO / BPI",
                CheckDate: new DateTime(2026, 7, 2, 0, 0, 0, DateTimeKind.Utc),
                LineItems: new List<EDGE.Application.Receipts.Dtos.CreateReceiptLineItemInput>
                {
                    new("LIC", "Radio Station License Renewal Fee", 1500m),
                    new("DST", "Documentary Stamp Tax", 30m)
                },
                AllowPartialPayment: false),
            CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        op.Status.Should().Be(OpStatus.Paid);
        app.Status.Should().Be(ApplicationStatus.ForIssuance);

        // Both breakdown items should be marked issued with OR-2026-7777 under Sec. 4 (1 OR per OP)
        var updatedItems = NgcdsFeeBucketClassifier.ExtractPaymentBreakdownItems(op.Remarks);
        updatedItems.Should().NotBeNull();
        updatedItems!.Count.Should().Be(2);
        updatedItems.All(item => item?["isIssued"]?.GetValue<bool>() == true).Should().BeTrue();
        updatedItems.All(item => item?["orNumber"]?.GetValue<string>() == "OR-2026-7777").Should().BeTrue();

        // OfficialReceiptPrintMapper should format both check numbers cleanly onto AF-51
        savedReceipt.Should().NotBeNull();
        var printModel = OfficialReceiptPrintMapper.MapToPrintModel(receipt: savedReceipt, op: op, app: app);
        printModel.TreasuryWarrantCheckMoneyOrderInfo.Should().Contain("BDO #001234 (All Other Fees)");
        printModel.TreasuryWarrantCheckMoneyOrderInfo.Should().Contain("BPI #001235 (DST)");
    }

    [Fact]
    public async Task DeleteFile_RollbackOwnershipCheck_ShouldAllowOriginalUploader_AndRejectOtherUsers()
    {
        var tenantId = Guid.NewGuid();
        var fileId = Guid.NewGuid();
        var storedFile = new StoredFile
        {
            Id = fileId,
            TenantId = tenantId,
            FileName = "check_photo.jpg",
            StorageKey = $"tenants/{tenantId}/payments/{fileId}",
            UploadedByUserId = "client-user-1"
        };

        var fileRepo = new Mock<IStoredFileRepository>();
        var storageSvc = new Mock<IStorageService>();
        var tenantRepo = new Mock<ITenantRepository>();
        var uow = new Mock<IUnitOfWork>();

        tenantRepo.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Tenant { Id = tenantId, Name = "NTC Region III" });
        fileRepo.Setup(r => r.GetByIdAsync(fileId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(storedFile);

        var handler = new DeleteFileCommandHandler(
            fileRepo.Object,
            storageSvc.Object,
            tenantRepo.Object,
            uow.Object);

        // Another user attempting to delete client-user-1's uploaded check photo -> rejected
        var deniedResult = await handler.Handle(
            new DeleteFileCommand(fileId, tenantId, RequiredOwnerUserId: "other-client-2"),
            CancellationToken.None);

        deniedResult.Succeeded.Should().BeFalse();
        deniedResult.Message.Should().Contain("only delete files that you uploaded");
        storageSvc.Verify(s => s.DeleteFileAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);

        // Original uploader rolling back their own uploaded check photo after failed submit -> allowed
        var allowedResult = await handler.Handle(
            new DeleteFileCommand(fileId, tenantId, RequiredOwnerUserId: "client-user-1"),
            CancellationToken.None);

        allowedResult.Succeeded.Should().BeTrue();
        storageSvc.Verify(s => s.DeleteFileAsync(storedFile.StorageKey, It.IsAny<CancellationToken>()), Times.Once);
        fileRepo.Verify(r => r.Delete(storedFile), Times.Once);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    private static (EDGE.Domain.Entities.Application App, OrderOfPayment Op) BuildPendingPaymentAppWithSoa(
        decimal otherFees,
        decimal dst)
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var soaId = Guid.NewGuid();
        var opId = Guid.NewGuid();

        var soa = new StatementOfAccount
        {
            Id = soaId,
            ApplicationId = appId,
            SoaNumber = "SOA-2026-0001",
            TotalAmount = otherFees + dst,
            CreatedAt = DateTime.UtcNow,
            LineItems = new List<SoaLineItem>
            {
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "LIC", Particular = "Radio Station License Fee", Amount = otherFees },
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "DST", Particular = "Documentary Stamp Tax", Amount = dst }
            }
        };

        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            StatementOfAccountId = soaId,
            OpNumber = "OP-2026-0001",
            AmountDue = otherFees + dst,
            AmountReceived = 0m,
            Status = OpStatus.Billed,
            CreatedAt = DateTime.UtcNow
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationNumber = "APP-2026-0001",
            Status = ApplicationStatus.PendingPayment,
            StatementsOfAccount = new List<StatementOfAccount> { soa },
            OrdersOfPayment = new List<OrderOfPayment> { op }
        };

        return (app, op);
    }

    private static (EDGE.Domain.Entities.Application App, OrderOfPayment Op) BuildPendingPaymentAppWithFourBuckets(
        decimal otherFees,
        decimal suf,
        decimal uplrf,
        decimal dst)
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var soaId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var total = otherFees + suf + uplrf + dst;

        var soa = new StatementOfAccount
        {
            Id = soaId,
            ApplicationId = appId,
            SoaNumber = "SOA-2026-0004",
            TotalAmount = total,
            CreatedAt = DateTime.UtcNow,
            LineItems = new List<SoaLineItem>
            {
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "LIC", Particular = "Radio Station License Fee", Amount = otherFees },
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "SUF", Particular = "Spectrum Users Fee (SUF)", Amount = suf },
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "UPLRF", Particular = "UP Legal Research Fund", Amount = uplrf },
                new() { Id = Guid.NewGuid(), StatementOfAccountId = soaId, ItemCode = "DST", Particular = "Documentary Stamp Tax", Amount = dst }
            }
        };

        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            StatementOfAccountId = soaId,
            OpNumber = "OP-2026-0004",
            AmountDue = total,
            AmountReceived = 0m,
            Status = OpStatus.Billed,
            CreatedAt = DateTime.UtcNow
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationNumber = "APP-2026-0004",
            Status = ApplicationStatus.PendingPayment,
            StatementsOfAccount = new List<StatementOfAccount> { soa },
            OrdersOfPayment = new List<OrderOfPayment> { op }
        };

        return (app, op);
    }

    private static SubmitPaymentCommandHandler BuildSubmitPaymentHandler(EDGE.Domain.Entities.Application app)
    {
        var repo = new Mock<IApplicationFullRepository>();
        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();

        currentUser.Setup(u => u.UserId).Returns(Guid.NewGuid().ToString());
        repo.Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);

        return new SubmitPaymentCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            NullLogger<SubmitPaymentCommandHandler>.Instance);
    }
}

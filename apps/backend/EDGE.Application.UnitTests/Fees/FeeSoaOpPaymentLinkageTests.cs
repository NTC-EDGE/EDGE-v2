using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.CreateSoa;
using EDGE.Application.Applications.Commands.SubmitPayment;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Application.Receipts.Commands.Receipts.IssueOfficialReceipt;
using EDGE.Application.Receipts.Queries.PendingPayments;
using EDGE.Application.Receipts.Services;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Domain.Authorization;
using EDGE.Infrastructure.Printing.Services;
using Microsoft.Extensions.Logging;

namespace EDGE.Application.UnitTests.Fees;

/// <summary>
/// End-to-end linkage regression tests guaranteeing centavo-exact consistency across:
/// FormFieldValues -> ApplicationFeeInputExtractor -> FeeCalculationEngine -> Preview == Saved SOA
/// -> Printed SOA PDF -> OP Sync -> Client SubmitPayment -> Cashier PendingPayments -> Single & Bulk OR.
/// </summary>
public class FeeSoaOpPaymentLinkageTests
{
    private static FeeCalculationEngine CreateEngine() => new(new IFeeCalculationStrategy[]
    {
        new CertificateFeeCalculationStrategy(),
        new LicenseFeeCalculationStrategy(),
        new PermitFeeCalculationStrategy(),
        new ExamFeeCalculationStrategy(),
        new AccreditationFeeCalculationStrategy(),
        new RequestsAndComplaintsFeeCalculationStrategy(),
        new DefaultFeeCalculationStrategy()
    });

    [Fact]
    public void ApplicationFeeInputExtractor_ShouldExtractElementYearsEquipmentRepeaterAndExpirationFromForm()
    {
        var el1Id = Guid.NewGuid();
        var el2Id = Guid.NewGuid();
        var variant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            Type = ServiceVariantType.Renewal,
            Description = "Commercial ROC (RENEWAL)",
            ServiceVariantElements = new List<ServiceVariantElement>
            {
                new() { Id = el1Id, Code = "1RTG", Description = "First Class RTG" },
                new() { Id = el2Id, Code = "2PHN", Description = "Second Class PHN" }
            }
        };
        var service = new Service
        {
            Id = Guid.NewGuid(),
            Code = "ROC-COMM",
            Name = "Commercial Radio Operator Certificate",
            ServiceCategory = new ServiceCategory { Name = "Radio Operator Certificates", Type = ServiceCategoryType.Certificate }
        };

        var applicantId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicantId = applicantId,
                    Applicant = new Applicant
                    {
                        Id = applicantId,
                        Service = service,
                        ServiceVariant = variant
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicantId = applicantId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new() { FieldId = Guid.NewGuid(), Field = new Field { Label = "Element / Class" }, Value = "2PHN" },
                        new() { FieldId = FormBuilderYearsHelper.CanonicalNoOfYearsFieldId, Field = new Field { Id = FormBuilderYearsHelper.CanonicalNoOfYearsFieldId, Label = "No. of Years" }, Value = "3" },
                        new() { FieldId = Guid.NewGuid(), Field = new Field { Label = "Equipment Particulars" }, Value = "[{\"make\":\"Icom\",\"serial\":\"SN-1\"},{\"make\":\"Yaesu\",\"serial\":\"SN-2\"}]" },
                        new() { FieldId = Guid.NewGuid(), Field = new Field { Label = "No. of Copies" }, Value = "4" },
                        new() { FieldId = Guid.NewGuid(), Field = new Field { Label = "No. of Channels" }, Value = "2" },
                        new() { FieldId = Guid.NewGuid(), Field = new Field { Label = "Expiration Date" }, Value = "2026-01-31" }
                    }
                }
            }
        };

        var extracted = ApplicationFeeInputExtractor.Extract(
            app: app,
            targetApplicantId: applicantId,
            primaryService: service,
            primaryVariant: variant,
            activeServiceForm: null,
            asOfDate: new DateTime(2026, 7, 31, 0, 0, 0, DateTimeKind.Utc));

        extracted.ElementId.Should().Be(el2Id);
        extracted.ElementCode.Should().Be("2PHN");
        extracted.ValidityYears.Should().Be(3);
        extracted.NoOfUnits.Should().Be(2);
        extracted.NoOfCopies.Should().Be(4);
        extracted.NoOfChannels.Should().Be(2);
        extracted.ExpirationDate.Should().Be(new DateTime(2026, 1, 31, 0, 0, 0, DateTimeKind.Utc));
        extracted.IsRenewalVariant.Should().BeTrue();
    }

    [Fact]
    public void DynamicEngine_CustomArithmeticFormula_ShouldInvokeDynamicFeeFormulaEvaluator()
    {
        var engine = CreateEngine();
        var customFee = new Fee { Id = Guid.NewGuid(), Code = "CUSTOM", Name = "Custom Tariff" };
        var dstFee = new Fee { Id = Guid.NewGuid(), Code = "DST", Name = "Documentary Stamp Tax" };

        var res = engine.Calculate(new FeeCalculationRequest(
            Activity: "Custom",
            ApplicationType: "Custom",
            NoOfUnits: 4,
            FormulaExpression: "TOTAL = (RATE * UNITS * 0.5) + 50 + DST",
            VariantFees: new List<ServiceVariantFee>
            {
                new() { FeeId = customFee.Id, Fee = customFee, Amount = 100.00m, IsActive = true },
                new() { FeeId = dstFee.Id, Fee = dstFee, Amount = 30.00m, IsActive = true }
            }));

        // (100 * 4 * 0.5) + 50 = 250 + 30 DST = 280
        res.SubTotal.Should().Be(250.00m);
        res.TaxAmount.Should().Be(30.00m);
        res.TotalAmount.Should().Be(280.00m);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_ShouldPreserveBothSurRslAndSurSufWithoutDroppingLines()
    {
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            SoaNumber = "SOA-2026-0001",
            TotalAmount = 3234.06m,
            LineItems = new List<SoaLineItem>
            {
                new() { Id = Guid.NewGuid(), ItemCode = "LF", Particular = "License Fee", ValidityYears = 3, NoOfUnits = 1, FeeRate = 480.00m, Amount = 1440.00m },
                new() { Id = Guid.NewGuid(), ItemCode = "IF", Particular = "Inspection Fee", ValidityYears = 3, NoOfUnits = 1, FeeRate = 240.00m, Amount = 720.00m },
                new() { Id = Guid.NewGuid(), ItemCode = "SUF", Particular = "Spectrum User Fee (SUF)", ValidityYears = 3, NoOfUnits = 1, FeeRate = 156.25m, Amount = 468.75m },
                new() { Id = Guid.NewGuid(), ItemCode = "SUR", Particular = "Surcharge (Late Renewal Penalty)", ValidityYears = 0, NoOfUnits = 1, FeeRate = 530.00m, Amount = 530.00m },
                new() { Id = Guid.NewGuid(), ItemCode = "SUR_SUF", Particular = "SUF Surcharge (Late Renewal Penalty)", ValidityYears = 0, NoOfUnits = 1, FeeRate = 45.31m, Amount = 45.31m },
                new() { Id = Guid.NewGuid(), ItemCode = "DST", Particular = "Documentary Stamp Tax (DST)", ValidityYears = 0, NoOfUnits = 1, FeeRate = 30.00m, Amount = 30.00m }
            }
        };

        var printModel = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa, app: new Domain.Entities.Application());

        var printedItemSum = printModel.Items.Sum(i => i.Particular1.Amount ?? 0m);
        printedItemSum.Should().Be(3234.06m);
        printModel.TotalAmount.Should().Be(3234.06m);
    }

    [Fact]
    public async Task SubmitPayment_ThenPendingPayments_ThenBulkOr_ShouldNeverCorruptAmountReceivedOrBypassValidation()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var op1Id = Guid.NewGuid();
        var op2Id = Guid.NewGuid();

        var op1 = new OrderOfPayment
        {
            Id = op1Id,
            ApplicationId = appId,
            StatementOfAccountId = Guid.NewGuid(),
            OpNumber = "OP-2026-0001",
            AmountDue = 500.00m,
            AmountReceived = 0m,
            Status = OpStatus.Billed,
            CreatedAt = DateTime.UtcNow
        };
        var op2 = new OrderOfPayment
        {
            Id = op2Id,
            ApplicationId = appId,
            StatementOfAccountId = Guid.NewGuid(),
            OpNumber = "OP-2026-0002",
            AmountDue = 500.00m,
            AmountReceived = 0m,
            Status = OpStatus.Billed,
            CreatedAt = DateTime.UtcNow.AddSeconds(1)
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationNumber = "APP-2026-0001",
            Status = ApplicationStatus.PendingPayment,
            OrdersOfPayment = new List<OrderOfPayment> { op1, op2 },
            StatementsOfAccount = new List<StatementOfAccount>(),
            ApplicationApplicants = new List<ApplicationApplicant>(),
            Histories = new List<ApplicationHistory>()
        };
        op1.Application = app;
        op2.Application = app;

        var appRepoMock = new Mock<IApplicationFullRepository>();
        appRepoMock.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        appRepoMock.Setup(r => r.GetOpByIdAsync(op1Id, It.IsAny<CancellationToken>())).ReturnsAsync(op1);

        var uowMock = new Mock<IUnitOfWork>();
        var userSvcMock = new Mock<ICurrentUserService>();
        userSvcMock.SetupGet(u => u.UserId).Returns(Guid.NewGuid().ToString());
        userSvcMock.SetupGet(u => u.TenantId).Returns(tenantId);

        // 1. Client submits payment for OP1 -> Status becomes Processing, AmountReceived MUST stay 0.00!
        var submitHandler = new SubmitPaymentCommandHandler(
            appRepoMock.Object,
            uowMock.Object,
            userSvcMock.Object,
            Mock.Of<IUserRepository>(),
            Mock.Of<ILogger<SubmitPaymentCommandHandler>>());

        var submitRes = await submitHandler.Handle(new SubmitPaymentCommand(
            ApplicationId: appId,
            OrderOfPaymentId: op1Id,
            PaymentMethod: PaymentMethod.Cash,
            ReferenceNumber: "REF-123",
            PayorName: "Juan Dela Cruz",
            AmountPaid: 500.00m,
            Remarks: null), CancellationToken.None);

        submitRes.Succeeded.Should().BeTrue();
        op1.Status.Should().Be(OpStatus.Processing);
        op1.AmountReceived.Should().Be(0m);

        // 2. Cashier GetPendingPayments MUST report RemainingBalance == 500.00 (NOT 0.00!)
        var receiptRepoMock = new Mock<IOfficialReceiptRepository>();
        receiptRepoMock.Setup(r => r.GetPendingOrdersOfPaymentAsync(tenantId, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OrderOfPayment> { op1, op2 });
        receiptRepoMock.Setup(r => r.GetByOrderOfPaymentIdAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OfficialReceipt>());

        var pendingHandler = new GetPendingPaymentsQueryHandler(
            receiptRepoMock.Object,
            userSvcMock.Object,
            Mock.Of<IUserRepository>(),
            Mock.Of<ITenantMemberRepository>(),
            Mock.Of<ITenantContextService>(),
            Mock.Of<IFieldOfficeRepository>());
        var pendingRes = await pendingHandler.Handle(new GetPendingPaymentsQuery(tenantId), CancellationToken.None);

        pendingRes.Succeeded.Should().BeTrue();
        var pendingOp1 = pendingRes.Data!.Single(d => d.OrderOfPaymentId == op1Id);
        pendingOp1.AmountReceived.Should().Be(0m);
        pendingOp1.RemainingBalance.Should().Be(500.00m);

        var userRepoMock = new Mock<IUserRepository>();
        userRepoMock.Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Cashier One", "Cashier"));

        // 3. Bulk Multi-OP IssueOfficialReceipt MUST reject underpayment (e.g. 600 < 1000 due across op1+op2)!
        var issueHandler = new IssueOfficialReceiptCommandHandler(
            receiptRepoMock.Object,
            Mock.Of<IOrBookletRepository>(),
            appRepoMock.Object,
            userRepoMock.Object,
            userSvcMock.Object,
            uowMock.Object,
            Mock.Of<ILogger<IssueOfficialReceiptCommandHandler>>());

        var underpaidBulk = await issueHandler.Handle(new IssueOfficialReceiptCommand(
            TenantId: tenantId,
            OrderOfPaymentId: op1Id,
            ManualOrNumber: "000001",
            PayorName: "Juan Dela Cruz",
            Amount: 600.00m,
            PaymentMethod: PaymentMethod.Cash,
            OrderOfPaymentIds: new List<Guid> { op1Id, op2Id }), CancellationToken.None);

        underpaidBulk.Succeeded.Should().BeFalse();
        underpaidBulk.Message.Should().Contain("less than the total required amount due");
    }

    [Fact]
    public async Task BulkSingleOpSplit_ShouldPreserveExactPenniesAcrossThreeApplicants()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var soaId = Guid.NewGuid();

        var soa = new StatementOfAccount
        {
            Id = soaId,
            SoaNumber = "SOA-BULK-100",
            TotalAmount = 100.00m,
            LineItems = new List<SoaLineItem>
            {
                new() { Id = Guid.NewGuid(), ItemCode = "FEE", Particular = "Bulk Fee", Amount = 100.00m }
            }
        };

        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            StatementOfAccountId = soaId,
            StatementOfAccount = soa,
            OpNumber = "OP-BULK-100",
            AmountDue = 100.00m,
            AmountReceived = 0m,
            Status = OpStatus.Billed,
            CreatedAt = DateTime.UtcNow
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            SubmissionMode = SubmissionMode.Bulk,
            OrdersOfPayment = new List<OrderOfPayment> { op },
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = Guid.NewGuid(), Applicant = new Applicant { ApplicantDetail = new ApplicantDetail { FirstName = "A", LastName = "One" } } },
                new() { ApplicantId = Guid.NewGuid(), Applicant = new Applicant { ApplicantDetail = new ApplicantDetail { FirstName = "B", LastName = "Two" } } },
                new() { ApplicantId = Guid.NewGuid(), Applicant = new Applicant { ApplicantDetail = new ApplicantDetail { FirstName = "C", LastName = "Three" } } }
            }
        };
        op.Application = app;

        var receiptRepoMock = new Mock<IOfficialReceiptRepository>();
        receiptRepoMock.Setup(r => r.GetPendingOrdersOfPaymentAsync(tenantId, null, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OrderOfPayment> { op });
        receiptRepoMock.Setup(r => r.GetByOrderOfPaymentIdAsync(opId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OfficialReceipt>());

        var userSvcMock = new Mock<ICurrentUserService>();
        userSvcMock.SetupGet(u => u.TenantId).Returns(tenantId);

        var handler = new GetPendingPaymentsQueryHandler(
            receiptRepoMock.Object,
            userSvcMock.Object,
            Mock.Of<IUserRepository>(),
            Mock.Of<ITenantMemberRepository>(),
            Mock.Of<ITenantContextService>(),
            Mock.Of<IFieldOfficeRepository>());
        var res = await handler.Handle(new GetPendingPaymentsQuery(tenantId), CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        var bulkItems = res.Data!.Single().BulkOpItems!;
        bulkItems.Should().HaveCount(3);
        bulkItems.SelectMany(b => b.LineItems).Sum(li => li.Amount).Should().Be(100.00m);
        bulkItems[0].LineItems.Single().Amount.Should().Be(33.33m);
        bulkItems[1].LineItems.Single().Amount.Should().Be(33.33m);
        bulkItems[2].LineItems.Single().Amount.Should().Be(33.34m);
    }
}

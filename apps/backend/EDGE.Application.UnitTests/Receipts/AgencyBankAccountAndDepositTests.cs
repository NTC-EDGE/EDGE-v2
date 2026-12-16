using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Receipts.Commands.BankAccounts.CreateAgencyBankAccount;
using EDGE.Application.Receipts.Commands.BankAccounts.DeleteAgencyBankAccount;
using EDGE.Application.Receipts.Commands.BankAccounts.SetAgencyBankAccountStatus;
using EDGE.Application.Receipts.Commands.Deposits.CreateBankDeposit;
using EDGE.Application.Receipts.Commands.Deposits.CreateSeparatedBankDeposit;
using EDGE.Application.Receipts.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Receipts;

public class AgencyBankAccountAndDepositTests
{
    private readonly Guid _tenantId = Guid.NewGuid();

    [Fact]
    public async Task DeleteAgencyBankAccount_WithRecordedDeposits_ShouldReturnConflict()
    {
        var accountId = Guid.NewGuid();
        var account = new AgencyBankAccount
        {
            Id = accountId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "NTC Collections",
            AccountNumber = "3402-2870-11",
            FundCluster = "01 - Regular Agency Fund",
            IsActive = true
        };

        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var uow = new Mock<IUnitOfWork>();

        bankRepo.Setup(r => r.GetByIdAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(account);
        bankRepo.Setup(r => r.HasDepositsAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var handler = new DeleteAgencyBankAccountCommandHandler(bankRepo.Object, uow.Object);
        var result = await handler.Handle(new DeleteAgencyBankAccountCommand(accountId, _tenantId), CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.ErrorCode.Should().Be(ApiErrorCode.Conflict);
        bankRepo.Verify(r => r.DeleteAsync(It.IsAny<AgencyBankAccount>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task DeleteAgencyBankAccount_WithoutDeposits_ShouldDeleteSuccessfully()
    {
        var accountId = Guid.NewGuid();
        var account = new AgencyBankAccount
        {
            Id = accountId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "Unused Account",
            AccountNumber = "0001-2222-33",
            IsActive = true
        };

        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var uow = new Mock<IUnitOfWork>();

        bankRepo.Setup(r => r.GetByIdAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(account);
        bankRepo.Setup(r => r.HasDepositsAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        var handler = new DeleteAgencyBankAccountCommandHandler(bankRepo.Object, uow.Object);
        var result = await handler.Handle(new DeleteAgencyBankAccountCommand(accountId, _tenantId), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        bankRepo.Verify(r => r.DeleteAsync(account, It.IsAny<CancellationToken>()), Times.Once);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task SetAgencyBankAccountStatus_ShouldToggleIsActiveEvenWhenHasDeposits()
    {
        var accountId = Guid.NewGuid();
        var account = new AgencyBankAccount
        {
            Id = accountId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "NTC Collections",
            AccountNumber = "3402-2870-11",
            IsActive = true
        };

        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var uow = new Mock<IUnitOfWork>();

        bankRepo.Setup(r => r.GetByIdAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(account);
        bankRepo.Setup(r => r.HasDepositsAsync(accountId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        bankRepo.Setup(r => r.GetDepositCountsByTenantAsync(_tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, int> { [accountId] = 4 });

        var handler = new SetAgencyBankAccountStatusCommandHandler(bankRepo.Object, uow.Object);
        var result = await handler.Handle(new SetAgencyBankAccountStatusCommand(accountId, _tenantId, false), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.IsActive.Should().BeFalse();
        result.Data.HasTransactions.Should().BeTrue();
        result.Data.DepositsCount.Should().Be(4);
    }

    [Fact]
    public async Task CreateAgencyBankAccount_DefaultFundCluster_ShouldUseRegularAgencyFund()
    {
        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var tenantRepo = new Mock<ITenantRepository>();
        var uow = new Mock<IUnitOfWork>();

        tenantRepo.Setup(r => r.GetByIdAsync(_tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Tenant { Id = _tenantId, Name = "Region III" });
        bankRepo.Setup(r => r.ExistsAccountNumberAsync(_tenantId, "3402-2870-11", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var handler = new CreateAgencyBankAccountCommandHandler(bankRepo.Object, tenantRepo.Object, uow.Object);
        var result = await handler.Handle(
            new CreateAgencyBankAccountCommand(_tenantId, "Land Bank of the Philippines", "NTC Regular", "3402-2870-11"),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data!.FundCluster.Should().Be("01 - Regular Agency Fund");
    }

    [Fact]
    public async Task CreateBankDeposit_MixedDstAndOtherCollections_ShouldRejectPerNtcMo007()
    {
        var bankId = Guid.NewGuid();
        var receiptId = Guid.NewGuid();

        var otherAccount = new AgencyBankAccount
        {
            Id = bankId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "BTr-NGAs Fees and Charges",
            AccountNumber = "3402-2870-11",
            FundCluster = "01 - Regular Agency Fund",
            IsActive = true
        };

        var mixedReceipt = new OfficialReceipt
        {
            Id = receiptId,
            TenantId = _tenantId,
            OfficialReceiptNumber = "OR-000101",
            Amount = 1530m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Issued,
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { Id = Guid.NewGuid(), FeeCode = "LF", Description = "License Fee", Amount = 1500m },
                new() { Id = Guid.NewGuid(), FeeCode = "DST", Description = "Documentary Stamp Tax", Amount = 30m }
            }
        };

        var depositRepo = new Mock<IBankDepositRepository>();
        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var uow = new Mock<IUnitOfWork>();

        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Cashier One", "Cashier"));
        bankRepo.Setup(r => r.GetByIdAsync(bankId, It.IsAny<CancellationToken>())).ReturnsAsync(otherAccount);
        depositRepo.Setup(r => r.ExistsDepositSlipNumberAsync(_tenantId, "SLIP-001", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        receiptRepo.Setup(r => r.GetByIdWithDetailsAsync(receiptId, It.IsAny<CancellationToken>())).ReturnsAsync(mixedReceipt);

        var handler = new CreateBankDepositCommandHandler(
            depositRepo.Object, bankRepo.Object, receiptRepo.Object, userRepo.Object, currentUser.Object, uow.Object);

        var result = await handler.Handle(
            new CreateBankDepositCommand(_tenantId, "SLIP-001", bankId, DateTime.UtcNow, 1530m, 0m, new List<Guid> { receiptId }),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("007-07-2026");
        depositRepo.Verify(r => r.AddAsync(It.IsAny<BankDeposit>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateBankDeposit_InactiveAccount_ShouldReject()
    {
        var bankId = Guid.NewGuid();
        var inactiveAccount = new AgencyBankAccount
        {
            Id = bankId,
            TenantId = _tenantId,
            BankName = "Land Bank",
            AccountName = "Old Account",
            AccountNumber = "0000-1111-22",
            IsActive = false
        };

        var depositRepo = new Mock<IBankDepositRepository>();
        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var uow = new Mock<IUnitOfWork>();

        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Cashier One", "Cashier"));
        bankRepo.Setup(r => r.GetByIdAsync(bankId, It.IsAny<CancellationToken>())).ReturnsAsync(inactiveAccount);

        var handler = new CreateBankDepositCommandHandler(
            depositRepo.Object, bankRepo.Object, receiptRepo.Object, userRepo.Object, currentUser.Object, uow.Object);

        var result = await handler.Handle(
            new CreateBankDepositCommand(_tenantId, "SLIP-002", bankId, DateTime.UtcNow, 500m, 0m, new List<Guid>()),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("inactive");
    }

    [Fact]
    public async Task CreateSeparatedBankDeposit_MixedReceipt_ShouldCreateTwoAtomicDeposits()
    {
        var otherBankId = Guid.NewGuid();
        var dstBankId = Guid.NewGuid();
        var receiptId = Guid.NewGuid();

        var otherAccount = new AgencyBankAccount
        {
            Id = otherBankId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "BTr-NGAs Fees and Charges",
            AccountNumber = "3402-2870-11",
            FundCluster = "01 - Regular Agency Fund",
            IsActive = true
        };

        var dstAccount = new AgencyBankAccount
        {
            Id = dstBankId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "BTr-BIR-Doc Stamp",
            AccountNumber = "3402-2829-15",
            FundCluster = "DST - Documentary Stamp Tax",
            IsActive = true
        };

        var mixedReceipt = new OfficialReceipt
        {
            Id = receiptId,
            TenantId = _tenantId,
            OfficialReceiptNumber = "OR-000201",
            Amount = 1530m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Issued,
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { Id = Guid.NewGuid(), FeeCode = "LF", Description = "Radio Station License Fee", Amount = 1500m },
                new() { Id = Guid.NewGuid(), FeeCode = "DST", Description = "Documentary Stamp Tax", Amount = 30m }
            }
        };

        var addedDeposits = new List<BankDeposit>();
        var depositRepo = new Mock<IBankDepositRepository>();
        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var uow = new Mock<IUnitOfWork>();

        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Cashier One", "Cashier"));
        bankRepo.Setup(r => r.GetByIdAsync(otherBankId, It.IsAny<CancellationToken>())).ReturnsAsync(otherAccount);
        bankRepo.Setup(r => r.GetByIdAsync(dstBankId, It.IsAny<CancellationToken>())).ReturnsAsync(dstAccount);
        depositRepo.Setup(r => r.ExistsDepositSlipNumberAsync(_tenantId, It.IsAny<string>(), null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        depositRepo.Setup(r => r.AddAsync(It.IsAny<BankDeposit>(), It.IsAny<CancellationToken>()))
            .Callback<BankDeposit, CancellationToken>((d, _) => addedDeposits.Add(d))
            .Returns(Task.CompletedTask);
        receiptRepo.Setup(r => r.GetByIdWithDetailsAsync(receiptId, It.IsAny<CancellationToken>())).ReturnsAsync(mixedReceipt);

        var handler = new CreateSeparatedBankDepositCommandHandler(
            depositRepo.Object, bankRepo.Object, receiptRepo.Object, userRepo.Object, currentUser.Object, uow.Object);

        var result = await handler.Handle(
            new CreateSeparatedBankDepositCommand(
                _tenantId,
                DateTime.UtcNow,
                new List<Guid> { receiptId },
                "LBP-OTHER-001",
                otherBankId,
                "LBP-DST-001",
                dstBankId),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().HaveCount(2);
        addedDeposits.Should().HaveCount(2);

        var otherDep = addedDeposits.Single(d => d.DepositCategory == NgcdsFeeBucketClassifier.DepositCategoryOtherCollections);
        var dstDep = addedDeposits.Single(d => d.DepositCategory == NgcdsFeeBucketClassifier.DepositCategoryDst);

        otherDep.TotalAmount.Should().Be(1500m);
        otherDep.CashAmount.Should().Be(1500m);
        dstDep.TotalAmount.Should().Be(30m);
        dstDep.CashAmount.Should().Be(30m);

        mixedReceipt.Status.Should().Be(ReceiptStatus.Deposited);
        mixedReceipt.DepositId.Should().Be(otherDep.Id);
        mixedReceipt.DstDepositId.Should().Be(dstDep.Id);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateBankDeposit_IndependentOtherThenDst_ShouldAllowPartialThenCompleteReceipt()
    {
        var otherBankId = Guid.NewGuid();
        var dstBankId = Guid.NewGuid();
        var receiptId = Guid.NewGuid();

        var otherAccount = new AgencyBankAccount
        {
            Id = otherBankId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "BTr-NGAs Fees and Charges",
            AccountNumber = "3402-2870-11",
            FundCluster = "01 - Regular Agency Fund",
            IsActive = true
        };

        var dstAccount = new AgencyBankAccount
        {
            Id = dstBankId,
            TenantId = _tenantId,
            BankName = "Land Bank of the Philippines",
            AccountName = "BTr-BIR-Doc Stamp",
            AccountNumber = "3402-2829-15",
            FundCluster = "DST - Documentary Stamp Tax",
            IsActive = true
        };

        var mixedReceipt = new OfficialReceipt
        {
            Id = receiptId,
            TenantId = _tenantId,
            OfficialReceiptNumber = "OR-000301",
            Amount = 1530m,
            PaymentMethod = PaymentMethod.Cash,
            Status = ReceiptStatus.Issued,
            LineItems = new List<OfficialReceiptLineItem>
            {
                new() { Id = Guid.NewGuid(), FeeCode = "LF", Description = "License Fee", Amount = 1500m },
                new() { Id = Guid.NewGuid(), FeeCode = "DST", Description = "Documentary Stamp Tax", Amount = 30m }
            }
        };

        var depositRepo = new Mock<IBankDepositRepository>();
        var bankRepo = new Mock<IAgencyBankAccountRepository>();
        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        var uow = new Mock<IUnitOfWork>();

        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Cashier One", "Cashier"));
        bankRepo.Setup(r => r.GetByIdAsync(otherBankId, It.IsAny<CancellationToken>())).ReturnsAsync(otherAccount);
        bankRepo.Setup(r => r.GetByIdAsync(dstBankId, It.IsAny<CancellationToken>())).ReturnsAsync(dstAccount);
        depositRepo.Setup(r => r.ExistsDepositSlipNumberAsync(_tenantId, It.IsAny<string>(), null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        receiptRepo.Setup(r => r.GetByIdWithDetailsAsync(receiptId, It.IsAny<CancellationToken>())).ReturnsAsync(mixedReceipt);

        var handler = new CreateBankDepositCommandHandler(
            depositRepo.Object, bankRepo.Object, receiptRepo.Object, userRepo.Object, currentUser.Object, uow.Object);

        // Step 1: Deposit ONLY Other Collections today
        var resOther = await handler.Handle(
            new CreateBankDepositCommand(
                _tenantId,
                "SLIP-OTHER-ONLY",
                otherBankId,
                DateTime.UtcNow,
                1500m,
                0m,
                new List<Guid> { receiptId },
                DepositCategory: NgcdsFeeBucketClassifier.DepositCategoryOtherCollections),
            CancellationToken.None);

        resOther.Succeeded.Should().BeTrue();
        resOther.Data!.TotalAmount.Should().Be(1500m);
        resOther.Data.DepositCategory.Should().Be(NgcdsFeeBucketClassifier.DepositCategoryOtherCollections);
        mixedReceipt.DepositId.Should().NotBeNull();
        mixedReceipt.DstDepositId.Should().BeNull();
        mixedReceipt.Status.Should().Be(ReceiptStatus.Issued);

        // Step 2: Deposit remaining DST on another slip
        var resDst = await handler.Handle(
            new CreateBankDepositCommand(
                _tenantId,
                "SLIP-DST-ONLY",
                dstBankId,
                DateTime.UtcNow,
                30m,
                0m,
                new List<Guid> { receiptId },
                DepositCategory: NgcdsFeeBucketClassifier.DepositCategoryDst),
            CancellationToken.None);

        resDst.Succeeded.Should().BeTrue();
        resDst.Data!.TotalAmount.Should().Be(30m);
        resDst.Data.DepositCategory.Should().Be(NgcdsFeeBucketClassifier.DepositCategoryDst);
        mixedReceipt.DstDepositId.Should().NotBeNull();
        mixedReceipt.Status.Should().Be(ReceiptStatus.Deposited);
    }
}

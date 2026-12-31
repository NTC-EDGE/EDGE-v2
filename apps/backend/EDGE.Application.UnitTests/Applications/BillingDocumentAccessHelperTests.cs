using System;
using FluentAssertions;
using Xunit;
using EDGE.Application.Applications.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class BillingDocumentAccessHelperTests
{
    [Theory]
    [InlineData(ApplicationStatus.Draft)]
    [InlineData(ApplicationStatus.Submitted)]
    [InlineData(ApplicationStatus.Evaluating)]
    [InlineData(ApplicationStatus.Returned)]
    [InlineData(ApplicationStatus.ReturnedForEvaluation)]
    [InlineData(ApplicationStatus.ReturnedForOp)]
    [InlineData(ApplicationStatus.ForAccountant)]
    public void CanClientAccessBillingDocument_ShouldDenyRegularApplication_BeforeAccountantApproval_EvenWithDraftSoaAndOp(
        ApplicationStatus status)
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Intent = ApplicationIntent.Regular,
            Status = status
        };
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Status = SoaStatus.ForOrderOfPayment,
            TotalAmount = 500m
        };
        var draftOp = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            StatementOfAccountId = soa.Id,
            OpNumber = "61-2026-12-0001",
            Status = OpStatus.Billed,
            AmountDue = 500m
        };

        BillingDocumentAccessHelper.CanClientAccessBillingDocument(app, soa, draftOp, isOrderOfPayment: false)
            .Should().BeFalse();
        BillingDocumentAccessHelper.CanClientAccessBillingDocument(app, soa, draftOp, isOrderOfPayment: true)
            .Should().BeFalse();
    }

    [Theory]
    [InlineData(ApplicationStatus.PendingPayment)]
    [InlineData(ApplicationStatus.ForIssuance)]
    [InlineData(ApplicationStatus.Approved)]
    [InlineData(ApplicationStatus.Completed)]
    public void CanClientAccessBillingDocument_ShouldAllowRegularApplication_AfterAccountantApproval(
        ApplicationStatus status)
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Intent = ApplicationIntent.Regular,
            Status = status
        };
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Status = SoaStatus.Approved,
            TotalAmount = 500m
        };
        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            StatementOfAccountId = soa.Id,
            OpNumber = "61-2026-12-0001",
            Status = OpStatus.Billed,
            AmountDue = 500m
        };

        BillingDocumentAccessHelper.CanClientAccessBillingDocument(app, soa, op, isOrderOfPayment: false)
            .Should().BeTrue();
        BillingDocumentAccessHelper.CanClientAccessBillingDocument(app, soa, op, isOrderOfPayment: true)
            .Should().BeTrue();
    }

    [Fact]
    public void CanClientAccessBillingDocument_ShouldHandleAssessmentOnlySoaAndDenyOp()
    {
        var evaluatingApp = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Intent = ApplicationIntent.AssessmentOnly,
            Status = ApplicationStatus.Evaluating
        };

        BillingDocumentAccessHelper.CanClientAccessBillingDocument(evaluatingApp, null, null, isOrderOfPayment: false)
            .Should().BeFalse();

        var completedApp = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            Intent = ApplicationIntent.AssessmentOnly,
            Status = ApplicationStatus.Completed,
            AssessedAt = DateTime.UtcNow
        };

        BillingDocumentAccessHelper.CanClientAccessBillingDocument(completedApp, null, null, isOrderOfPayment: false)
            .Should().BeTrue();
        BillingDocumentAccessHelper.CanClientAccessBillingDocument(completedApp, null, null, isOrderOfPayment: true)
            .Should().BeFalse();
    }
}

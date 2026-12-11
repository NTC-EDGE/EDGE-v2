using System;
using System.Threading.Tasks;
using Xunit;
using EDGE.Application.SupportTickets.Commands.SubmitSupportTicket;
using EDGE.Application.SupportTickets.Commands.UpdateSupportTicketStatus;

namespace EDGE.Application.UnitTests.SupportTickets;

public class SupportTicketValidatorTests
{
    [Fact]
    public async Task SubmitSupportTicketValidator_ValidPayload_Passes()
    {
        var validator = new SubmitSupportTicketCommandValidator();
        var cmd = new SubmitSupportTicketCommand(
            Category: "Queue & Workflow",
            Priority: "High",
            Subject: "Unable to print AF-51 official receipt",
            Description: "Attempting to print Official Receipt #OR-2026-0091 returns a blank preview.",
            AffectedModule: "SOA / OP / Cashiering",
            ReporterRole: "Cashier");

        var result = await validator.ValidateAsync(cmd);

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task SubmitSupportTicketValidator_InvalidCategoryAndShortFields_Fails()
    {
        var validator = new SubmitSupportTicketCommandValidator();
        var cmd = new SubmitSupportTicketCommand(
            Category: "Unknown Category",
            Priority: "Critical",
            Subject: "Err",
            Description: "Too short");

        var result = await validator.ValidateAsync(cmd);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(cmd.Category));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(cmd.Priority));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(cmd.Subject));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(cmd.Description));
    }

    [Fact]
    public async Task UpdateSupportTicketStatusValidator_ValidStatus_Passes()
    {
        var validator = new UpdateSupportTicketStatusCommandValidator();
        var cmd = new UpdateSupportTicketStatusCommand(
            Id: Guid.NewGuid(),
            Status: "Resolved",
            ResolutionNotes: "Re-synced printer template cache and verified AF-51 rendering.");

        var result = await validator.ValidateAsync(cmd);

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task UpdateSupportTicketStatusValidator_InvalidStatus_Fails()
    {
        var validator = new UpdateSupportTicketStatusCommandValidator();
        var cmd = new UpdateSupportTicketStatusCommand(
            Id: Guid.NewGuid(),
            Status: "Archived");

        var result = await validator.ValidateAsync(cmd);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(cmd.Status));
    }
}

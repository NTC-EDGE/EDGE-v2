using System;
using MediatR;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.CreateUacsAccount;

public sealed record CreateUacsAccountCommand(
    string Code,
    string Title,
    string? Description = null,
    string? LegalBasis = null,
    string? FundClusterLabel = null,
    string? AccountCategory = null,
    string? NgcdsBucket = null,
    string? DailyReportColumn = null,
    string? SoaDisplayCode = null,
    string? LegacyAliasCodes = null,
    Guid? MappedToUacsAccountId = null,
    int DisplayOrder = 100,
    bool IsTax = false,
    bool IsActive = true
) : IRequest<UacsAccountDto>;

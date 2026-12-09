using System;
using MediatR;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.UpdateUacsAccount;

public sealed record UpdateUacsAccountCommand(
    Guid Id,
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
    int? DisplayOrder = null,
    bool? IsTax = null,
    bool? IsActive = null
) : IRequest<UacsAccountDto?>;

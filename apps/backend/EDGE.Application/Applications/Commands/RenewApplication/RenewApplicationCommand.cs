using System;
using MediatR;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Applications.Commands.RenewApplication;

public sealed record RenewApplicationResult(
    Guid ApplicationId,
    string ReferenceNumber,
    string ApplicationNumber,
    string Status,
    Guid RenewedFromApplicationId);

public sealed record RenewApplicationCommand(
    Guid SourceApplicationId,
    string? Remarks = null) : IRequest<ApiResponse<RenewApplicationResult>>;

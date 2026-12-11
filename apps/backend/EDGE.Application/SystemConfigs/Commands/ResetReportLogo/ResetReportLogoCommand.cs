using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.ResetReportLogo;

public sealed record ResetReportLogoCommand(string Slot) : IRequest<ReportLogoMetadataDto>;

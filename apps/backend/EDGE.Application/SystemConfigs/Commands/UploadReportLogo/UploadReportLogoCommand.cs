using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.UploadReportLogo;

public sealed record UploadReportLogoCommand(
    string Slot,
    string FileName,
    string ContentType,
    byte[] FileBytes) : IRequest<ReportLogoMetadataDto>;

using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.UploadReportLogo;

public sealed class UploadReportLogoCommandHandler : IRequestHandler<UploadReportLogoCommand, ReportLogoMetadataDto>
{
    private readonly IReportLogoProvider _logoProvider;

    public UploadReportLogoCommandHandler(IReportLogoProvider logoProvider)
    {
        _logoProvider = logoProvider;
    }

    public async Task<ReportLogoMetadataDto> Handle(UploadReportLogoCommand request, CancellationToken cancellationToken)
    {
        if (!ReportLogoSlots.TryParse(request.Slot, out var slot))
        {
            throw new ArgumentException($"Unsupported logo slot '{request.Slot}'.", nameof(request.Slot));
        }

        return await _logoProvider.SaveCustomLogoAsync(
            slot,
            request.FileBytes,
            request.FileName,
            request.ContentType,
            cancellationToken);
    }
}

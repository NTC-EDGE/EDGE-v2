using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.ResetReportLogo;

public sealed class ResetReportLogoCommandHandler : IRequestHandler<ResetReportLogoCommand, ReportLogoMetadataDto>
{
    private readonly IReportLogoProvider _logoProvider;

    public ResetReportLogoCommandHandler(IReportLogoProvider logoProvider)
    {
        _logoProvider = logoProvider;
    }

    public async Task<ReportLogoMetadataDto> Handle(ResetReportLogoCommand request, CancellationToken cancellationToken)
    {
        if (!ReportLogoSlots.TryParse(request.Slot, out var slot))
        {
            throw new ArgumentException($"Unsupported logo slot '{request.Slot}'.", nameof(request.Slot));
        }

        return await _logoProvider.ResetLogoAsync(slot, cancellationToken);
    }
}

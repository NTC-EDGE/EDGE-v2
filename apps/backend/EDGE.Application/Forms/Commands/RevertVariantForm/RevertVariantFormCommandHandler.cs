using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.ComputationRules;

namespace EDGE.Application.Forms.Commands.RevertVariantForm;

public class RevertVariantFormCommandHandler : IRequestHandler<RevertVariantFormCommand, ApiResponse<bool>>
{
    private readonly IFormRepository _formRepository;
    private readonly IServiceVariantRepository? _serviceVariantRepository;
    private readonly IComputationRuleFormSyncService? _ruleSyncService;

    public RevertVariantFormCommandHandler(
        IFormRepository formRepository,
        IServiceVariantRepository? serviceVariantRepository = null,
        IComputationRuleFormSyncService? ruleSyncService = null)
    {
        _formRepository = formRepository;
        _serviceVariantRepository = serviceVariantRepository;
        _ruleSyncService = ruleSyncService;
    }

    public async Task<ApiResponse<bool>> Handle(RevertVariantFormCommand request, CancellationToken cancellationToken)
    {
        var variant = _serviceVariantRepository != null
            ? await _serviceVariantRepository.GetByIdAsync(request.VariantId, cancellationToken)
            : null;

        FormRuleSyncSnapshot? beforeSnapshot = null;
        if (_ruleSyncService != null && variant != null && variant.ServiceId != System.Guid.Empty)
        {
            beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(variant.ServiceId, variant.Id, cancellationToken);
        }

        var succeeded = await _formRepository.RevertVariantFormAsync(request.VariantId, cancellationToken);
        if (succeeded && _ruleSyncService != null && variant != null && variant.ServiceId != System.Guid.Empty)
        {
            await _ruleSyncService.SyncAfterFormChangeAsync(
                variant.ServiceId,
                variant.Id,
                beforeSnapshot,
                isRevert: true,
                cancellationToken);
        }

        return succeeded
            ? ApiResponse<bool>.Success(true, "Variant form customizations removed; restored inheritance from base form template.")
            : ApiResponse<bool>.Fail("Failed to revert variant form.");
    }
}

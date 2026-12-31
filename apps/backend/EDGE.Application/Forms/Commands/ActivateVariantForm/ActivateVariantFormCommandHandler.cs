using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Fees.ComputationRules;

namespace EDGE.Application.Forms.Commands.ActivateVariantForm;

public class ActivateVariantFormCommandHandler : IRequestHandler<ActivateVariantFormCommand, ApiResponse<bool>>
{
    private readonly IFormRepository _formRepository;
    private readonly IServiceVariantRepository? _serviceVariantRepository;
    private readonly IComputationRuleFormSyncService? _ruleSyncService;

    public ActivateVariantFormCommandHandler(
        IFormRepository formRepository,
        IServiceVariantRepository? serviceVariantRepository = null,
        IComputationRuleFormSyncService? ruleSyncService = null)
    {
        _formRepository = formRepository;
        _serviceVariantRepository = serviceVariantRepository;
        _ruleSyncService = ruleSyncService;
    }

    public async Task<ApiResponse<bool>> Handle(ActivateVariantFormCommand request, CancellationToken cancellationToken)
    {
        var variant = _serviceVariantRepository != null
            ? await _serviceVariantRepository.GetByIdAsync(request.VariantId, cancellationToken)
            : null;

        FormRuleSyncSnapshot? beforeSnapshot = null;
        if (_ruleSyncService != null && variant != null && variant.ServiceId != System.Guid.Empty)
        {
            beforeSnapshot = await _ruleSyncService.CaptureSnapshotAsync(variant.ServiceId, variant.Id, cancellationToken);
        }

        var succeeded = await _formRepository.SetVariantFormActiveAsync(request.VariantId, request.IsActive, cancellationToken);
        if (!succeeded)
        {
            return ApiResponse<bool>.Fail("No customized form exists for this variant to toggle activation.");
        }

        if (_ruleSyncService != null && variant != null && variant.ServiceId != System.Guid.Empty)
        {
            await _ruleSyncService.SyncAfterFormChangeAsync(
                variant.ServiceId,
                variant.Id,
                beforeSnapshot,
                isRevert: !request.IsActive,
                cancellationToken);
        }

        var statusWord = request.IsActive ? "activated" : "deactivated";
        return ApiResponse<bool>.Success(true, $"Variant form successfully {statusWord}.");
    }
}

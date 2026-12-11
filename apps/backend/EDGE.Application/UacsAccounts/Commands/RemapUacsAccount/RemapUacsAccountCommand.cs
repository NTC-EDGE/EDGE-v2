using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.RemapUacsAccount;

public sealed record RemapUacsAccountCommand(
    Guid SourceAccountId,
    Guid? TargetAccountId,
    bool MigrateLinkedFees = false,
    bool DeactivateSource = false
) : IRequest<RemapUacsAccountResult?>;

public sealed record RemapUacsAccountResult(
    UacsAccountDto Account,
    int MigratedFeeCount
);

public class RemapUacsAccountCommandValidator : AbstractValidator<RemapUacsAccountCommand>
{
    public RemapUacsAccountCommandValidator()
    {
        RuleFor(x => x.SourceAccountId)
            .NotEmpty().WithMessage("Source UACS Account ID is required.");

        When(x => x.TargetAccountId.HasValue, () =>
        {
            RuleFor(x => x.TargetAccountId!.Value)
                .NotEqual(x => x.SourceAccountId)
                .WithMessage("A UACS account cannot be remapped to itself.");
        });

        When(x => x.MigrateLinkedFees && !x.TargetAccountId.HasValue, () =>
        {
            RuleFor(x => x.TargetAccountId)
                .NotNull().WithMessage("Target UACS account is required when migrating linked fees.");
        });
    }
}

public class RemapUacsAccountCommandHandler : IRequestHandler<RemapUacsAccountCommand, RemapUacsAccountResult?>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public RemapUacsAccountCommandHandler(
        IUacsAccountRepository uacsAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _uacsAccountRepository = uacsAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<RemapUacsAccountResult?> Handle(
        RemapUacsAccountCommand request,
        CancellationToken cancellationToken)
    {
        var source = await _uacsAccountRepository.GetByIdAsync(request.SourceAccountId, cancellationToken);
        if (source == null)
        {
            return null;
        }

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);

        if (request.TargetAccountId.HasValue)
        {
            var targetId = request.TargetAccountId.Value;
            if (!byId.ContainsKey(targetId))
            {
                throw new InvalidOperationException("Target UACS account for remapping was not found.");
            }

            if (UacsAccountValidationConstants.WouldCreateCycle(source.Id, targetId, byId))
            {
                throw new InvalidOperationException("Cannot create a circular UACS remapping chain.");
            }
        }

        source.MappedToUacsAccountId = request.TargetAccountId;

        if (request.DeactivateSource && request.TargetAccountId.HasValue)
        {
            source.IsActive = false;
        }

        int migratedFees = 0;
        if (request.MigrateLinkedFees && request.TargetAccountId.HasValue)
        {
            var linkedFees = await _uacsAccountRepository.GetFeesByUacsAccountIdAsync(source.Id, cancellationToken);
            foreach (var fee in linkedFees)
            {
                fee.UacsAccountId = request.TargetAccountId.Value;
                migratedFees++;
            }
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        byId[source.Id] = source;
        var linkedFeeCounts = await _uacsAccountRepository.GetLinkedFeeCountsAsync(cancellationToken);
        var supersededCounts = await _uacsAccountRepository.GetSupersededAccountCountsAsync(cancellationToken);

        var dto = UacsAccountValidationConstants.ToDto(source, byId, linkedFeeCounts, supersededCounts);
        return new RemapUacsAccountResult(dto, migratedFees);
    }
}

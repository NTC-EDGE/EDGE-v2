using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.UacsAccounts.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Application.UacsAccounts.Commands.CreateUacsAccount;

public class CreateUacsAccountCommandHandler : IRequestHandler<CreateUacsAccountCommand, UacsAccountDto>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public CreateUacsAccountCommandHandler(
        IUacsAccountRepository uacsAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _uacsAccountRepository = uacsAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<UacsAccountDto> Handle(CreateUacsAccountCommand request, CancellationToken cancellationToken)
    {
        var normalizedCode = request.Code.Trim().ToUpperInvariant();
        var existing = await _uacsAccountRepository.GetByCodeAsync(normalizedCode, cancellationToken);
        if (existing != null)
        {
            throw new InvalidOperationException($"UACS account with code '{normalizedCode}' already exists.");
        }

        UacsAccount? mappedTarget = null;
        if (request.MappedToUacsAccountId.HasValue)
        {
            mappedTarget = await _uacsAccountRepository.GetByIdAsync(request.MappedToUacsAccountId.Value, cancellationToken);
            if (mappedTarget == null)
            {
                throw new InvalidOperationException("Target UACS account for remapping was not found.");
            }
        }

        UacsAccountValidationConstants.TryParseAccountCategory(request.AccountCategory, out var parsedCategory);

        var entity = new UacsAccount
        {
            Code = normalizedCode,
            Title = request.Title.Trim(),
            Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
            LegalBasis = string.IsNullOrWhiteSpace(request.LegalBasis) ? null : request.LegalBasis.Trim(),
            FundClusterLabel = string.IsNullOrWhiteSpace(request.FundClusterLabel)
                ? "BTr-NGAs Fees & Charges"
                : request.FundClusterLabel.Trim(),
            AccountCategory = parsedCategory,
            NgcdsBucket = UacsAccountValidationConstants.NormalizeNgcdsBucket(request.NgcdsBucket),
            DailyReportColumn = UacsAccountValidationConstants.NormalizeDailyReportColumn(request.DailyReportColumn),
            SoaDisplayCode = string.IsNullOrWhiteSpace(request.SoaDisplayCode) ? null : request.SoaDisplayCode.Trim(),
            LegacyAliasCodes = string.IsNullOrWhiteSpace(request.LegacyAliasCodes) ? null : request.LegacyAliasCodes.Trim(),
            MappedToUacsAccountId = mappedTarget?.Id,
            MappedToUacsAccount = mappedTarget,
            DisplayOrder = request.DisplayOrder,
            IsTax = request.IsTax,
            IsSystemSeeded = false,
            IsActive = request.IsActive
        };

        await _uacsAccountRepository.AddAsync(entity, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);

        return UacsAccountValidationConstants.ToDto(entity, byId);
    }
}

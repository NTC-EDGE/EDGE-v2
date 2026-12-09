using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.UacsAccounts.DTOs;

namespace EDGE.Application.UacsAccounts.Commands.UpdateUacsAccount;

public class UpdateUacsAccountCommandHandler : IRequestHandler<UpdateUacsAccountCommand, UacsAccountDto?>
{
    private readonly IUacsAccountRepository _uacsAccountRepository;
    private readonly IUnitOfWork _unitOfWork;

    public UpdateUacsAccountCommandHandler(
        IUacsAccountRepository uacsAccountRepository,
        IUnitOfWork unitOfWork)
    {
        _uacsAccountRepository = uacsAccountRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<UacsAccountDto?> Handle(UpdateUacsAccountCommand request, CancellationToken cancellationToken)
    {
        var account = await _uacsAccountRepository.GetByIdAsync(request.Id, cancellationToken);
        if (account == null)
        {
            return null;
        }

        var normalizedCode = request.Code.Trim().ToUpperInvariant();
        if (!string.Equals(account.Code, normalizedCode, StringComparison.OrdinalIgnoreCase))
        {
            var existing = await _uacsAccountRepository.GetByCodeAsync(normalizedCode, cancellationToken);
            if (existing != null && existing.Id != account.Id)
            {
                throw new InvalidOperationException($"UACS account with code '{normalizedCode}' already exists.");
            }
        }

        var allAccounts = await _uacsAccountRepository.GetAllAsync(null, null, null, cancellationToken);
        var byId = allAccounts.ToDictionary(a => a.Id);

        if (request.MappedToUacsAccountId.HasValue)
        {
            var targetId = request.MappedToUacsAccountId.Value;
            if (!byId.ContainsKey(targetId))
            {
                throw new InvalidOperationException("Target UACS account for remapping was not found.");
            }

            if (UacsAccountValidationConstants.WouldCreateCycle(account.Id, targetId, byId))
            {
                throw new InvalidOperationException("Cannot map a UACS account to itself or create a circular remapping chain.");
            }
        }

        account.Code = normalizedCode;
        account.Title = request.Title.Trim();
        account.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        account.LegalBasis = string.IsNullOrWhiteSpace(request.LegalBasis) ? null : request.LegalBasis.Trim();
        if (!string.IsNullOrWhiteSpace(request.FundClusterLabel))
        {
            account.FundClusterLabel = request.FundClusterLabel.Trim();
        }
        if (!string.IsNullOrWhiteSpace(request.AccountCategory) &&
            UacsAccountValidationConstants.TryParseAccountCategory(request.AccountCategory, out var parsedCategory))
        {
            account.AccountCategory = parsedCategory;
        }
        if (!string.IsNullOrWhiteSpace(request.NgcdsBucket))
        {
            account.NgcdsBucket = UacsAccountValidationConstants.NormalizeNgcdsBucket(request.NgcdsBucket);
        }
        if (!string.IsNullOrWhiteSpace(request.DailyReportColumn))
        {
            account.DailyReportColumn = UacsAccountValidationConstants.NormalizeDailyReportColumn(request.DailyReportColumn);
        }

        account.SoaDisplayCode = string.IsNullOrWhiteSpace(request.SoaDisplayCode) ? null : request.SoaDisplayCode.Trim();
        account.LegacyAliasCodes = string.IsNullOrWhiteSpace(request.LegacyAliasCodes) ? null : request.LegacyAliasCodes.Trim();
        account.MappedToUacsAccountId = request.MappedToUacsAccountId;

        if (request.DisplayOrder.HasValue)
        {
            account.DisplayOrder = request.DisplayOrder.Value;
        }
        if (request.IsTax.HasValue)
        {
            account.IsTax = request.IsTax.Value;
        }
        if (request.IsActive.HasValue)
        {
            account.IsActive = request.IsActive.Value;
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        byId[account.Id] = account;
        var linkedFeeCounts = await _uacsAccountRepository.GetLinkedFeeCountsAsync(cancellationToken);
        var supersededCounts = await _uacsAccountRepository.GetSupersededAccountCountsAsync(cancellationToken);

        return UacsAccountValidationConstants.ToDto(account, byId, linkedFeeCounts, supersededCounts);
    }
}

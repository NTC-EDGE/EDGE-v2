using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.ServiceVariantFees.DTOs;

namespace EDGE.Application.ServiceVariantFees.Queries.GetServiceVariantFees;

public class GetServiceVariantFeesQueryHandler : IRequestHandler<GetServiceVariantFeesQuery, PaginatedApiResponse<ServiceVariantFeeGroupDto>>
{
    private readonly IServiceVariantFeeRepository _repository;
    private readonly IServiceVariantFormulaRepository _formulaRepository;
    private readonly IServiceVariantComputationRuleRepository? _computationRuleRepository;

    public GetServiceVariantFeesQueryHandler(
        IServiceVariantFeeRepository repository,
        IServiceVariantFormulaRepository formulaRepository,
        IServiceVariantComputationRuleRepository? computationRuleRepository = null)
    {
        _repository = repository;
        _formulaRepository = formulaRepository;
        _computationRuleRepository = computationRuleRepository;
    }

    public async Task<PaginatedApiResponse<ServiceVariantFeeGroupDto>> Handle(GetServiceVariantFeesQuery request, CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? request.PageSize.Value : 10;

        var (fees, totalGroupCount) = await _repository.GetPagedByVariantAsync(
            request.ServiceVariantId,
            request.ServiceId,
            request.ApplicationType,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken);

        var formulas = await _formulaRepository.GetAllAsync(cancellationToken);
        var formulaDict = formulas
            .GroupBy(f => f.ServiceVariantId)
            .ToDictionary(g => g.Key, g => g.First());

        var allDtos = fees.Select(svf => new ServiceVariantFeeDto(
            svf.Id,
            svf.ServiceVariantId,
            svf.ServiceVariant != null ? new ServiceVariantDetailDto(
                svf.ServiceVariant.Id,
                svf.ServiceVariant.ServiceId,
                svf.ServiceVariant.Service?.Name,
                svf.ServiceVariant.Type.ToString(),
                svf.ServiceVariant.Description ?? svf.ServiceVariant.Type.ToString(),
                svf.ServiceVariant.Type.ToString()
            ) : null,
            svf.FeeId,
            svf.Fee?.Code,
            svf.Fee?.Name,
            svf.Amount,
            svf.IsActive,
            svf.CreatedAt
        )).ToList();

        var variantIdsInPage = allDtos.Select(d => d.ServiceVariantId).Distinct().ToList();
        var ruleCounts = _computationRuleRepository != null && variantIdsInPage.Count > 0
            ? await _computationRuleRepository.GetActiveRuleCountsByVariantIdsAsync(variantIdsInPage, cancellationToken)
            : new Dictionary<Guid, int>();

        var groups = allDtos
            .GroupBy(svf => new {
                svf.ServiceVariantId,
                ServiceId = svf.ServiceVariant?.ServiceId,
                ServiceName = svf.ServiceVariant?.ServiceName,
                VariantName = svf.ServiceVariant?.VariantName ?? svf.ServiceVariant?.Type,
                VariantType = svf.ServiceVariant?.Type
            })
            .Select(g => {
                formulaDict.TryGetValue(g.Key.ServiceVariantId, out var f);
                ruleCounts.TryGetValue(g.Key.ServiceVariantId, out var ruleCount);
                return new ServiceVariantFeeGroupDto(
                    g.Key.ServiceVariantId,
                    g.Key.ServiceId,
                    g.Key.ServiceName,
                    g.Key.VariantType,
                    g.Sum(x => x.Amount),
                    g.ToList(),
                    f?.FormulaExpression,
                    f?.ApplyLateRenewalSurcharge,
                    g.Key.VariantName,
                    g.Key.VariantType,
                    ruleCount
                );
            })
            .ToList();

        return new PaginatedApiResponse<ServiceVariantFeeGroupDto>(groups, pageNumber, pageSize, totalGroupCount);
    }
}

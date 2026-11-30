using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.ServiceVariantElementFees.DTOs;
using EDGE.Application.ServiceVariantFees.DTOs;

namespace EDGE.Application.ServiceVariantElementFees.Queries.GetServiceVariantElementFees;

public class GetServiceVariantElementFeesQueryHandler : IRequestHandler<GetServiceVariantElementFeesQuery, PaginatedApiResponse<ServiceVariantElementFeeGroupDto>>
{
    private readonly IServiceVariantElementFeeRepository _repository;
    private readonly IServiceVariantFormulaRepository _formulaRepository;

    public GetServiceVariantElementFeesQueryHandler(
        IServiceVariantElementFeeRepository repository,
        IServiceVariantFormulaRepository formulaRepository)
    {
        _repository = repository;
        _formulaRepository = formulaRepository;
    }

    public async Task<PaginatedApiResponse<ServiceVariantElementFeeGroupDto>> Handle(GetServiceVariantElementFeesQuery request, CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? request.PageSize.Value : 10;

        var (fees, totalGroupCount) = await _repository.GetPagedByVariantAsync(
            request.ServiceVariantId,
            request.ServiceId,
            request.ElementId,
            request.ApplicationType,
            request.SearchTerm,
            pageNumber,
            pageSize,
            cancellationToken);

        var elementFormulas = await _formulaRepository.GetAllElementFormulasAsync(cancellationToken);

        var allDtos = fees.Select(svef => new ServiceVariantElementFeeDto(
            svef.Id,
            svef.ServiceVariantId,
            svef.ServiceVariant != null ? new ServiceVariantDetailDto(
                svef.ServiceVariant.Id,
                svef.ServiceVariant.ServiceId,
                svef.ServiceVariant.Service?.Name,
                svef.ServiceVariant.Type.ToString(),
                svef.ServiceVariant.Description ?? svef.ServiceVariant.Type.ToString(),
                svef.ServiceVariant.Type.ToString()
            ) : null,
            svef.ElementId,
            svef.Element?.Code,
            svef.Element?.Name,
            svef.FeeId,
            svef.Fee?.Code,
            svef.Fee?.Name,
            svef.Amount,
            svef.IsActive,
            svef.CreatedAt
        )).ToList();

        var groups = allDtos
            .GroupBy(svef => new {
                svef.ServiceVariantId,
                ServiceId = svef.ServiceVariant?.ServiceId,
                ServiceName = svef.ServiceVariant?.ServiceName,
                VariantName = svef.ServiceVariant?.VariantName ?? svef.ServiceVariant?.Type,
                VariantType = svef.ServiceVariant?.Type
            })
            .Select(g => {
                var firstFee = g.FirstOrDefault();
                var ef = firstFee != null
                    ? elementFormulas.FirstOrDefault(f => f.ServiceVariantId == g.Key.ServiceVariantId && f.ElementId == firstFee.ElementId)
                    : null;
                var elementTotal = g.GroupBy(x => x.ElementId)
                    .Select(eg => eg.Sum(x => x.Amount))
                    .FirstOrDefault();

                return new ServiceVariantElementFeeGroupDto(
                    g.Key.ServiceVariantId,
                    g.Key.ServiceId,
                    g.Key.ServiceName,
                    g.Key.VariantType,
                    elementTotal,
                    g.ToList(),
                    ef?.FormulaExpression,
                    ef?.ApplyLateRenewalSurcharge,
                    g.Key.VariantName,
                    g.Key.VariantType
                );
            })
            .ToList();

        return new PaginatedApiResponse<ServiceVariantElementFeeGroupDto>(groups, pageNumber, pageSize, totalGroupCount);
    }
}

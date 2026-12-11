using System;
using System.Linq;
using MediatR;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.TenantMembers.Commands;

public class RemoveUserFromTenantCommandHandler : IRequestHandler<RemoveUserFromTenantCommand, bool>
{
    private readonly ITenantMemberRepository _memberRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;

    public RemoveUserFromTenantCommandHandler(
        ITenantMemberRepository memberRepository,
        IUnitOfWork unitOfWork,
        IFieldOfficeRepository? fieldOfficeRepository = null)
    {
        _memberRepository = memberRepository;
        _unitOfWork = unitOfWork;
        _fieldOfficeRepository = fieldOfficeRepository;
    }

    public async Task<bool> Handle(RemoveUserFromTenantCommand request, CancellationToken cancellationToken)
    {
        var member = await _memberRepository.GetByIdAsync(request.MemberId, cancellationToken);
        if (member == null || member.TenantId != request.TenantId)
        {
            // Fallback: Check if request.MemberId is the UserId
            member = await _memberRepository.GetByTenantAndUserAsync(request.TenantId, request.MemberId, cancellationToken);
        }

        if (member == null || member.TenantId != request.TenantId)
        {
            throw new KeyNotFoundException($"Tenant member with ID '{request.MemberId}' was not found in Tenant '{request.TenantId}'.");
        }

        if (_fieldOfficeRepository != null)
        {
            var offices = await _fieldOfficeRepository.GetByTenantIdAsync(request.TenantId, cancellationToken);
            var linkedOffice = offices.FirstOrDefault(o => !o.IsDeleted && o.OfficerInChargeId == member.Id);
            if (linkedOffice != null)
            {
                throw new InvalidOperationException(
                    $"This position is currently assigned as Officer-in-Charge of field office '{linkedOffice.Name}'. " +
                    "Use 'Vacate Position' to relieve the occupant while keeping the seat intact, or reassign the Field Office Officer-in-Charge first.");
            }
        }

        _memberRepository.Delete(member);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return true;
    }
}

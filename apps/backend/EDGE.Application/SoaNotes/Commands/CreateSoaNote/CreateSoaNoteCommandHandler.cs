using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SoaNotes.DTOs;

namespace EDGE.Application.SoaNotes.Commands.CreateSoaNote;

public class CreateSoaNoteCommandHandler : IRequestHandler<CreateSoaNoteCommand, SoaNoteDto>
{
    private readonly ISoaNoteRepository _soaNoteRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService? _currentUserService;

    public CreateSoaNoteCommandHandler(
        ISoaNoteRepository soaNoteRepository,
        IUnitOfWork unitOfWork,
        ICurrentUserService? currentUserService = null)
    {
        _soaNoteRepository = soaNoteRepository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
    }

    public async Task<SoaNoteDto> Handle(CreateSoaNoteCommand request, CancellationToken cancellationToken)
    {
        var resolvedTenantId = request.TenantId;
        if (!resolvedTenantId.HasValue && _currentUserService?.TenantId.HasValue == true && _currentUserService.TenantId.Value != Guid.Empty)
        {
            resolvedTenantId = _currentUserService.TenantId.Value;
        }

        var soaNote = new SoaNote
        {
            TenantId = resolvedTenantId,
            ServiceId = request.ServiceId.HasValue && request.ServiceId.Value != Guid.Empty ? request.ServiceId.Value : null,
            Notes = request.Notes,
            Code = request.Code,
            Title = request.Title
        };

        await _soaNoteRepository.AddAsync(soaNote, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var loaded = await _soaNoteRepository.GetByIdAsync(soaNote.Id, cancellationToken) ?? soaNote;

        return new SoaNoteDto
        {
            Id = loaded.Id,
            TenantId = loaded.TenantId,
            TenantName = loaded.Tenant?.Name,
            ServiceId = loaded.ServiceId,
            ServiceName = loaded.Service?.Name,
            Code = loaded.Code,
            Title = loaded.Title,
            Notes = loaded.Notes,
            CreatedAt = loaded.CreatedAt,
            CreatedBy = loaded.CreatedBy,
            LastModifiedAt = loaded.LastModifiedAt,
            LastModifiedBy = loaded.LastModifiedBy
        };
    }
}

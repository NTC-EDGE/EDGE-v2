using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.SoaNotes.DTOs;

namespace EDGE.Application.SoaNotes.Commands.UpdateSoaNote;

public class UpdateSoaNoteCommandHandler : IRequestHandler<UpdateSoaNoteCommand, SoaNoteDto>
{
    private readonly ISoaNoteRepository _soaNoteRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ICurrentUserService? _currentUserService;

    public UpdateSoaNoteCommandHandler(
        ISoaNoteRepository soaNoteRepository,
        IUnitOfWork unitOfWork,
        ICurrentUserService? currentUserService = null)
    {
        _soaNoteRepository = soaNoteRepository;
        _unitOfWork = unitOfWork;
        _currentUserService = currentUserService;
    }

    public async Task<SoaNoteDto> Handle(UpdateSoaNoteCommand request, CancellationToken cancellationToken)
    {
        var soaNote = await _soaNoteRepository.GetByIdAsync(request.Id, cancellationToken);
        if (soaNote == null)
        {
            throw new KeyNotFoundException($"SOA note template with ID '{request.Id}' was not found.");
        }

        soaNote.Notes = request.Notes;
        soaNote.Code = request.Code;
        soaNote.Title = request.Title;
        soaNote.ServiceId = request.ServiceId.HasValue && request.ServiceId.Value != Guid.Empty ? request.ServiceId.Value : null;

        if (request.TenantId.HasValue)
        {
            soaNote.TenantId = request.TenantId.Value;
        }
        else if (soaNote.TenantId == null && _currentUserService?.TenantId.HasValue == true && _currentUserService.TenantId.Value != Guid.Empty)
        {
            soaNote.TenantId = _currentUserService.TenantId.Value;
        }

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

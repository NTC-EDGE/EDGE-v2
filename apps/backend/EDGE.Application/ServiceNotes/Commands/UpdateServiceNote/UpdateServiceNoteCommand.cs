using MediatR;
using EDGE.Application.ServiceNotes.DTOs;

namespace EDGE.Application.ServiceNotes.Commands.UpdateServiceNote;

public record UpdateServiceNoteCommand(
    Guid Id,
    string Notes,
    Guid ServiceId,
    Guid? ServiceVariantId,
    string? Title = null,
    bool IsDefault = false,
    Guid? TenantId = null) : IRequest<ServiceNoteDto>;

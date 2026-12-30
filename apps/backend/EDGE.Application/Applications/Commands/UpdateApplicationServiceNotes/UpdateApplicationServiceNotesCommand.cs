using System;
using MediatR;

namespace EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes;

public sealed record UpdateApplicationServiceNotesResult(
    Guid ApplicationId,
    Guid? ServiceNoteId,
    string ServiceNotes,
    bool IsServiceNotesLocked,
    bool WasAmended);

public sealed record UpdateApplicationServiceNotesCommand(
    Guid ApplicationId,
    string ServiceNotes,
    Guid? ServiceNoteId = null,
    Guid? IssuedDocumentDetailId = null,
    bool IsAmendment = false,
    string? AmendmentReason = null,
    string? StaffName = null,
    string? StaffRole = null) : IRequest<UpdateApplicationServiceNotesResult>;

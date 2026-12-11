using System;
using MediatR;
using EDGE.Domain.Entities;
using EDGE.Application.Announcements.DTOs;

namespace EDGE.Application.Announcements.Commands.CreateAnnouncement;

public record CreateAnnouncementCommand(
    string Title,
    string Message,
    string Type,
    bool IsActive,
    DateTime? StartDate,
    DateTime? EndDate,
    string TargetAudience,
    string Scope = AnnouncementScopes.SystemWide,
    Guid? TenantId = null
) : IRequest<SystemAnnouncementDto>;

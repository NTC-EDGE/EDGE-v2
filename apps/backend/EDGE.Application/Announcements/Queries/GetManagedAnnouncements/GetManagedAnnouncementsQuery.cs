using System;
using MediatR;
using EDGE.Application.Announcements.DTOs;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Announcements.Queries.GetManagedAnnouncements;

public record GetManagedAnnouncementsQuery(
    int PageNumber = 1,
    int PageSize = 50,
    string? SearchTerm = null,
    string? Type = null,
    bool? IsActive = null,
    string? TargetAudience = null,
    string? Scope = null,
    Guid? TenantId = null,
    bool IncludeSystemWide = true
) : IRequest<PaginatedApiResponse<SystemAnnouncementDto>>;

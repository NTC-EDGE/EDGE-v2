using MediatR;
using EDGE.Application.Announcements.DTOs;
using EDGE.Application.Common.Models;

namespace EDGE.Application.Announcements.Queries.GetAnnouncementFeed;

public record GetAnnouncementFeedQuery(
    string Portal = "public",
    int PageNumber = 1,
    int PageSize = 50,
    string? Type = null
) : IRequest<PaginatedApiResponse<SystemAnnouncementDto>>;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Application.Announcements.DTOs;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Announcements.Commands.TogglePublishAnnouncement;

public class TogglePublishAnnouncementCommandHandler : IRequestHandler<TogglePublishAnnouncementCommand, SystemAnnouncementDto>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;

    public TogglePublishAnnouncementCommandHandler(
        ISystemAnnouncementRepository repository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
    }

    public async Task<SystemAnnouncementDto> Handle(TogglePublishAnnouncementCommand request, CancellationToken cancellationToken)
    {
        var announcement = await _repository.GetByIdAsync(request.Id, cancellationToken);
        if (announcement == null)
        {
            throw new KeyNotFoundException($"Announcement '{request.Id}' was not found.");
        }

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        var activeTenantIds = (await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken)).ToHashSet();

        if (!AnnouncementPolicyHelper.CanManageAnnouncement(announcement, isSuperAdmin, activeTenantIds))
        {
            throw new UnauthorizedAccessException("You are not authorized to publish or unpublish this announcement.");
        }

        announcement.IsActive = request.IsActive;
        _repository.Update(announcement);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return AnnouncementPolicyHelper.MapToDto(announcement, canManage: true);
    }
}

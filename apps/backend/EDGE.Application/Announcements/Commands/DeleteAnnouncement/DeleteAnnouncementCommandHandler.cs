using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Announcements.Commands.DeleteAnnouncement;

public class DeleteAnnouncementCommandHandler : IRequestHandler<DeleteAnnouncementCommand, bool>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;

    public DeleteAnnouncementCommandHandler(
        ISystemAnnouncementRepository repository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
    }

    public async Task<bool> Handle(DeleteAnnouncementCommand request, CancellationToken cancellationToken)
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
            throw new UnauthorizedAccessException("You are not authorized to delete this announcement.");
        }

        _repository.Delete(announcement);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return true;
    }
}

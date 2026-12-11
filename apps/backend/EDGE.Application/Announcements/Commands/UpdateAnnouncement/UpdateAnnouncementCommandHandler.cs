using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Application.Announcements.DTOs;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Announcements.Commands.UpdateAnnouncement;

public class UpdateAnnouncementCommandHandler : IRequestHandler<UpdateAnnouncementCommand, SystemAnnouncementDto>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;

    public UpdateAnnouncementCommandHandler(
        ISystemAnnouncementRepository repository,
        ITenantRepository tenantRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _tenantRepository = tenantRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
    }

    public async Task<SystemAnnouncementDto> Handle(UpdateAnnouncementCommand request, CancellationToken cancellationToken)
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
            throw new UnauthorizedAccessException("You are not authorized to edit this announcement.");
        }

        Tenant? updatedTenant = announcement.Tenant;

        if (isSuperAdmin)
        {
            var effectiveScope = !string.IsNullOrWhiteSpace(request.Scope)
                ? AnnouncementScopes.Normalize(request.Scope, request.TenantId)
                : AnnouncementScopes.Normalize(announcement.Scope, announcement.TenantId);

            if (string.Equals(effectiveScope, AnnouncementScopes.Regional, StringComparison.OrdinalIgnoreCase))
            {
                var targetTenantId = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
                    ? request.TenantId.Value
                    : (announcement.TenantId ?? Guid.Empty);

                if (targetTenantId == Guid.Empty)
                {
                    throw new ArgumentException("A target regional office (TenantId) is required for regional announcements.");
                }

                updatedTenant = await _tenantRepository.GetByIdAsync(targetTenantId, cancellationToken);
                if (updatedTenant == null || !updatedTenant.IsActive)
                {
                    throw new ArgumentException("The selected regional office (tenant) was not found or is inactive.");
                }

                announcement.Scope = AnnouncementScopes.Regional;
                announcement.TenantId = updatedTenant.Id;
            }
            else
            {
                announcement.Scope = AnnouncementScopes.SystemWide;
                announcement.TenantId = null;
                updatedTenant = null;
            }
        }
        else
        {
            // Non-SuperAdmin cannot change Scope to SystemWide or move an announcement to another tenant.
            if (!string.IsNullOrWhiteSpace(request.Scope) &&
                string.Equals(request.Scope.Trim(), AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase))
            {
                throw new UnauthorizedAccessException("Only System Administrators can set announcements to system-wide scope.");
            }

            if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty && request.TenantId != announcement.TenantId)
            {
                throw new UnauthorizedAccessException("You cannot reassign an announcement to another regional office.");
            }
        }

        announcement.Title = request.Title.Trim();
        announcement.Message = request.Message.Trim();
        announcement.Type = AnnouncementTypes.Normalize(request.Type);
        announcement.IsActive = request.IsActive;
        announcement.StartDate = AnnouncementPolicyHelper.NormalizeUtc(request.StartDate);
        announcement.EndDate = AnnouncementPolicyHelper.NormalizeUtc(request.EndDate);
        announcement.TargetAudience = AnnouncementAudiences.Normalize(request.TargetAudience);

        _repository.Update(announcement);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return AnnouncementPolicyHelper.MapToDto(announcement, canManage: true, tenantOverride: updatedTenant);
    }
}

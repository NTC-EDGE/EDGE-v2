using System;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Announcements.DTOs;

namespace EDGE.Application.Announcements.Commands.CreateAnnouncement;

public class CreateAnnouncementCommandHandler : IRequestHandler<CreateAnnouncementCommand, SystemAnnouncementDto>
{
    private readonly ISystemAnnouncementRepository _repository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;

    public CreateAnnouncementCommandHandler(
        ISystemAnnouncementRepository repository,
        ITenantRepository tenantRepository,
        ITenantContextService tenantContextService,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _tenantRepository = tenantRepository;
        _tenantContextService = tenantContextService;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
    }

    public async Task<SystemAnnouncementDto> Handle(CreateAnnouncementCommand request, CancellationToken cancellationToken)
    {
        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        var normalizedScope = AnnouncementScopes.Normalize(request.Scope, request.TenantId);
        Guid? resolvedTenantId = null;
        Tenant? resolvedTenant = null;

        if (isSuperAdmin)
        {
            if (string.Equals(normalizedScope, AnnouncementScopes.Regional, StringComparison.OrdinalIgnoreCase))
            {
                var candidateTenantId = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
                    ? request.TenantId.Value
                    : (_tenantContextService.TenantId ?? Guid.Empty);

                if (candidateTenantId == Guid.Empty)
                {
                    throw new ArgumentException("A target regional office (TenantId) is required for regional announcements.");
                }

                resolvedTenant = await _tenantRepository.GetByIdAsync(candidateTenantId, cancellationToken);
                if (resolvedTenant == null || !resolvedTenant.IsActive)
                {
                    throw new ArgumentException("The selected regional office (tenant) was not found or is inactive.");
                }

                resolvedTenantId = resolvedTenant.Id;
                normalizedScope = AnnouncementScopes.Regional;
            }
            else
            {
                normalizedScope = AnnouncementScopes.SystemWide;
                resolvedTenantId = null;
            }
        }
        else
        {
            // Non-SuperAdmin (Regional Admin / Regional Director) can NEVER create System-Wide announcements.
            if (string.Equals(request.Scope?.Trim(), AnnouncementScopes.SystemWide, StringComparison.OrdinalIgnoreCase) &&
                (!request.TenantId.HasValue || request.TenantId.Value == Guid.Empty))
            {
                throw new UnauthorizedAccessException("Only System Administrators can create system-wide announcements.");
            }

            var candidateTenantId = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
                ? request.TenantId.Value
                : (_tenantContextService.TenantId ?? Guid.Empty);

            if (candidateTenantId == Guid.Empty)
            {
                var activeTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                if (activeTenantIds.Count == 1)
                {
                    candidateTenantId = activeTenantIds[0];
                }
                else
                {
                    throw new UnauthorizedAccessException("Unable to determine your active regional office context.");
                }
            }

            await _tenantContextService.EnsureUserActiveMemberAsync(
                candidateTenantId,
                "You are only authorized to create announcements for your own regional office.",
                cancellationToken);

            resolvedTenant = await _tenantRepository.GetByIdAsync(candidateTenantId, cancellationToken);
            if (resolvedTenant == null || !resolvedTenant.IsActive)
            {
                throw new ArgumentException("Your regional office (tenant) was not found or is inactive.");
            }

            normalizedScope = AnnouncementScopes.Regional;
            resolvedTenantId = resolvedTenant.Id;
        }

        var announcement = new SystemAnnouncement
        {
            Title = request.Title.Trim(),
            Message = request.Message.Trim(),
            Type = AnnouncementTypes.Normalize(request.Type),
            IsActive = request.IsActive,
            StartDate = AnnouncementPolicyHelper.NormalizeUtc(request.StartDate),
            EndDate = AnnouncementPolicyHelper.NormalizeUtc(request.EndDate),
            TargetAudience = AnnouncementAudiences.Normalize(request.TargetAudience),
            Scope = normalizedScope,
            TenantId = resolvedTenantId,
            CreatedBy = _currentUserService.FullName ?? _currentUserService.Email ?? _currentUserService.UserId,
            CreatedBySystemAdmin = isSuperAdmin
        };

        await _repository.AddAsync(announcement, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return AnnouncementPolicyHelper.MapToDto(announcement, canManage: true, tenantOverride: resolvedTenant);
    }
}

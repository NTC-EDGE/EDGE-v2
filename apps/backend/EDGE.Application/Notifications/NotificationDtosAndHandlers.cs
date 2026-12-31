using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Notifications;

public sealed record UserNotificationDto(
    Guid Id,
    Guid UserId,
    Guid? TenantId,
    NotificationType Type,
    string TypeName,
    string SoundEvent,
    string Title,
    string Body,
    string? ActionUrl,
    bool IsRead,
    DateTimeOffset? ReadAt,
    string? ReferenceId,
    DateTime CreatedAt
)
{
    public static UserNotificationDto FromEntity(UserNotification n) => new(
        Id: n.Id,
        UserId: n.UserId,
        TenantId: n.TenantId,
        Type: n.Type,
        TypeName: n.Type.ToString(),
        SoundEvent: NotificationSoundEvents.FromNotificationType(n.Type),
        Title: n.Title,
        Body: n.Body,
        ActionUrl: n.ActionUrl,
        IsRead: n.IsRead,
        ReadAt: n.ReadAt,
        ReferenceId: n.ReferenceId,
        CreatedAt: n.CreatedAt
    );
}

public record GetMyNotificationsQuery(
    Guid? TenantId = null,
    bool? IsRead = null,
    NotificationType? Type = null,
    int? PageNumber = null,
    int? PageSize = null
) : IRequest<PaginatedApiResponse<UserNotificationDto>>;

public class GetMyNotificationsQueryValidator : AbstractValidator<GetMyNotificationsQuery>
{
    public GetMyNotificationsQueryValidator()
    {
        RuleFor(x => x.PageNumber)
            .GreaterThanOrEqualTo(1)
            .When(x => x.PageNumber.HasValue)
            .WithMessage("PageNumber must be at least 1.");

        RuleFor(x => x.PageSize)
            .InclusiveBetween(1, 100)
            .When(x => x.PageSize.HasValue)
            .WithMessage("PageSize must be between 1 and 100.");
    }
}

public class GetMyNotificationsQueryHandler
    : IRequestHandler<GetMyNotificationsQuery, PaginatedApiResponse<UserNotificationDto>>
{
    private readonly IUserNotificationRepository _notificationRepo;
    private readonly IUserRepository _userRepo;
    private readonly ICurrentUserService _currentUserService;

    public GetMyNotificationsQueryHandler(
        IUserNotificationRepository notificationRepo,
        IUserRepository userRepo,
        ICurrentUserService currentUserService)
    {
        _notificationRepo = notificationRepo;
        _userRepo = userRepo;
        _currentUserService = currentUserService;
    }

    public async Task<PaginatedApiResponse<UserNotificationDto>> Handle(
        GetMyNotificationsQuery request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepo.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        var pageSize = request.PageSize is > 0 ? Math.Min(request.PageSize.Value, 100) : 20;

        var (items, totalCount) = await _notificationRepo.GetPagedByUserIdAsync(
            userId: currentUser.Id,
            tenantId: request.TenantId,
            isRead: request.IsRead,
            type: request.Type,
            pageNumber: pageNumber,
            pageSize: pageSize,
            cancellationToken: cancellationToken);

        var dtos = items.Select(UserNotificationDto.FromEntity).ToList();
        return new PaginatedApiResponse<UserNotificationDto>(dtos, pageNumber, pageSize, totalCount);
    }
}

public record GetUnreadNotificationCountQuery(Guid? TenantId = null) : IRequest<ApiResponse<int>>;

public class GetUnreadNotificationCountQueryHandler
    : IRequestHandler<GetUnreadNotificationCountQuery, ApiResponse<int>>
{
    private readonly IUserNotificationRepository _notificationRepo;
    private readonly IUserRepository _userRepo;
    private readonly ICurrentUserService _currentUserService;

    public GetUnreadNotificationCountQueryHandler(
        IUserNotificationRepository notificationRepo,
        IUserRepository userRepo,
        ICurrentUserService currentUserService)
    {
        _notificationRepo = notificationRepo;
        _userRepo = userRepo;
        _currentUserService = currentUserService;
    }

    public async Task<ApiResponse<int>> Handle(
        GetUnreadNotificationCountQuery request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepo.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var count = await _notificationRepo.GetUnreadCountAsync(currentUser.Id, request.TenantId, cancellationToken);
        return ApiResponse<int>.Success(count);
    }
}

public record MarkNotificationReadCommand(Guid NotificationId) : IRequest<ApiResponse<bool>>;

public class MarkNotificationReadCommandValidator : AbstractValidator<MarkNotificationReadCommand>
{
    public MarkNotificationReadCommandValidator()
    {
        RuleFor(x => x.NotificationId).NotEmpty();
    }
}

public class MarkNotificationReadCommandHandler
    : IRequestHandler<MarkNotificationReadCommand, ApiResponse<bool>>
{
    private readonly IUserNotificationRepository _notificationRepo;
    private readonly IUserRepository _userRepo;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;

    public MarkNotificationReadCommandHandler(
        IUserNotificationRepository notificationRepo,
        IUserRepository userRepo,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork)
    {
        _notificationRepo = notificationRepo;
        _userRepo = userRepo;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<bool>> Handle(
        MarkNotificationReadCommand request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepo.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var marked = await _notificationRepo.MarkAsReadAsync(request.NotificationId, currentUser.Id, cancellationToken);
        if (!marked)
        {
            return ApiResponse<bool>.NotFound("Notification not found.");
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return ApiResponse<bool>.Success(true);
    }
}

public record MarkAllNotificationsReadCommand(Guid? TenantId = null) : IRequest<ApiResponse<int>>;

public class MarkAllNotificationsReadCommandHandler
    : IRequestHandler<MarkAllNotificationsReadCommand, ApiResponse<int>>
{
    private readonly IUserNotificationRepository _notificationRepo;
    private readonly IUserRepository _userRepo;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUnitOfWork _unitOfWork;

    public MarkAllNotificationsReadCommandHandler(
        IUserNotificationRepository notificationRepo,
        IUserRepository userRepo,
        ICurrentUserService currentUserService,
        IUnitOfWork unitOfWork)
    {
        _notificationRepo = notificationRepo;
        _userRepo = userRepo;
        _currentUserService = currentUserService;
        _unitOfWork = unitOfWork;
    }

    public async Task<ApiResponse<int>> Handle(
        MarkAllNotificationsReadCommand request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepo.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var updated = await _notificationRepo.MarkAllAsReadAsync(currentUser.Id, request.TenantId, cancellationToken);
        if (updated > 0)
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return ApiResponse<int>.Success(updated);
    }
}

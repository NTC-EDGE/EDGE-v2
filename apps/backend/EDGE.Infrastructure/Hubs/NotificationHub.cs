using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Hubs;

[Authorize]
public class NotificationHub : AuthenticatedHub<INotificationClient>
{
    public NotificationHub(IUserRepository userRepository)
        : base(userRepository)
    {
    }

    public override async Task OnConnectedAsync()
    {
        var resolvedUserId = await ResolveUserIdAsync();
        if (resolvedUserId.HasValue && resolvedUserId.Value != Guid.Empty)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{resolvedUserId.Value}");
        }

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var resolvedUserId = await ResolveUserIdAsync();
        if (resolvedUserId.HasValue && resolvedUserId.Value != Guid.Empty)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"user_{resolvedUserId.Value}");
        }

        await base.OnDisconnectedAsync(exception);
    }
}

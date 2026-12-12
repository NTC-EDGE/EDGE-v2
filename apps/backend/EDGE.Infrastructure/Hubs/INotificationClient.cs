using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Infrastructure.Hubs;

public interface INotificationClient
{
    Task ReceiveNotification(RealtimeNotificationPayload notification);
    Task UnreadCountUpdated(int unreadCount);
}

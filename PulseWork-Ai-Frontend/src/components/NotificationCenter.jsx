import { useEffect, useState } from "react";
import { apiRequest } from "@/data/api";
import { card, heading } from "@/theme";
import { useRealtime } from "@/context/useRealtime";

function NotificationCenter() {
  const { socket, connectionVersion, refreshUnreadCount } = useRealtime();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const fetchNotifications = async () => {
      try {
        const { notifications: results } = await apiRequest("/notifications");
        if (active) setNotifications(results);
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    const onNewNotification = (notification) => {
      setNotifications((current) => [
        notification,
        ...current.filter((item) => item.id !== notification.id),
      ].slice(0, 50));
    };
    fetchNotifications().then(() => {
      if (!active || !socket) return;
      socket.on("notification:new", onNewNotification);
      if (socket.connected) fetchNotifications();
    });
    return () => {
      active = false;
      socket?.off("notification:new", onNewNotification);
    };
  }, [socket, connectionVersion]);

  const markRead = async (id) => {
    setError("");
    try {
      const { notification } = await apiRequest(`/notifications/${id}/read`, { method: "PATCH", body: JSON.stringify({}) });
      setNotifications((current) => current.map((item) => item.id === id ? notification : item));
      await refreshUnreadCount();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section id="notifications" className={`${card} p-6`}>
      <h2 className={`mb-4 text-lg font-semibold ${heading}`}>Notifications</h2>
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      {loading ? <p className="text-sm text-mist/50">Loading notifications...</p> : notifications.length === 0 ? (
        <p className="text-sm text-mist/50">You are all caught up.</p>
      ) : (
        <ul className="space-y-3">
          {notifications.slice(0, 5).map((notification) => (
            <li key={notification.id} className={`rounded-xl border p-3 ${notification.readAt ? "border-mist/10" : "border-violet-400/40 bg-violet-500/5"}`}>
              <p className="text-sm">{notification.message}</p>
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-mist/40">
                <time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
                {!notification.readAt && (
                  <button type="button" onClick={() => markRead(notification.id)} className="text-mist/70 hover:text-mist">Mark read</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default NotificationCenter;

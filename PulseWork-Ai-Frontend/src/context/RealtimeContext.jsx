import { useCallback, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { apiRequest, getSession, getSocketUrl, refreshSession } from "@/data/api";
import { RealtimeContext } from "@/context/realtimeContext";

export function RealtimeProvider({ children }) {
  const [sessionToken, setSessionToken] = useState(() => getSession()?.token || "");
  const [socketState, setSocketState] = useState({ token: "", socket: null });
  const [connectionVersion, setConnectionVersion] = useState(0);
  const [unreadState, setUnreadState] = useState({ token: sessionToken, count: 0 });
  const [toast, setToast] = useState("");

  const refreshUnreadCount = useCallback(async () => {
    try {
      const { notifications } = await apiRequest("/notifications");
      setUnreadState({
        token: sessionToken,
        count: notifications.filter((notification) => !notification.readAt).length,
      });
    } catch (error) {
      if (error.message) console.error("Could not refresh notification count:", error.message);
    }
  }, [sessionToken]);

  useEffect(() => {
    const refreshSession = () => setSessionToken(getSession()?.token || "");
    window.addEventListener("pulsework:session-changed", refreshSession);
    window.addEventListener("storage", refreshSession);
    return () => {
      window.removeEventListener("pulsework:session-changed", refreshSession);
      window.removeEventListener("storage", refreshSession);
    };
  }, []);

  useEffect(() => {
    if (!sessionToken) {
      return undefined;
    }

    const instance = io(getSocketUrl(), {
      auth: { token: sessionToken },
      autoConnect: false,
      reconnection: true,
    });
    let refreshingSocket = false;
    instance.on("connect", () => {
      setSocketState({ token: sessionToken, socket: instance });
      setConnectionVersion((current) => current + 1);
    });
    instance.on("notification:new", (notification) => {
      setUnreadState((current) => ({
        token: sessionToken,
        count: (current.token === sessionToken ? current.count : 0) + (notification.readAt ? 0 : 1),
      }));
      if (notification.type === "task_assigned") {
        setToast(notification.message);
        window.setTimeout(() => setToast(""), 5000);
      }
    });
    instance.on("connect_error", async (error) => {
      if (error.data?.status !== 401 || refreshingSocket) return;
      refreshingSocket = true;
      try {
        const token = await refreshSession();
        if (token) {
          instance.auth = { token };
          instance.connect();
        } else {
          window.dispatchEvent(new Event("pulsework:session-expired"));
        }
      } catch (refreshError) {
        console.error("Could not refresh the socket session:", refreshError.message);
      } finally {
        refreshingSocket = false;
      }
    });
    instance.connect();
    return () => {
      instance.disconnect();
    };
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return undefined;
    const timer = window.setTimeout(() => refreshUnreadCount(), 0);
    return () => window.clearTimeout(timer);
  }, [sessionToken, connectionVersion, refreshUnreadCount]);

  const activeSocket = socketState.token === sessionToken ? socketState.socket : null;
  const value = useMemo(() => ({
    socket: activeSocket,
    connected: Boolean(activeSocket?.connected),
    connectionVersion,
    unreadCount: unreadState.token === sessionToken ? unreadState.count : 0,
    refreshUnreadCount,
  }), [sessionToken, activeSocket, connectionVersion, unreadState, refreshUnreadCount]);

  return (
    <RealtimeContext.Provider value={value}>
      {children}
      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-violet-300/30 bg-ink-deep px-4 py-3 text-sm text-mist shadow-xl">
          {toast}
        </div>
      )}
    </RealtimeContext.Provider>
  );
}

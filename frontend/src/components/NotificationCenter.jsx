import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { Api } from "../api/api";
import { useAuth } from "../contexts/AuthContext";
import "../styles/Notifications.css";

const POLL_INTERVAL_MS = 20000;
const TOAST_DURATION_MS = 6000;

const KIND_META = {
  appointment_booked: { icon: "📅", title: "New appointment", route: "/dashboard" },
  appointment_status: { icon: "🩺", title: "Appointment update", route: "/dashboard" },
  medikit_requested: { icon: "💊", title: "Medi-Kit requested", route: "/my-medi-kit" },
  medikit_provided: { icon: "📦", title: "Medi-Kit provided", route: "/my-medi-kit" },
};

function Toast({ notification, onOpen, onClose }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const timer = setTimeout(() => closeRef.current(), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notification.id]);

  const meta = KIND_META[notification.kind];
  return (
    <div className="notif-toast" role="alert" onClick={onOpen}>
      <span className="notif-icon" aria-hidden="true">
        {meta?.icon || "🔔"}
      </span>
      <div className="notif-toast-body">
        <strong>{meta?.title || "Notification"}</strong>
        <p>{notification.message}</p>
      </div>
      <button
        type="button"
        className="notif-toast-close"
        aria-label="Dismiss notification"
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        ×
      </button>
    </div>
  );
}

function NotificationList({ items, onOpen }) {
  return (
    <ul className="notif-list">
      {items.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            className={`notif-item${n.is_read ? "" : " unread"}`}
            onClick={() => onOpen(n)}
          >
            <span className="notif-icon" aria-hidden="true">
              {KIND_META[n.kind]?.icon || "🔔"}
            </span>
            <span className="notif-item-body">
              <span>{n.message}</span>
              <time dateTime={n.created_at}>{formatTime(n.created_at)}</time>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ReadHistory({ items, onOpen }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <button type="button" className="notif-history-toggle" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        Recent read notifications ({items.length})
      </button>
      {expanded && <NotificationList items={items} onOpen={onOpen} />}
    </>
  );
}

const notificationTime = new Intl.DateTimeFormat(undefined, {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

function formatTime(value) {
  return notificationTime.format(new Date(value));
}

export default function NotificationCenter({ onAppointmentsChanged }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id;
  const { pathname } = useLocation();
  const seenId = useRef(null);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("loading");
  const [readError, setReadError] = useState(false);
  const requestId = useRef(0);
  const wrapperRef = useRef(null);
  const unreadItems = items.filter((n) => !n.is_read);
  const readItems = items.filter((n) => n.is_read);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const id = ++requestId.current;
    let data;
    try {
      data = await Api.listNotifications();
    } catch {
      if (id === requestId.current) setStatus("failed");
      return;
    }
    if (id !== requestId.current) return;
    if (!Array.isArray(data?.notifications)) {
      setStatus("failed");
      return;
    }
    setStatus("ready");
    const list = data.notifications;
    const newestId = list.reduce((max, n) => Math.max(max, n.id), 0);
    setItems(list);
    setUnreadCount(data.unread_count || 0);

    const previous = seenId.current;
    seenId.current = newestId;
    if (previous !== null && newestId > previous) {
      if (list.some(n => n.id > previous && KIND_META[n.kind]?.route === "/dashboard")) {
        onAppointmentsChanged(newestId);
      }
      const fresh = list.filter(n => n.id > previous && !n.is_read);
      setToasts((prev) => [
        ...prev,
        ...fresh.filter((n) => !prev.some((t) => t.id === n.id)),
      ]);
    }
  }, [userId, onAppointmentsChanged]);

  useEffect(() => {
    if (!userId) return undefined;
    let timer;
    let disposed = false;
    let polling = false;
    async function poll() {
      clearTimeout(timer);
      if (disposed || polling || document.hidden || !navigator.onLine) return;
      polling = true;
      await refresh();
      polling = false;
      if (!disposed && !document.hidden && navigator.onLine) {
        timer = setTimeout(poll, POLL_INTERVAL_MS);
      }
    }

    poll();
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    window.addEventListener("offline", poll);
    return () => {
      disposed = true;
      requestId.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("offline", poll);
    };
  }, [userId, refresh]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKey = event => {
      if (event.key === "Escape") {
        setOpen(false);
        wrapperRef.current?.querySelector(".notif-bell")?.focus();
      }
    };
    document.addEventListener("pointerdown", handleClick);
    document.addEventListener("focusin", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleClick);
      document.removeEventListener("focusin", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const markRead = async (id) => {
    try {
      await Api.markNotificationRead(id);
      setReadError(false);
    } catch {
      setReadError(true);
    } finally {
      refresh();
    }
  };

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const openNotification = (n) => {
    if (!n.is_read) markRead(n.id);
    setOpen(false);
    dismissToast(n.id);
    const route = KIND_META[n.kind]?.route;
    if (route) navigate(route);
  };

  const markAllRead = async () => {
    try {
      await Api.markAllNotificationsRead();
      setReadError(false);
    } catch {
      setReadError(true);
    } finally {
      refresh();
    }
  };

  if (!userId) return null;

  return (
    <>
      <div className="notif-wrapper" ref={wrapperRef}>
        <button
          type="button"
          className="notif-bell"
          aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          🔔
          {unreadCount > 0 && (
            <span className="notif-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
          )}
        </button>

        {open && (
          <div className="notif-panel" role="dialog" aria-label="Notifications">
            <div className="notif-panel-header">
              <strong>Notifications</strong>
              {unreadCount > 0 && (
                <button type="button" className="notif-link-btn" onClick={markAllRead}>
                  Mark all read
                </button>
              )}
            </div>
            {readError && <p role="alert" className="notif-empty">Could not mark notifications as read.</p>}
            {status === "loading" && <p role="status" className="notif-empty">Loading notifications...</p>}
            {status === "failed" && (
              <p role="alert" className="notif-empty">
                Could not refresh notifications.{" "}
                <button type="button" className="notif-link-btn" onClick={refresh}>Retry</button>
              </p>
            )}
            {status === "ready" && unreadCount === 0 && (
              <p className="notif-empty" role="status">You're all caught up.</p>
            )}
            {unreadItems.length > 0 && (
              <NotificationList items={unreadItems} onOpen={openNotification} />
            )}
            {readItems.length > 0 && (
              <ReadHistory items={readItems} onOpen={openNotification} />
            )}
          </div>
        )}
      </div>

      {toasts.length > 0 &&
        createPortal(
          <div className="notif-toast-stack" aria-live="polite">
            {toasts.map((t) => (
              <Toast
                key={t.id}
                notification={t}
                onOpen={() => openNotification(t)}
                onClose={() => dismissToast(t.id)}
              />
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

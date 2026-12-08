import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  House,
  LogOut,
  PlusCircle,
  Search,
  Star,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getNotifications, getPlayer } from "../../services/badmintonApi";
import "./TopMenuBar.css";

// Side menu entries. Post a Game is only reachable from here and the
// dashboard, so the menu is the way to it from any other page.
const MENU = [
  { label: "Home", path: "/dashboard", Icon: House },
  { label: "Post a Game", path: "/post-game", Icon: PlusCircle },
  { label: "Find Games", path: "/find", Icon: Search },
  { label: "My Games", path: "/my-games", Icon: CalendarDays },
  { label: "Rankings", path: "/rankings", Icon: Star },
  { label: "Mini Leagues", path: "/leagues", Icon: Trophy },
  { label: "Notifications", path: "/notifications", Icon: Bell },
  { label: "My Profile", path: "/profile", Icon: UserRound },
];

function TopMenuBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the menu on navigation and on Escape.
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  const { user } = useAuth();
  const [initials, setInitials] = useState("?");
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let current = true;
    const fallback =
      user.user_metadata?.display_name || user.email?.split("@")[0] || "Player";
    const toInitials = (name) =>
      (name || "Player")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase();
    setInitials(toInitials(fallback));
    Promise.allSettled([getPlayer(user.id), getNotifications(user.id)]).then(
      ([player, notifications]) => {
        if (!current) return;
        if (player.status === "fulfilled" && player.value?.displayName) {
          setInitials(toInitials(player.value.displayName));
        }
        if (notifications.status === "fulfilled") {
          setUnreadCount(
            notifications.value.filter((item) => !item.isRead).length,
          );
        }
      },
    );
    return () => {
      current = false;
    };
  }, [user?.id, user?.email, user?.user_metadata?.display_name]);

  return (
    <header className="top-menu-bar">
      <button
        className="top-menu-icon-button"
        aria-label="Open menu"
        aria-expanded={menuOpen}
        type="button"
        onClick={() => setMenuOpen(true)}
      >
        <span className="hamburger-icon">
          <span></span>
          <span></span>
          <span></span>
        </span>
      </button>
      <div className="top-menu-actions">
        <button
          className="notification-button"
          aria-label="Notifications"
          type="button"
          onClick={() => navigate("/notifications")}
        >
          <svg viewBox="0 0 24 24" className="top-menu-svg" aria-hidden="true">
            <path
              d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M10 21h4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          {unreadCount > 0 && (
            <span className="notification-badge">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
        <button
          className="profile-avatar"
          aria-label="Open profile"
          type="button"
          onClick={() => navigate("/profile")}
        >
          {initials}
        </button>
      </div>
      {/* Portalled to <body>: the bar's transform would otherwise trap the
          fixed-position menu inside the 62px bar. */}
      {menuOpen &&
        createPortal(
          <div className="side-menu-layer">
            <button
              type="button"
              className="side-menu-backdrop"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
            />
            <nav className="side-menu" aria-label="Main menu">
              <div className="side-menu-head">
                <span>Badminton Social Connect</span>
                <button
                  type="button"
                  className="side-menu-close"
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                >
                  <X size={20} />
                </button>
              </div>
              {MENU.map(({ label, path, Icon }) => (
                <button
                  type="button"
                  key={path}
                  className={`side-menu-item${location.pathname === path ? " active" : ""}`}
                  onClick={() => navigate(path)}
                >
                  <Icon size={19} />
                  <span>{label}</span>
                </button>
              ))}
              <button
                type="button"
                className="side-menu-item side-menu-signout"
                onClick={() => navigate("/signout")}
              >
                <LogOut size={19} />
                <span>Sign Out</span>
              </button>
            </nav>
          </div>,
          document.body,
        )}
    </header>
  );
}

export default TopMenuBar;

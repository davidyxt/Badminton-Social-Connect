import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import "./Notice.css";

const ICONS = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
  warning: TriangleAlert,
};

// One message box for the whole app: an error, a success, a warning or a
// tip, with its icon. Errors are announced to screen readers straight away.
//   tone:   error (default) | success | info | warning
//   inset:  adds side margins, for pages whose content has no padding
//   reveal: scrolls the message into view when it appears or changes (use
//           for errors after pressing a button lower down the page)
//   icon:   a lucide icon to use instead of the tone's own
function Notice({
  tone = "error",
  icon,
  inset = false,
  reveal = false,
  className = "",
  children,
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (reveal && ref.current) {
      ref.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [reveal, children]);

  if (!children) return null;
  const Icon = icon || ICONS[tone] || Info;
  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      className={`notice notice--${tone}${inset ? " notice--inset" : ""}${className ? ` ${className}` : ""}`}
    >
      <Icon size={18} aria-hidden="true" />
      <div className="notice-text">{children}</div>
    </div>
  );
}

export default Notice;

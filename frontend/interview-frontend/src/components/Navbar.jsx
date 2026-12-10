import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useTheme } from "./ThemeProvider";

function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const role = localStorage.getItem("role") || "Guest";
  const admin = role === "admin";
  const logout = () => {
    ["token", "role", "candidateName", "lastAttemptId", "finalScore"].forEach((key) => localStorage.removeItem(key));
    navigate("/");
  };
  const links = [
    { to: "/dashboard", label: "Overview", icon: "⌂" },
    { to: "/interview", label: "Practice", icon: "↗" },
    ...(admin ? [{ to: "/admin", label: "Question bank", icon: "▤" }, { to: "/research", label: "Scoring runs", icon: "◷" }, { to: "/research/analysis", label: "Study analysis", icon: "▥" }] : []),
  ];

  return <>
    <aside className="side-rail">
      <Link to="/dashboard" className="brand-lockup" aria-label="AI Mock Interview home"><span className="brand-mark">AI</span><span className="brand-name">AI Mock Interview</span></Link>
      <nav className="rail-nav" aria-label="Main navigation">
        {links.map(({ to, label, icon }) => <NavLink key={to} to={to} end title={label} aria-label={label} className={({ isActive }) => `rail-link${isActive ? " active" : ""}`}><span className="rail-icon" aria-hidden="true">{icon}</span><span className="rail-text">{label}</span></NavLink>)}
      </nav>
      <div className="rail-bottom">
        <div className="profile-chip"><span className="avatar-mark">{(localStorage.getItem("candidateName") || "C").slice(0, 1).toUpperCase()}</span><span className="profile-name">{localStorage.getItem("candidateName") || "Candidate"}</span></div>
        <button className="rail-icon-button" onClick={toggleTheme} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`} title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}><span aria-hidden="true">{theme === "light" ? "☾" : "☼"}</span></button>
        <button className="rail-icon-button signout-button" onClick={logout} aria-label="Sign out" title="Sign out"><span aria-hidden="true">↪</span></button>
      </div>
    </aside>
    <header className="top-strip"><div className="breadcrumb">{links.find((item) => item.to === location.pathname)?.label || "Practice"}</div><div className="top-strip-meta"><span>{localStorage.getItem("candidateName") || "Candidate"}</span><span className="role-tag">{role}</span></div></header>
  </>;
}

export default Navbar;

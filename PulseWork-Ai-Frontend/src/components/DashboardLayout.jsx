import { NavLink, useNavigate } from "react-router-dom";
import { LayoutDashboard, PlusCircle, LogOut, Users, BriefcaseBusiness, Sparkles } from "lucide-react";
import { useState } from "react";
import Logo from "@/components/Logo";
import ProfilePhoto from "@/components/ProfilePhoto";
import { heading } from "@/theme";
import { apiRequest, clearSession, getSession } from "@/data/api";

const links = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/tasks", label: "New task", icon: PlusCircle },
  { to: "/ai/planner", label: "AI planner", icon: Sparkles },
];

// Highlight the page you are on
const linkClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
    isActive ? "bg-mist text-ink" : "text-mist/60 hover:bg-mist/10 hover:text-mist"
  }`;

// Sidebar + top bar shared by dashboard pages
function DashboardLayout({ title, subtitle, children }) {
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const session = getSession();
  const visibleLinks = session?.user?.role === "admin"
    ? [...links, { to: "/admin/employees", label: "Employees", icon: BriefcaseBusiness }, { to: "/admin/users", label: "Users", icon: Users }]
    : links;
  const logOut = async () => {
    setLogoutError("");
    setLoggingOut(true);
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      clearSession();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(error.message);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-ink text-mist">

      {/* SIDEBAR (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-mist/10 bg-ink-deep p-6 lg:flex">
        <Logo />
        <nav className="mt-10 flex-1 space-y-2">
          {visibleLinks.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={linkClass}><Icon size={18} /> {label}</NavLink>
          ))}
        </nav>
        <button type="button" onClick={logOut} disabled={loggingOut} className="flex items-center gap-3 rounded-xl px-4 py-3 text-sm text-mist/60 transition hover:bg-mist/10 hover:text-mist disabled:opacity-60">
          <LogOut size={18} /> {loggingOut ? "Logging out..." : "Log out"}
        </button>
      </aside>

      <div className="min-w-0 flex-1">
        {/* TOP BAR */}
        <header className="flex items-center justify-between gap-4 border-b border-mist/10 px-6 py-4">
          <div className="lg:hidden"><Logo /></div>
          <div className="hidden lg:block">
            <h1 className={`text-xl font-bold ${heading}`}>{title}</h1>
            {subtitle && <p className="text-sm text-mist/50">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-3">
            {/* phone navigation */}
            <nav className="flex gap-1 lg:hidden">
              {visibleLinks.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={to} aria-label={label} className={linkClass}><Icon size={18} /></NavLink>
              ))}
              <button type="button" aria-label="Log out" title="Log out" disabled={loggingOut} onClick={logOut}
                className="flex items-center justify-center rounded-xl px-3 py-3 text-mist/60 transition hover:bg-mist/10 hover:text-mist disabled:opacity-60">
                <LogOut size={18} />
              </button>
            </nav>
            <ProfilePhoto />
          </div>
        </header>

        {logoutError && <p role="alert" className="mx-6 mt-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{logoutError}</p>}

        <main className="p-6">
          <div className="mb-6 lg:hidden">
            <h1 className={`text-xl font-bold ${heading}`}>{title}</h1>
            {subtitle && <p className="text-sm text-mist/50">{subtitle}</p>}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
export default DashboardLayout;

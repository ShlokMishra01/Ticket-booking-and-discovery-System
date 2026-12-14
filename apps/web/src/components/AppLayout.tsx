import { useState } from "react";
import { CalendarDays, Compass, Map, Menu, Moon, PlusCircle, Sparkles, Sun, Ticket, UserRound, X } from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../state/auth-context.js";
import { TickoraGuideWidget } from "../features/guide/TickoraGuideWidget.js";

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const { session } = useAuth();
  const location = useLocation();
  const navClass = ({ isActive }: { isActive: boolean }) => isActive ? "active" : "";

  function toggleDark() {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle("dark-theme", next);
      return next;
    });
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" onClick={() => setMenuOpen(false)} aria-label="TICKORA home">
            <span className="brand-mark"><Ticket size={19} /></span>
            <span><span className="brand-word">TICKORA</span><span className="brand-caption">Find your next story</span></span>
          </Link>
          <button className="mobile-menu" type="button" aria-label={menuOpen ? "Close navigation" : "Open navigation"} onClick={() => setMenuOpen(!menuOpen)}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <nav className={`primary-nav ${menuOpen ? "open" : ""}`} aria-label="Main navigation">
            <NavLink to="/" end className={({ isActive }) => isActive && !location.search ? "active" : ""} onClick={() => setMenuOpen(false)}><Compass size={14} /> Discover</NavLink>
            <NavLink to="/find-fun" className={({ isActive }) => `find-fun-nav-btn ${isActive ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Sparkles size={14} /> Find Your Next Fun</NavLink>
            <NavLink to="/map" className={navClass} onClick={() => setMenuOpen(false)}><Map size={14} /> Explore Map</NavLink>
            <NavLink to="/?weekend=1" end className={({ isActive }) => isActive && location.search.includes("weekend=1") ? "active" : ""} onClick={() => setMenuOpen(false)}><CalendarDays size={14} /> This Weekend</NavLink>
            <NavLink to="/submit" className={navClass} onClick={() => setMenuOpen(false)}><PlusCircle size={14} /> Submit Event</NavLink>
            {session && <NavLink to="/my-tickets" className={navClass} onClick={() => setMenuOpen(false)}><Ticket size={14} /> My Tickets</NavLink>}
            {session && <NavLink to="/profile" className={navClass} onClick={() => setMenuOpen(false)}><UserRound size={14} /> Profile</NavLink>}
            {session?.user?.role === "ADMIN" && <NavLink to="/admin" className={navClass} onClick={() => setMenuOpen(false)}>Admin Studio</NavLink>}
            {!session && (
              <>
                <NavLink to="/login" className="mobile-only-nav" onClick={() => setMenuOpen(false)}>Sign in</NavLink>
                <NavLink to="/register" className="mobile-only-nav" onClick={() => setMenuOpen(false)}>Create account</NavLink>
              </>
            )}
          </nav>
          <div className="header-actions">
            <button type="button" className="icon-button" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleDark}>
              {dark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            {session ? (
              <Link className="avatar-button" to="/profile" aria-label="Open profile">{initials(session.user?.name)}</Link>
            ) : (
              <><Link className="button button-quiet button-compact" to="/login">Sign in</Link><Link className="button button-amber button-compact" to="/register">Create account</Link></>
            )}
          </div>
        </div>
      </header>
      <main className="main-content"><Outlet /></main>
      <footer className="footer">TICKORA · Discover what's happening around you</footer>
      <TickoraGuideWidget />
    </div>
  );
}

function initials(name?: string | null) {
  return (name || "U").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "U";
}

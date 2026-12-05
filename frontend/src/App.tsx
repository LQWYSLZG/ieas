/**
 * Suite_Shell — Top-level layout for the IE Suite.
 *
 * Uses a full-width layout with a sliding overlay sidebar panel
 * (hidden by default, slides in from the right edge via a small tab toggle).
 * Matches the original Streamlit app's visual design.
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { workspace } from "./platform/workspace/store";
import { Sidebar } from "./components/Sidebar";
import "./styles/theme.css";

export function SuiteShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
    setAnnouncement("Navigation collapsed");
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;

    function handleOutsideClick(event: MouseEvent) {
      const path = event.composedPath();
      if (path.some((element) => element === sidebarRef.current || element === sidebarToggleRef.current)) return;
      closeSidebar();
    }

    document.addEventListener("click", handleOutsideClick, true);
    return () => document.removeEventListener("click", handleOutsideClick, true);
  }, [sidebarOpen, closeSidebar]);

  useEffect(() => {
    function protectImports(event: BeforeUnloadEvent) {
      if (!workspace.list().length) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", protectImports);
    return () => window.removeEventListener("beforeunload", protectImports);
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      closeSidebar();
      sidebarToggleRef.current?.focus();
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [sidebarOpen, closeSidebar]);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      setAnnouncement(next ? "Navigation expanded" : "Navigation collapsed");
      return next;
    });
  }, []);

  const handleSkipNav = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement> | React.KeyboardEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      mainRef.current?.focus();
    },
    []
  );

  return (
    <div className="suite-shell">
      {/* Skip-navigation link */}
      <a
        href="#main-content"
        className="suite-skip-nav"
        onClick={handleSkipNav}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleSkipNav(e);
        }}
      >
        Skip to main content
      </a>

      {/* ARIA live region */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="suite-sr-only"
        role="status"
      >
        {announcement}
      </div>

      {/* Sidebar tab toggle — always visible on right edge */}
      <button
        className={`sidebar-tab ${sidebarOpen ? "sidebar-tab--open" : ""}`}
        ref={sidebarToggleRef}
        onClick={toggleSidebar}
        aria-expanded={sidebarOpen}
        aria-controls="suite-sidebar"
        aria-label={sidebarOpen ? "Close suite navigation" : "Open suite navigation"}
        type="button"
      >
        <span aria-hidden="true">☰</span>
      </button>

      {/* Sliding sidebar panel */}
      <nav
        ref={sidebarRef}
        id="suite-sidebar"
        className={`sidebar-panel ${sidebarOpen ? "sidebar-panel--open" : ""}`}
        aria-label="Suite navigation"
        aria-hidden={!sidebarOpen}
        {...(!sidebarOpen ? {inert:""} : {})}
      >
        <Sidebar onNavigate={closeSidebar} />
      </nav>

      {/* Main content — full width */}
      <main
        id="main-content"
        ref={mainRef}
        className="suite-main"
        tabIndex={-1}
      >
        <Outlet />
      </main>
    </div>
  );
}

export default SuiteShell;

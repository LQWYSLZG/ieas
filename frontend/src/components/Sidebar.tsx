/**
 * Sidebar — Navigation panel for the IE Suite.
 * Uses appRegistry for consistent naming across the app.
 */

import { NavLink, useLocation } from "react-router-dom";
import {
  appRegistry,
  getSortedRegistry,
} from "../config/appRegistry";
import { asset } from "../lib/asset";

import { DatabaseAvatar } from "./DatabaseAvatar";
import { CircuitBoard } from "./CircuitBoard";

export interface SidebarProps {
  onNavigate: () => void;
}

export function Sidebar({ onNavigate }: SidebarProps) {
  const location = useLocation();
  const sortedModules = getSortedRegistry(appRegistry);

  const activeModules = sortedModules.filter((m) => m.status === "active");
  const plannedModules = sortedModules.filter((m) => m.status === "planned");

  return (
    <>
      <CircuitBoard />
      {/* Suite icon — clickable, navigates to home */}
      <div className="sidebar-icon-home">
        <NavLink to="/" onClick={onNavigate}>
          <img
            src={asset("/icons/suite-gold.svg")}
            alt="IE Suite Home"
            className="sidebar-suite-icon"
          />
        </NavLink>
      </div>

      {/* Section: APP MENU */}
      <div className="sidebar-section-label">APP MENU</div>

      {activeModules.map((module) => (
        <NavLink
          key={module.id}
          to={module.routePath}
          className={`sidebar-nav-link ${
            location.pathname.startsWith(module.routePath)
              ? "sidebar-nav-link--current"
              : ""
          }`}
          onClick={onNavigate}
        >
          <img
            src={asset(module.icon)}
            alt=""
            className="sidebar-link-icon"
          />
          {module.displayName.replace(" Assistant", "")}
        </NavLink>
      ))}

      {plannedModules.length > 0 && (
        <>
          <div className="sidebar-section-label sidebar-planned-label">Coming Soon</div>
          {plannedModules.map(module => (
            <div className="sidebar-coming-item" key={module.id}>
              <img className="sidebar-link-icon" src={asset(module.icon)} alt="" />
              {module.displayName.replace(" Assistant", "")}
            </div>
          ))}
        </>
      )}

      <NavLink to="/database-management" className="database-launcher" aria-label="Database Management" onClick={onNavigate}>
        <DatabaseAvatar />
        <span aria-hidden="true" className="database-launcher-tooltip">Database Management</span>
      </NavLink>

      {/* Footer */}
      <div className="sidebar-footer">© 2026 FORGEYI</div>
    </>
  );
}

export default Sidebar;

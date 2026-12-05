import type { ReactNode } from "react";
import { CircuitBack } from "./AssistantHeader";
import { asset } from "../lib/asset";

type Props = {
  title: ReactNode;
  icon: ReactNode;
  label: string;
  menuOpen?: boolean;
  children?: ReactNode;
};

export function WorkspaceSidebar({ title, icon, label, menuOpen, children }: Props) {
  return (
    <aside className={`sc-app-nav${menuOpen ? " sc-app-nav-open" : ""}`} aria-label={label}>
      <CircuitBack />
      <div className="sc-sidebar-identity">{typeof icon === "string" ? <img src={asset(icon)} alt="" /> : icon}<span>{title}</span></div>
      {children}
    </aside>
  );
}

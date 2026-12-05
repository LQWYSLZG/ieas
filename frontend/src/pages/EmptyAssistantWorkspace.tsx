import { WorkspaceSidebar } from "../components/WorkspaceSidebar";
import { appRegistry } from "../config/appRegistry";
import "./inventory-assistant/workspace.css";

export default function EmptyAssistantWorkspace({ id }: { id: "production-assistant" | "quality-assistant" }) {
  const app = appRegistry.find(entry => entry.id === id)!;
  const title = app.displayName.replace(/ Assistant$/, "");
  return (
    <div className={`assistant-page sc-workspace sc-app-shell empty-assistant ${id}`}>
      <WorkspaceSidebar title={id === "quality-assistant" ? <>Quality<br />Control</> : title} icon={app.icon} label={`${title} workspace`} />
      <h1 className="suite-sr-only">{title}</h1>
    </div>
  );
}

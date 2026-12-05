import { ToolSettings, clearToolSettings } from "../../platform/workspace/tool-settings";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { WorkspaceSidebar } from "../../components/WorkspaceSidebar";
import { useWorkspaceDatasets, workspace } from "../../platform/workspace/store";
import { useSelectedLotDataset } from "./InventorySelection";
import DataManagement from "./DataManagement";
import { MaterialsLots } from "./MaterialsLots";
import { ToolIcon } from "../inventory-assistant/ToolIcon";
import FeasibilityStudio from "./FeasibilityStudio";
import MaterialRequirements from "./MaterialRequirements";
import { ScheduleBoard, CapacityBoard } from "./Board";
import BomLibrary from "./BomLibrary";
import BatchEditor from "./BatchEditor";
import ProductionProposal from "./ProductionProposal";
import { orderLink } from "./order-focus";
import { productionPlanId } from "./planning";
import "../inventory-assistant/workspace.css";
import "./production.css";

const icon = "/icons/production-assistant.svg";
const views = {
  data: ["Data Management", "Upload plans and lot balances and check for data issues."],
  "materials-lots": ["Material Lots", "Check usable lots, expiry dates and incoming receipts."],
  mps: ["Batch Schedule", "Schedule batches and check the materials each one needs."],
  bom: ["Bill of Materials", "Look up components, yield and scrap by product revision."],
  slots: ["Co-Packer Capacity", "Compare booked batches with available capacity by site and day."],
  mrp: ["Material Planning", "Match lots and receipts to batches and identify shortages."],
  feasibility: ["Recovery Scenarios", "Test how earlier receipts or moved batches change shortages."],
} as const;

const toolGroups = [
  { label: "Input", tools: ["data"] },
  { label: "Toolbox", tools: ["materials-lots", "bom", "mps", "slots", "mrp", "feasibility"] },
] as const;


export default function ProductionWorkspace() {
  const [params, setParams] = useSearchParams();
  const requirement = params.get("requirement");
  const requested = params.get("view") ?? "";
  const view = Object.prototype.hasOwnProperty.call(views, requested) ? requested as keyof typeof views : "data";
  const [title, caption] = views[view];
  const [menuOpen, setMenuOpen] = useState(false);
  const [saved, setSaved] = useState<{ id: string; version: number }>();
  const datasets = useWorkspaceDatasets();
  const lots = datasets.find(entry => entry.kind === "inventory-lots");
  const current = datasets.find(entry => entry.id === productionPlanId);
  const dataset = current && workspace.select("production", current);
  const planSource = view !== "data" && (view !== "materials-lots" || params.has("batch")) ? dataset : undefined;
  const selectedLots = useSelectedLotDataset();
  const lotSource = view === "materials-lots" ? lots : ["mrp", "feasibility"].includes(view) ? selectedLots : undefined;
  return (
    <div className="assistant-page sc-workspace sc-app-shell production-assistant production-workspace">
      <WorkspaceSidebar title={<>Production<br />Planning</>} icon={icon} label="Production Planning workspace" menuOpen={menuOpen}>
        <button type="button" className="sc-mobile-menu" aria-expanded={menuOpen}
          aria-controls="production-tools" onClick={() => setMenuOpen(!menuOpen)}>Tools menu</button>
        <nav id="production-tools" aria-label="Production Planning tools">
          {toolGroups.map(({ label, tools }) => (
            <div key={label} role="group" aria-label={label}>
              <div className="sc-nav-group" aria-hidden="true">{label.toUpperCase()}</div>
              {tools.map(key => (
                <Link key={key} to={`?view=${key}`}
                  className={key === view ? "sc-nav-active" : undefined}
                  aria-current={key === view ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                  <ToolIcon tool={key} />{views[key][0]}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </WorkspaceSidebar>
      <div className="sc-workspace-inner">
        <header className="sc-tool-header"><div>
          <h1><ToolIcon tool={view} />{title}</h1>
          <p>{caption}</p>
        </div></header>
        <ToolSettings app="production" sources={[planSource, lotSource]} scope={view}>
        {view === "data" && <><DataManagement onReset={() => { clearToolSettings("production"); setSaved(undefined); setMenuOpen(false); setParams({ view: "data" }, { replace: true }); }} />{requirement && dataset && <Link className="sc-empty-tool-action" to={"?view=mps&requirement="+encodeURIComponent(requirement)}>Continue Production Requirement</Link>}</>}
        {view === "materials-lots" && <MaterialsLots />}
        {view === "mps" && requirement && <ProductionProposal id={requirement} dataset={dataset} onSave={id => {
          setSaved({id, version:workspace.revision()}); setParams(new URLSearchParams(orderLink("mps", id)), { replace:true });
        }} />}
        {!dataset && !["data", "materials-lots"].includes(view) && <section className="sc-panel sc-empty-tool">
          <h2>Add Data To Get Started</h2><Link className="sc-empty-tool-action" to={requirement ? "?view=data&requirement="+encodeURIComponent(requirement) : "?view=data"}><ToolIcon tool="data" />Data Management</Link>
        </section>}
        {dataset && view === "feasibility" && <FeasibilityStudio plan={dataset} />}
        {dataset && view === "mrp" && <MaterialRequirements plan={dataset.data} />}
        {dataset && view === "mps" && <>

          {saved?.version === dataset.version && <p role="status">Saved {saved.id} in plan version {dataset.version}.</p>}
          <ScheduleBoard key={dataset.version} plan={dataset.data} actions={<BatchEditor key={dataset.version} dataset={dataset} onSave={id => setSaved({ id, version: workspace.revision() })} />} />
        </>}
        {dataset && view === "bom" && <BomLibrary key={dataset.version} plan={dataset.data} />}
        {dataset && view === "slots" && <CapacityBoard key={dataset.version} plan={dataset.data} />}
        </ToolSettings>
      </div>
    </div>
  );
}

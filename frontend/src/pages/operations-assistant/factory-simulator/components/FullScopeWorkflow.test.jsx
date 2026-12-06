/** Run the actual React workflow against the real optimizer when FORGEYI_E2E_* are supplied. */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request as httpRequest } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LayoutProvider, useLayout } from "../context/LayoutContext";
import FactorySimulatorPage from "./FactorySimulatorPage";

vi.mock("./SimulatorCanvas", () => ({ default: () => null }));

const api = process.env.FORGEYI_E2E_API;
const fixturePath = process.env.FORGEYI_E2E_FIXTURES;
const fixtures = fixturePath ? JSON.parse(readFileSync(fixturePath, "utf8")) : {};
const demandPath = process.env.FORGEYI_E2E_DEMAND;
const demandFixtures = demandPath ? JSON.parse(readFileSync(demandPath, "utf8")) : {};
const overlapCase = "three-line-overlap";
const overlapHighDemandCase = "three-line-overlap-at-1000";
const demandIds = Object.keys(demandFixtures);
if (demandFixtures[overlapCase]) demandIds.push(overlapHighDemandCase);
const demandCases = demandIds.map(id => [id, "Balance both"]);
const optimizationTimeout = 50_000;
const ids = ["A", "B", "C", "D", "E", "F", "G", "H", "I-round-robin", "I-priority", "J", "O"];
if (fixtures["fixed-shortfall"]) ids.push("fixed-shortfall");

function LoadExample({ layout }) {
  const { dispatch } = useLayout();
  return <button onClick={() => {
    dispatch({ type: "CLEAR" });
    dispatch({ type: "LOAD_LAYOUT", layout });
  }}>Load synthetic case</button>;
}

afterEach(() => vi.unstubAllGlobals());

describe.skipIf(!api || !fixturePath)("real simulator optimization workflow", () => {
  it.each([...ids.map(id => [id, "Balance both"]), ["L", "Balance both"], ["L", "Fewer operators"], ["L", "Fewer machines"], ...demandCases])(
    "%s with %s: simulate, review, discard, apply, and simulate again", async (id, focus) => {
      const highDemand = id === overlapHighDemandCase;
      const demandCase = demandFixtures[highDemand ? overlapCase : id];
      const fixedShortfall = id === "fixed-shortfall";
      const layout = demandCase?.layout ?? fixtures[id];
      const runs = [];
      const optimizations = [];
      vi.stubGlobal("fetch", async (url, init = {}) => {
        const path = new URL(url, "http://localhost").pathname;
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        // A seed used in screening makes the measured /run figures reproducible.
        const response = await new Promise((resolve, reject) => {
          const request = httpRequest(api + path, {
            method: init.method, headers: init.headers,
          }, reply => {
            const frames = [];
            reply.on("data", frame => frames.push(frame));
            reply.on("error", reject);
            reply.on("end", () => resolve(new Response(Buffer.concat(frames), {
              status: reply.statusCode, headers: { "content-type": "application/json" },
            })));
          });
          request.on("error", reject);
          request.end(body ? JSON.stringify({ ...body, config: { ...body.config, seed: 12345 } }) : undefined);
        });
        if (body && response.ok && path.endsWith("/optimize")) {
          optimizations.push({ request: body, result: await response.clone().json() });
        } else if (body && response.ok && path.endsWith("/run")) {
          runs.push({ request: body, result: await response.clone().json() });
        }
        return response;
      });

      render(<MemoryRouter initialEntries={["/simulator"]}>
        <LayoutProvider shared><LoadExample layout={layout} /></LayoutProvider>
        <Link to="/other">Leave simulator</Link>
        <Link to="/simulator">Return to simulator</Link>
        <Routes><Route path="/simulator" element={<FactorySimulatorPage />} />
          <Route path="/other" element={<p>Other workspace</p>} /></Routes>
      </MemoryRouter>);
      fireEvent.click(screen.getByRole("button", { name: "Load synthetic case" }));
      const [shifts, hours, breaks, demand] = screen.getAllByRole("spinbutton");
      const initialDemand = fixedShortfall ? "600" : id === "O" || demandCase ? "400" : "480";
      for (const [control, value] of [[shifts, "1"], [hours, "8"], [breaks, demandCase || fixedShortfall ? "30" : "0"], [demand, initialDemand]]) {
        fireEvent.change(control, { target: { value } });
      }

      async function run() {
        fireEvent.click(screen.getByRole("tab", { name: /Setup/i }));
        const button = screen.getByRole("button", { name: /Run Simulation/i });
        expect(button).toBeEnabled();
        fireEvent.click(button);
      }
      async function openOptimize() {
        await screen.findByRole("heading", { name: /^Results$/i });
        fireEvent.click(screen.getByRole("tab", { name: /Optimize/i }));
        fireEvent.click(await screen.findByRole("button", { name: /Expand recommendations and Auto-Optimize/i }));
        fireEvent.click(screen.getByRole("button", { name: "Get Started with Settings" }));
      }
      async function optimize() {
        fireEvent.click(screen.getByRole("button", { name: "Run Auto-Optimize" }));
        return screen.findByRole("button", { name: /^Apply$/ }, { timeout: optimizationTimeout });
      }

      await run();
      await waitFor(() => expect(runs).toHaveLength(1));
      const baseline = demandCase ? 2 : 1;
      if (demandCase) {
        expect(runs[0].request.config.target_throughput).toBeCloseTo(53.3333);
        fireEvent.click(screen.getByRole("tab", { name: /Setup/i }));
        const dailyTarget = highDemand ? 1000 : 600;
        fireEvent.change(screen.getAllByRole("spinbutton")[3], { target: { value: String(dailyTarget) } });
        await run();
        await waitFor(() => expect(runs).toHaveLength(baseline));
        expect(runs[1].request.config).toMatchObject({
          duration_seconds: 27000, target_throughput: dailyTarget / 7.5, takt_time: 27000 / dailyTarget,
        });
      }
      await openOptimize();
      fireEvent.click(screen.getByRole("button", { name: focus }));
      expect(screen.getByRole("button", { name: focus })).toHaveAttribute("aria-pressed", "true");
      if (id === "A") {
        const seal = screen.getByRole("row", { name: /Seal Filling/ });
        fireEvent.click(within(seal).getByRole("button", { name: "Free to move" }));
        fireEvent.change(within(seal).getByLabelText("Compatible destination for Seal"), { target: { value: "pack" } });
      }
      if (id === "L") {
        fireEvent.change(screen.getByLabelText(/Healthy utilization ceiling/i), { target: { value: "95" } });
      }
      if (id === "O") {
        fireEvent.click(screen.getByRole("checkbox", {name: /Set facility limits/i}));
        for (const [label, value] of [[/Max operators/i, "2"], [/Max machines/i, "2"], [/Per-station machine limit/i, "1"]]) {
          const limit = screen.getByRole("spinbutton", {name: label});
          fireEvent.change(limit, {target:{value}});
          fireEvent.blur(limit);
        }
      }
      if (demandCase) {
        if (demandCase.constraints.allow_add_machines === false) {
          fireEvent.click(screen.getByRole("checkbox", { name: /Allow adding machines/i }));
        }
        if (id === "rebalance") {
          const seal = screen.getByRole("row", { name: /Seal Prep/ });
          fireEvent.click(within(seal).getByRole("button", { name: "Free to move" }));
        fireEvent.change(within(seal).getByLabelText("Compatible destination for Seal"), { target: { value: "pack" } });
        }
        if ("machine_cap" in demandCase.constraints || "operator_cap" in demandCase.constraints) {
          fireEvent.click(screen.getByRole("checkbox", { name: /Set facility limits/i }));
          const caps = [
            [/Max operators/i, demandCase.constraints.operator_cap ?? 10],
            [/Max machines/i, demandCase.constraints.machine_cap ?? 10],
          ];
          for (const [label, value] of caps) {
            const limit = screen.getByRole("spinbutton", { name: label });
            fireEvent.change(limit, { target: { value: String(value) } });
            fireEvent.blur(limit);
          }
        }
      }

      function recordTrace() {
        const traceDir = process.env.FORGEYI_E2E_TRACE_DIR;
        if (!traceDir) return;
        mkdirSync(traceDir, { recursive: true });
        writeFileSync(join(traceDir, `${id}-${focus.replaceAll(" ", "-")}.json`),
          JSON.stringify({ id, focus, replaySeed: 12345, runs, optimizations }, null, 2));
      }

      if (highDemand) {
        fireEvent.click(screen.getByRole("button", { name: "Run Auto-Optimize" }));
        await screen.findByRole("heading", { name: "No improvement found" }, { timeout: optimizationTimeout });
        expect(screen.queryByRole("button", { name: /^Apply$/ })).toBeNull();
        expect(optimizations[0].result.proposed_layout).toBeNull();
        expect(optimizations[0].result.message).toContain("Lower-resource options increased WIP or lead time");
        expect(optimizations[0].result.demand_checks.every(row => row.attainment === "met")).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: /^Dismiss$/ }));
        fireEvent.click(screen.getByRole("button", { name: /Close expanded view/i }));
        await run();
        await waitFor(() => expect(runs).toHaveLength(baseline + 1));
        expect(runs[baseline].request).toEqual(runs[baseline - 1].request);
        recordTrace();
        return;
      }

      if (["prohibited", "operator_cap"].includes(id)) {
        fireEvent.click(screen.getByRole("button", { name: "Run Auto-Optimize" }));
        await screen.findByText(/Good Output At This Demand/i);
        expect(screen.queryByRole("button", { name: /^Apply$/ })).toBeNull();
        expect(optimizations[0].result.demand_checks[0].attainment).toBe("shortfall");
        recordTrace();
        return;
      }

      await optimize();
      const [{ request, result }] = optimizations;
      expect(result.paired_runs).toBe(3);
      expect(result.proposed_layout).toBeTruthy();
      expect(request.constraints).toMatchObject({
        operator_weight: focus === "Fewer operators" ? 3 : 1,
        machine_weight: focus === "Fewer machines" ? 3 : 1,
      });
      expect(screen.getByText(/Shared workforce: .*Screened on 3 paired runs/)).toBeVisible();
      expect(runs).toHaveLength(baseline);
      expect(request.layout.sources).toEqual(runs[baseline - 1].request.layout.sources);
      if (demandCase) {
        expect(request.config).toEqual({ ...runs[baseline - 1].request.config, seed: runs[baseline - 1].result.random_seed });
        expect(result.before_metrics.throughput).toBe(runs[baseline - 1].result.throughput);
        expect(screen.getByText(/Good Output At This Demand/i)).toBeVisible();
        const outcome = result.demand_checks[0].attainment;
        if (id === "machine_cap") expect(outcome).toBe("shortfall");
        else if (id !== "scrap") expect(outcome).toBe("met");
      }

      fireEvent.click(screen.getByRole("button", { name: /^Discard$/ }));
      fireEvent.click(screen.getByRole("button", { name: /Close expanded view/i }));
      await run();
      await waitFor(() => expect(runs).toHaveLength(baseline + 1));
      expect(runs[baseline].request).toEqual(runs[baseline - 1].request);

      await openOptimize();
      const apply = await optimize();
      fireEvent.click(apply);
      expect(await screen.findByText(/Changes applied to your layout/)).toBeVisible();
      if (id === "A" || id === "B") {
        fireEvent.click(screen.getByRole("link", {name:"Leave simulator"}));
        expect(screen.getByText("Other workspace")).toBeVisible();
        fireEvent.click(screen.getByRole("link", {name:"Return to simulator"}));
      }
      await run();
      await waitFor(() => expect(runs).toHaveLength(baseline + 2));
      const replay = runs[baseline + 1];
      const proposal = result.proposed_layout;
      expect(replay.request.layout.applied_operator_count).toBe(proposal.applied_operator_count);
      expect(replay.result.total_operators).toBe(proposal.applied_operator_count);
      expect(replay.request.layout.stations.map(s => s.num_machines)).toEqual(proposal.stations.map(s => s.num_machines));
      expect(replay.request.layout.connections).toEqual(runs[0].request.layout.connections);
      expect(replay.request.layout.stations.map(s => s.operations)).toEqual(proposal.stations.map(s => s.operations));
      expect(replay.request.layout.stations.map(s => s.line_operations ?? {})).toEqual(
        proposal.stations.map(s => s.line_operations ?? {}),
      );
      if (id === overlapCase) {
        expect(replay.request.layout.replay_seed).toBe(12345);
        const expectedSinks = Object.fromEntries(replay.request.layout.sinks.map(sink => [sink.line_id, sink.id]));
        for (const line of replay.result.lines) {
          expect(Object.keys(line.finished_by_sink)).toEqual([expectedSinks[line.line_id]]);
          expect(Object.values(line.finished_by_sink)[0]).toBe(line.finished_units);
        }
      }
      expect(replay.request.config.seed).toBe(optimizations.at(-1).result.after_metrics.random_seed);
      expect(replay.result.wip_total).toBe(optimizations.at(-1).result.after_metrics.wip_total);
      expect(replay.result.throughput).toBe(result.after_metrics.throughput);
      expect(replay.result.lines?.map(l => l.throughput)).toEqual(result.after_metrics.lines?.map(l => l.throughput));
      if (fixedShortfall) {
        expect(runs.every(({ request }) => request.config.target_throughput === 80)).toBe(true);
        expect(replay.result.throughput).toBe(runs[0].result.throughput);
        expect(result.demand_checks[0]).toMatchObject({ attainment: "shortfall", max_shortfall_units_per_hour: 20 });
        expect(replay.result.total_operators).toBe(1);
        expect(replay.request.layout.stations[0].num_machines).toBe(1);
      }
      recordTrace();
      console.log(id, focus, runs[0].result.throughput, "→", replay.result.throughput,
        "P", runs[0].result.total_operators, "→", replay.result.total_operators,
        "slots", layout.stations.map(s => s.num_machines), "→", proposal.stations.map(s => s.num_machines), result.status);
    }, 115_000,
  );
});

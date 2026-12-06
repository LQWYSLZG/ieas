import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import sample from "../../../../../../docs/optimization-study/samples/serial-canning.json";
import captured from "../../../../../../docs/optimization-study/serial-review-response.json";
import type { Layout, OptimizeConstraints, OptimizeResponse } from "../types";
import { OptimizeReviewPanel } from "./OptimizeReviewPanel";
import { LayoutProvider } from "../context/LayoutContext";
import { ConstraintsForm } from "./ConstraintsForm";
import { parseLayout } from "../utils/layoutSerializer";

const original = parseLayout(JSON.stringify(sample)) as Layout;
const actualResponse = { ...captured, verification: "serial_milp" } as unknown as OptimizeResponse;

function review(patch: Partial<OptimizeResponse> = {}) {
  const onApply = vi.fn(), onDiscard = vi.fn();
  render(<LayoutProvider><OptimizeReviewPanel currentLayout={original} response={{ ...actualResponse, ...patch }}
    onApply={onApply} onDiscard={onDiscard} /></LayoutProvider>);
  return { onApply, onDiscard };
}

describe("automated serial line review", () => {
  it("keeps the three original locks on the other tasks when Seal is freed, and lets the user enter a cap below the current machine count", () => {
    const changes = vi.fn<(next: OptimizeConstraints) => void>();
    render(<LayoutProvider><ConstraintsForm layout={original} onChange={changes} /></LayoutProvider>);
    const seal = screen.getByRole("row", {name: /Seal Filling/});
    fireEvent.click(within(seal).getByRole("button", { name: "Free to move" }));
    expect(changes.mock.calls.slice(-1)[0]?.[0].locks.map(lock => lock.operation)).toEqual(["fill 0","fill 1","pack 0"]);
    fireEvent.click(screen.getByRole("checkbox", {name: /set facility limits/i}));
    const limit = screen.getByRole("spinbutton", {name: /max machines/i});
    fireEvent.change(limit, {target:{value:"2"}});
    fireEvent.blur(limit);
    expect(changes.mock.calls.slice(-1)[0]?.[0].machine_cap).toBe(2);
  });

  it("reviews an actual service response and leaves the proposal pending until the chosen action", () => {
    const { onApply, onDiscard } = review();
    expect(screen.getByText(/MILP planned physical machines: 3 to 2/i)).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:/^discard/i}));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("shows the missing bound for a verified time-limited incumbent and delegates Apply", () => {
    const { onApply } = review({status:"feasible_timeout", optimality_gap_pct:null});
    expect(screen.getByText(/gap (unavailable|unknown)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:/^apply/i}));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it.each<Partial<OptimizeResponse>>([
    {status:"no_feasible_timeout", proposed_layout:null},
    {status:"validation_failed", proposed_layout:null},
    {proposed_layout:null},
    {after_metrics:null}
  ])("withholds Apply for incomplete or unverified responses", patch => {
    review(patch);
    expect(screen.queryByRole("button", {name:/^apply/i})).toBeNull();
    expect(screen.getByRole("button", {name:/dismiss/i})).toBeInTheDocument();
  });
});

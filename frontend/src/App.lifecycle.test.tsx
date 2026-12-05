import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuiteShell } from "./App";
import { workspace } from "./platform/workspace/store";

beforeEach(() => vi.stubGlobal("matchMedia", () => ({
  matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
})));
afterEach(() => { cleanup(); workspace.clear(); vi.unstubAllGlobals(); });

describe("suite safeguards", () => {
  it("protects imported session data on reload and releases the warning after Clear All", () => {
    render(<MemoryRouter><SuiteShell /></MemoryRouter>);
    workspace.publish("test", "manufacturing", "Test", { sourceFiles: [new File(["synthetic"], "test.csv")] });
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    workspace.clear();
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("closes the drawer with Escape and restores focus to the toggle", () => {
    render(<MemoryRouter><SuiteShell /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Open suite navigation" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Open suite navigation" })).toHaveFocus();
    expect(document.getElementById("suite-sidebar")).toHaveAttribute("aria-hidden", "true");
  });
});

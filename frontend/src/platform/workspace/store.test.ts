import { afterEach, describe, expect, it } from "vitest";
import { createWorkspaceStore, workspace } from "./store";
import { emptyData, exitSharedPractice, getSharedData, setSharedData, setSharedScope } from "../../pages/inventory-assistant/shared-data";

const inventory = {
  ...emptyData,
  names: "demand.csv",
  sales: [{ item: "Bolt", qty: 5, day: null, invoice: "", customer: "", location: "North", price: null, value: null }],
};

afterEach(() => workspace.clear());

describe("suite dataset lifecycle", () => {
  it("requires an explicit current version, freezes input snapshots, and isolates stores", () => {
    const store = createWorkspaceStore();
    const independent = createWorkspaceStore();
    const input = { ...inventory, sales: inventory.sales.map(row => ({ ...row })) };
    store.publish("demand", "inventory", input.names, input);
    const first = store.list()[0];
    input.sales[0].qty = 22;

    expect(independent.list()).toEqual([]);
    expect(store.select("inventory", first)?.data.sales[0].qty).toBe(5);
    expect(Object.isFrozen(store.select("inventory", first)?.data.sales[0])).toBe(true);
    expect(store.select("inventory", { id: "other", version: first.version })).toBeUndefined();

    store.publish(first.id, "inventory", input.names, input);
    expect(store.select("inventory", first)).toBeUndefined();
    const second = store.list()[0];
    expect(store.select("inventory", second)?.data.sales[0].qty).toBe(22);

    store.remove(second.id);
    expect(store.select("inventory", second)).toBeUndefined();
    store.publish(first.id, "inventory", input.names, input);
    store.clear();
    expect(store.list()).toEqual([]);
  });

  it("keeps practice data and scope local and clears them via the suite", () => {
    setSharedData(inventory);
    setSharedScope("North");
    const baseline = getSharedData();
    const original = workspace.list()[0];
    const practice = { ...emptyData, names: "synthetic.csv", practice: { previous: baseline.data, scope: baseline.scope } };
    setSharedData(practice);
    expect(getSharedData().data.names).toBe("synthetic.csv");
    expect(workspace.list()).toEqual([original]);

    exitSharedPractice();
    expect(getSharedData()).toEqual(baseline);
    expect(workspace.list()[0]).toBe(original);

    setSharedData(practice);
    workspace.clear();
    expect(getSharedData().data).toBe(emptyData);
    expect(getSharedData().scope).toBe("All locations");
  });

  it("clears a practice-only view when the registry is already empty", () => {
    setSharedData({ ...inventory, practice: { previous: emptyData, scope: "All locations" } });
    expect(workspace.list()).toHaveLength(0);
    workspace.clear();
    expect(getSharedData().data).toBe(emptyData);
  });
});

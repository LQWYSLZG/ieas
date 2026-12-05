type Mode = { id: string; name: string };
type Tool = Mode & { group: string; description: string; modes?: Mode[] };

export const workspaceViews: Tool[] = [
  { id: "data", name: "Data Management", group: "INPUT", description: "Upload demand and stock files and check for data issues." },
  {
    id: "inventory-demand", name: "Demand Analysis", group: "TOOLBOX",
    description: "Rank items by demand and forecast their sales.",
    modes: [{ id: "inventory-demand", name: "ABC/XYZ Classification" }, { id: "forecast", name: "Demand Forecasting" }],
  },
  { id: "overview", name: "Stock Shortages", group: "TOOLBOX", description: "Find stock shortages and decide what to buy or make." },
  {
    id: "replenishment", name: "Replenishment", group: "TOOLBOX",
    description: "Review planned orders, stockout timing and safety-stock policy.",
  },
  {
    id: "customers", name: "Customer Analysis", group: "TOOLBOX",
    description: "Identify key buyers and accounts past their usual order interval.",
  },
];

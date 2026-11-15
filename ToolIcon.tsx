import { catalog } from "./catalog";

const icons: Record<string, string> = {
  ...Object.fromEntries(catalog.map(({ id, path }) => [id, path])),
  data: "M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 16V4m-4 4 4-4 4 4",
  overview: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z",
  forecast: "M3 4v16h18M6 15l4-4 3 2M15 10l2-3m2-2 2-2",
  portfolio: "M12 3 4 6v6c0 4 3 7 8 9 5-2 8-5 8-9V6l-8-3zM9 12l2 2 4-4",
  "customer-patterns": "M5 8l7 4 7-7M12 12l5 6M12 12l-7 6M5 8h.01M19 5h.01M17 18h.01M5 18h.01",
};

export function ToolIcon({ tool }: { tool: string }) {
  return (
    <svg className="sc-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[tool]} />
      {tool === "customer-patterns" && (
        <path d="M3 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0m14-3a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-2 13a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0" fill="#1a221d" />
      )}
    </svg>
  );
}

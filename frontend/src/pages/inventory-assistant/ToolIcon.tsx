import { catalog } from "./catalog";

const icons: Record<string, string> = {
  reset: "M20 4v5h-5 M19.6 9A8 8 0 0 0 5 7 M4 20v-5h5 M4.4 15A8 8 0 0 0 19 17",
  check: "M5 12l4 4L19 6",
  ...Object.fromEntries(catalog.map(({ id, path }) => [id, path])),
  // Use separate subpaths at each junction so strokes meet cleanly at sidebar size.
  data: "M12 15V3 M8 7l4-4 4 4 M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
  "materials-lots": "M12 3 3 8v8l9 5 9-5V8z M3 8l9 5 9-5 M12 13v8 M7.5 5.5l9 5",
  bom: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4",
  mrp: "M4 3h16v18H4z M8 8h8 M8 12h8 M8 16h3 M14 16l1.5 1.5L18 15",
  mps: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h2 M14 14h2 M8 17h2 M14 17h2",
  slots: "M4 4h16v16H4z M4 9h16 M9 9v11 M9 14h11 M13 17h3",
  feasibility: "M3 4v16h18 M7 16l4-5 4 2 5-6 M16 7h4v4",
  "factory-simulator": "M3 21V11l6 3v-3l6 3V4h4l2 17z M7 17h2 M12 17h2 M17 17h1",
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

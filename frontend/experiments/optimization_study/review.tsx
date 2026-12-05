// Review entry only. The same reducer and application entry handle every user action.
import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { LayoutProvider, useLayout } from "../../src/pages/operations-assistant/factory-simulator/context/LayoutContext";
import { parseLayout } from "../../src/pages/operations-assistant/factory-simulator/utils/layoutSerializer";
import fixture from "../../../docs/optimization-study/samples/serial-canning.json";

function LoadReviewCase() {
  const { dispatch } = useLayout();
  useEffect(() => {
    const parsed = parseLayout(JSON.stringify(fixture));
    if ("error" in parsed) throw new Error(parsed.error);
    dispatch({ type: "LOAD_LAYOUT", layout: parsed });
    window.history.replaceState(null, "", "/operations-assistant/factory-simulator");
    void import("../../src/main");
  }, []);
  return null;
}
createRoot(document.createElement("div")).render(<LayoutProvider shared><LoadReviewCase /></LayoutProvider>);

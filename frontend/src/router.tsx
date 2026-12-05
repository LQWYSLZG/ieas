/**
 * Router Configuration
 *
 * Generates routes dynamically from the App_Registry.
 * - Only "active" modules get navigable routes (planned modules are excluded)
 * - Each active module is lazy-loaded with React.lazy() and wrapped in Suspense + ErrorBoundary
 * - Root path `/` maps to the LandingPage
 * - Unmatched paths fall through to NotFoundPage
 */

import { createBrowserRouter, Navigate, RouteObject } from "react-router-dom";
import { appRegistry } from "./config/appRegistry";
import { SuiteShell } from "./App";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { lazy, Suspense } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoadingSpinner } from "./components/LoadingSpinner";

const EmptyAssistantWorkspace = lazy(() => import("./pages/EmptyAssistantWorkspace"));
const DatasetManager = lazy(() => import("./pages/DatasetManager"));

const SupplyWorkspace = lazy(() => import("./pages/inventory-assistant/Workspace"));

const LazyFactorySimulator = lazy(
  () =>
    import(
      "./pages/operations-assistant/factory-simulator/components/FactorySimulatorPage"
    )
);

// Build time known map of active module id to its lazy loaded component.
// Each value uses a STATIC import() literal so Vite can bundle the module as a
// real lazy chunk and rewrite its URL for the deployed base (e.g. "/ieas/").
// A runtime string import (the previous @vite-ignore approach) was NOT bundled
// or base rewritten, so the browser requested a missing path in production.
// To add a future active module: add one line here mapping its id to the same
// static import() pattern, then set the registry entry status to "active".
const moduleComponents: Record<string, React.ComponentType> = {
  "inventory-assistant": lazy(() => import("./pages/inventory-assistant/index")),
  "production-assistant": lazy(() => import("./pages/production-assistant/ProductionWorkspace")),
  "quality-assistant": () => <EmptyAssistantWorkspace id="quality-assistant" />,
};

const appRoutes: RouteObject[] = appRegistry
  .filter((app) => app.status === "active" && app.id in moduleComponents)
  .map((app) => {
    const LazyComponent = moduleComponents[app.id];
    return {
      path: app.routePath,
      element: (
        <ErrorBoundary>
          <Suspense fallback={<LoadingSpinner />}>
            <LazyComponent />
          </Suspense>
        </ErrorBoundary>
      ),
    };
  });

// Derive the router basename from Vite's BASE_URL so routes resolve under the
// deployed subpath. In dev, BASE_URL is "/", so basename becomes "" and we pass
// "/". In prod, BASE_URL is "/ieas/", so basename becomes "/ieas". This keeps
// both dev and the GitHub Pages project-page deploy working.
const basename = import.meta.env.BASE_URL.replace(/\/$/, "");

export const router = createBrowserRouter(
  [
    {
      element: <SuiteShell />,
      children: [
        { index: true, element: <LandingPage /> },
        ...appRoutes,
        { path: "/shared-datasets", element: <Navigate to="/database-management" replace /> },
        { path: "/database-management", element: <ErrorBoundary><Suspense fallback={<LoadingSpinner />}><DatasetManager /></Suspense></ErrorBoundary> },
        { path: "/inventory-assistant/materials-lots", element: <Navigate to="/production-assistant?view=materials-lots" replace /> },
        { path: "/inventory-assistant/:workspace", element: <ErrorBoundary><Suspense fallback={<LoadingSpinner />}><SupplyWorkspace /></Suspense></ErrorBoundary> },
        {
          path: "/operations-assistant/:tool?",
          element: (
            <ErrorBoundary>
              <Suspense fallback={<LoadingSpinner />}>
                <LazyFactorySimulator />
              </Suspense>
            </ErrorBoundary>
          ),
        },
        { path: "*", element: <NotFoundPage /> },
      ],
    },
  ],
  { basename: basename || "/" }
);

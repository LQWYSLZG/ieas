import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode, type SetStateAction } from "react";
import { workspace } from "./store";

type App = "inventory" | "production" | "manufacturing" | "database";
type Cell<T> = ReturnType<typeof cell<T>>;

function cell<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    write(update: SetStateAction<T>) {
      const next = typeof update === "function" ? (update as (previous: T) => T)(value) : update;
      if (Object.is(value, next)) return;
      value = next;
      listeners.forEach(listener => listener());
    },
  };
}

class Settings {
  readonly values = new Map<string, unknown>();
  readonly sources = new WeakMap<object, Settings>();
  forSource(source: object) {
    let nested = this.sources.get(source);
    if (!nested) { nested = new Settings(); this.sources.set(source, nested); }
    return nested;
  }
}

const apps = {
  inventory: cell(new Settings()), production: cell(new Settings()),
  manufacturing: cell(new Settings()), database: cell(new Settings()),
};
export function clearToolSettings(app: App) { apps[app].write(new Settings()); }
workspace.subscribe(event => {
  if (event === "clear") for (const app of Object.keys(apps) as App[]) clearToolSettings(app);
});

const Context = createContext<{ settings: Settings; scope: string } | null>(null);

// Immutable dataset objects own their settings. Replacing one cannot reuse its
// old options, and removal lets the browser collect them with the data.
export function ToolSettings({ app, sources = [], scope = "", children }: {
  app: App; sources?: readonly (object | undefined)[]; scope?: string; children: ReactNode;
}) {
  const bank = apps[app];
  const root = useSyncExternalStore(bank.subscribe, bank.read, bank.read);
  const settings = sources.reduce<Settings>((s, source) => source ? s.forSource(source) : s, root);
  const context = useMemo(() => ({ settings, scope }), [settings, scope]);
  return <Context.Provider value={context}>{children}</Context.Provider>;
}

export function useToolSetting<T>(key: string | readonly unknown[], initial: T | (() => T), source?: object): [T, (update: SetStateAction<T>) => void] {
  const context = useContext(Context);
  const fullKey = JSON.stringify([context?.scope, key]);
  const settings = source ? context?.settings.forSource(source) : context?.settings;
  const field = useMemo(() => {
    const existing = settings?.values.get(fullKey) as Cell<T> | undefined;
    if (existing) return existing;
    const created = cell(typeof initial === "function" ? (initial as () => T)() : initial);
    settings?.values.set(fullKey, created);
    return created;
    // Like useState, evaluate the initializer only when opening a new field.
  }, [settings, fullKey, source]);
  return [useSyncExternalStore(field.subscribe, field.read, field.read), field.write];
}

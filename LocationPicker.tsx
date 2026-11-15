import { useId, useRef, useState } from "react";
import type { FocusEvent, MouseEvent } from "react";

export function LocationPicker({ locations, value, onChange }: {
  locations: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [tooltip, setTooltip] = useState<{ label: string; top: number }>();
  const label = (location: string) => location === "All locations" ? "All Locations" : location;

  function close() {
    setOpen(false);
    setTooltip(undefined);
  }

  function showFullName(event: FocusEvent<HTMLButtonElement> | MouseEvent<HTMLButtonElement>, name: string) {
    const text = event.currentTarget.querySelector(".sc-location-label");
    if (!root.current || !text || text.scrollWidth <= text.clientWidth) {
      setTooltip(undefined);
      return;
    }
    const top = event.currentTarget.getBoundingClientRect().bottom - root.current.getBoundingClientRect().top + 6;
    setTooltip({ label: name, top });
  }

  return (
    <div ref={root} className="sc-location-control"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          trigger.current?.focus();
          close();
        }
      }}>
      <button ref={trigger} type="button" className="sc-location-trigger"
        aria-label={`Location: ${label(value)}`} aria-expanded={open} aria-controls={menuId}
        onClick={() => { setTooltip(undefined); setOpen(!open); }}
        onMouseEnter={(event) => showFullName(event, label(value))}
        onMouseLeave={() => setTooltip(undefined)}
        onFocus={(event) => showFullName(event, label(value))}>
        <span className="sc-location-label">{label(value)}</span>
        <span className="sc-location-chevron" aria-hidden="true" />
      </button>
      <ul className="sc-location-menu" id={menuId} hidden={!open} onScroll={() => setTooltip(undefined)}>
        {["All locations", ...locations.filter((location) => location !== "All locations")].map((location) => (
          <li key={location}>
            <button type="button" aria-pressed={value === location}
              onClick={() => {
                onChange(location);
                trigger.current?.focus();
                close();
              }}
              onMouseEnter={(event) => showFullName(event, label(location))}
              onMouseLeave={() => setTooltip(undefined)}
              onFocus={(event) => showFullName(event, label(location))}>
              <span className="sc-location-label">{label(location)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tooltip && <span aria-hidden="true" className="sc-location-tooltip" style={{ top: tooltip.top }}>{tooltip.label}</span>}
    </div>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import { asset } from "../lib/asset";
import { ToolIcon } from "../pages/inventory-assistant/ToolIcon";

type Props = { app: string; icon: string; impact: string; onReset: () => void };

export function DataReset({ app, icon, impact, onReset }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState(false);
  const title = useId();
  const description = useId();

  useEffect(() => {
    if (!confirming || !dialog.current) return;
    if (dialog.current.showModal) dialog.current.showModal();
    else dialog.current.setAttribute("open", "");
    cancel.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(false), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function dismiss() {
    dialog.current?.close?.();
    setConfirming(false);
    trigger.current?.focus();
  }

  return <>
    <span className="sc-reset-control" data-tooltip="Reset App And Clear Data">
      <button ref={trigger} type="button" className="sc-help-toggle sc-reset-button" aria-haspopup="dialog"
        aria-label={'Reset ' + app} onClick={() => { setNotice(false); setConfirming(true); }}>
        <ToolIcon tool="reset" />
      </button>
    </span>
    {confirming && <dialog ref={dialog} className="sc-reset-dialog" aria-labelledby={title}
      aria-describedby={description} onCancel={event => { event.preventDefault(); dismiss(); }}>
      <h2 id={title}><ToolIcon tool="reset" />Reset {app}?</h2>
      <p id={description}>{impact}</p>
      <div className="sc-reset-actions">
        <button type="button" ref={cancel} onClick={dismiss}>Cancel</button>
        <button type="button" className="sc-confirm-reset" onClick={() => {
          onReset(); dismiss(); setNotice(true);
        }}>Reset App</button>
      </div>
    </dialog>}
    {notice && <div className="sc-reset-toast" role="status">
      <img src={asset(icon)} alt="" /><strong>{app} has been reset successfully!</strong>
    </div>}
  </>;
}

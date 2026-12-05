import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import type {Row} from "./workbook";
import "./worksheet.css";

export function SheetDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  const id=useId();
  useEffect(()=>{
    const dialog=ref.current!;
    const trigger=document.activeElement;
    if(dialog.showModal) dialog.showModal(); else dialog.setAttribute("open","");
    return ()=>{dialog.close?.();if(trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();};
  },[]);
  return <dialog ref={ref} className="iw-dialog" aria-labelledby={id}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
    <div><div className="iw-dialog-head"><h2 id={id}>{title}</h2><button type="button" onClick={close}>Close</button></div>
    <div className="iw-dialog-body">{children}</div></div>
  </dialog>;
}
export function DetailButton({title,label=title,children}:{title:string;label?:string;children:ReactNode}) {
  const [open,setOpen]=useState(false);
  return <><button type="button" className="iw-secondary" aria-haspopup="dialog" onClick={()=>setOpen(true)}>{label}</button>
    {open&&<SheetDialog title={title} close={()=>setOpen(false)}>{children}</SheetDialog>}</>;
}
export function Measures({values}:{values:Row}) {
  return <dl className="iw-measures">{Object.entries(values).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{typeof value==="number"?value.toLocaleString():value??"—"}</dd></div>)}</dl>;
}
export function RecordFields({row}:{row:Row}) {
  return <dl className="iw-record">{Object.entries(row).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{typeof value==="number"?value.toLocaleString(undefined,{maximumFractionDigits:3}):value??"—"}</dd></div>)}</dl>;
}

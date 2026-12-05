import { useEffect, useRef, useState } from 'react';
import { asset } from '../../lib/asset';
export function useEngine<T>(dependency: unknown) {
  const worker=useRef<Worker|null>(null), timer=useRef<ReturnType<typeof setTimeout>>();
  const [result,setResult]=useState<T|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const stop=()=>{worker.current?.terminate();worker.current=null;clearTimeout(timer.current);};
  useEffect(()=>{stop();setResult(null);setError('');setBusy(false);setMessage('');return stop;},[dependency]);
  function cancel(){stop();setBusy(false);setMessage('Analysis cancelled. No result was applied.');}
  function run(payload: unknown, onComplete?: (result:T)=>void){
    stop();setResult(null);setError('');setBusy(true);setMessage('Starting local analysis…');
    const w=new Worker(asset('/supply-engine/worker.js'));worker.current=w;
    const fail=(text:string)=>{if(worker.current!==w)return;stop();setBusy(false);setError(text);setMessage('');};
    w.onerror=()=>fail('The local Python engine could not start. Check your connection for the initial library download, then retry. No uploaded data was sent.');
    w.onmessage=({data})=>{
      if(worker.current!==w)return;
      if(data.type==='progress')setMessage(data.message);
      else if(data.type==='error')fail(data.message);
      else {onComplete?.(data.result);setResult(data.result);setBusy(false);setMessage('Analysis complete · computed on this device');stop();}
    };
    timer.current=setTimeout(()=>fail('Analysis exceeded five minutes and was stopped. Try a smaller dataset or fewer items.'),300000);
    w.postMessage(payload);
  }
  return {result,busy,message,error,run,cancel};
}

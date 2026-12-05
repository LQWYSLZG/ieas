import { useEffect, useRef, useState } from 'react';
import { workspace, type DatasetInput } from '../workspace/store';

export function usePlanningImport() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef<{ stop: () => void }>();
  const mounted = useRef(true);
  function cancel() { active.current?.stop(); active.current = undefined; if (mounted.current) setBusy(false); }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; active.current?.stop(); active.current = undefined; }; }, []);
  async function load(files: File[]) {
    cancel(); setError('');
    if (!files.length) return;
    if (files.length > 2 || files.some(file => !file.size || file.size > 8 * 1024 * 1024 || !/\.(xlsx|xls|csv)$/i.test(file.name))) {
      setError('Select up to two files: Excel up to 8 MB, or a lot workbook / CSV up to 5 MB.'); return;
    }
    let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};
    const task = { stop() { worker?.terminate(); clearTimeout(timer); unsubscribe(); } };
    active.current = task; setBusy(true);
    // Any concurrent source change cancels this batch, preventing delayed reads from restoring deleted data.
    unsubscribe = workspace.subscribe(() => cancel());
    const fail = (message: string) => { if (active.current !== task || !mounted.current) return; cancel(); setError(message); };
    try {
      const inputs = await Promise.all(files.map(async file => ({ file, bytes: await file.arrayBuffer() })));
      if (active.current !== task || !mounted.current) return;
      worker = new Worker(new URL('./planning-batch.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = () => fail('The file reader stopped. Try importing again.');
      worker.onmessage = ({ data }: MessageEvent<{ result?: DatasetInput[]; error?: string }>) => {
        if (active.current !== task || !mounted.current) return;
        if (!data.result || data.error) { fail(data.error ?? 'The files could not be read.'); return; }
        cancel(); workspace.publishBatch(data.result);
      };
      timer = setTimeout(() => fail('Import timed out. Use a smaller workbook and try again.'), 30000);
      worker.postMessage(inputs, inputs.map(row => row.bytes));
    } catch (error) { fail(error instanceof Error ? error.message : 'The files could not be read.'); }
  }
  return { load, cancel, busy, error, clearError: () => setError('') };
}

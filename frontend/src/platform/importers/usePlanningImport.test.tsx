import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlanningImport } from './usePlanningImport';
import { workspace } from '../workspace/store';
import { readPlanningFiles } from './planning-batch';
import { lotTemplate } from '../../pages/inventory-assistant/lots';
class Reader {
  static instances: Reader[] = [];
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  terminate = vi.fn(); postMessage = vi.fn();
  constructor() { Reader.instances.push(this); }
}
const file = () => Object.assign(new File(['bytes'], 'lots.xlsx'), { arrayBuffer: async () => new ArrayBuffer(4) });
const batch = () => { const bytes = lotTemplate(true); return readPlanningFiles([{ bytes, file: new File([bytes], 'lots.xlsx') }]); };
beforeEach(() => { Reader.instances = []; vi.stubGlobal('Worker', Reader); });
afterEach(() => { cleanup(); workspace.clear(); vi.unstubAllGlobals(); });
it.each(['clear', 'replace', 'cancel', 'unmount'])('prevents late planning imports after %s', async action => {
  const { result, unmount } = renderHook(() => usePlanningImport());
  await act(() => result.current.load([file()]));
  const worker = Reader.instances[0];
  act(() => {
    if (action === 'clear') workspace.clear();
    if (action === 'replace') workspace.publishBatch(batch());
    if (action === 'cancel') result.current.cancel();
    if (action === 'unmount') unmount();
  });
  const before = workspace.list();
  act(() => worker.onmessage?.({ data: { result: batch() } } as MessageEvent));
  expect(workspace.list()).toBe(before);
  expect(worker.terminate).toHaveBeenCalledOnce();
});
describe('planning worker publication', () => {
  it('preserves current sources on read errors and publishes successful batches', async () => {
    workspace.publishBatch(batch()); const original = workspace.list();
    const { result } = renderHook(() => usePlanningImport());
    await act(() => result.current.load([file()]));
    act(() => Reader.instances[0].onmessage?.({ data: { error: 'Lots, row 3: invalid date' } } as MessageEvent));
    expect(workspace.list()).toBe(original); expect(result.current.error).toContain('row 3');
    await act(() => result.current.load([file()]));
    act(() => Reader.instances[1].onmessage?.({ data: { result: batch() } } as MessageEvent));
    expect(workspace.list()[0].version).toBeGreaterThan(original[0].version);
    expect(result.current.busy).toBe(false); expect(result.current.error).toBe('');
  });
  it('does not restore data cleared during file reading', async () => {
    let finish!: (bytes: ArrayBuffer) => void;
    const source = Object.assign(file(), { arrayBuffer: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }) });
    const { result } = renderHook(() => usePlanningImport());
    let task!: Promise<void>;
    act(() => { task = result.current.load([source]); });
    act(() => workspace.clear());
    await act(async () => { finish(new ArrayBuffer(4)); await task; });
    expect(Reader.instances).toHaveLength(0); expect(workspace.list()).toHaveLength(0);
  });
});

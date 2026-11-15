import {act,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useEngine} from './useEngine';
class FakeWorker{
 static all:FakeWorker[]=[];onmessage:((e:{data:unknown})=>void)|null=null;onerror:(()=>void)|null=null;
 terminate=vi.fn();postMessage=vi.fn();constructor(){FakeWorker.all.push(this);}
 emit(data:unknown){this.onmessage?.({data});}
}
describe('Local engine lifecycle',()=>{
 beforeEach(()=>{FakeWorker.all=[];vi.stubGlobal('Worker',FakeWorker);vi.useFakeTimers();});
 afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
 it('cancels and ignores a stale result',()=>{const {result}=renderHook(()=>useEngine<unknown>('input'));act(()=>result.current.run({task:'plan'}));const w=FakeWorker.all[0];act(()=>result.current.cancel());act(()=>w.emit({type:'result',result:{unsafe:true}}));expect(result.current.result).toBeNull();expect(result.current.busy).toBe(false);expect(w.terminate).toHaveBeenCalled();});
 it('invalidates results when inputs change',()=>{const {result,rerender}=renderHook(({input})=>useEngine<unknown>(input),{initialProps:{input:1}});act(()=>result.current.run({}));act(()=>FakeWorker.all[0].emit({type:'result',result:{value:1}}));expect(result.current.result).toEqual({value:1});rerender({input:2});expect(result.current.result).toBeNull();});
 it('terminates on unmount',()=>{const {result,unmount}=renderHook(()=>useEngine('input'));act(()=>result.current.run({}));unmount();expect(FakeWorker.all[0].terminate).toHaveBeenCalled();});
 it('turns timeout into a recoverable error',()=>{const {result}=renderHook(()=>useEngine('input'));act(()=>result.current.run({}));act(()=>vi.advanceTimersByTime(300000));expect(result.current.error).toContain('exceeded five minutes');expect(result.current.busy).toBe(false);});
});

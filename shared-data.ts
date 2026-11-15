import {useSyncExternalStore} from 'react';
import type {Data} from './workbook';
export const emptyData:Data={sales:[],stock:[],names:'',skipped:0};
let snapshot={data:emptyData,scope:'All locations'};
const listeners=new Set<()=>void>();
export function setSharedData(data:Data){snapshot={data,scope:'All locations'};listeners.forEach(fn=>fn());}
export function setSharedScope(scope:string){snapshot={...snapshot,scope};listeners.forEach(fn=>fn());}
export function getSharedData(){return snapshot;}
function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function useSharedData(){return useSyncExternalStore(subscribe,getSharedData,getSharedData);}

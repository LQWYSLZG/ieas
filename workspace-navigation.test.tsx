import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import Workspace from './Workspace';
import {setSharedData,setSharedScope,getSharedData,emptyData} from './shared-data';
import type {Data} from './workbook';
const dataset:Data={sales:[{item:'Bolt',qty:10,day:20000,invoice:'INV1',customer:'Acme',location:'North',price:2,value:20,unit:'EA',currency:'USD'}],stock:[],names:'uploaded.csv',skipped:0};
function mount(path='/inventory-assistant/overview'){return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/inventory-assistant/:workspace" element={<Workspace/>}/></Routes></MemoryRouter>);}
beforeEach(()=>setSharedData(dataset));afterEach(()=>{cleanup();setSharedData(emptyData);});
describe('connected supply chain workspace',()=>{
 it('keeps one dataset and location scope while moving between tools',()=>{setSharedScope('North');mount();fireEvent.click(screen.getByRole('link',{name:'Inventory & Demand'}));expect(screen.getByRole('heading',{name:'SKU Priorities'})).toBeTruthy();expect(screen.queryByRole('heading',{name:'Forecast Laboratory'})).toBeNull();fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));expect(screen.getByRole('heading',{name:'Forecast Laboratory'})).toBeTruthy();expect(screen.queryByRole('heading',{name:'SKU Priorities'})).toBeNull();expect(getSharedData().data).toBe(dataset);expect(getSharedData().scope).toBe('North');expect(screen.getByRole('button',{name:'Location: North'})).toBeVisible();fireEvent.click(screen.getByRole('link',{name:'Customer Segmentation'}));expect(screen.getByText('Acme')).toBeTruthy();expect(screen.queryByRole('heading',{name:'Customer Patterns'})).toBeNull();});
 it('clears the shared data for every tool',()=>{mount('/inventory-assistant/data');fireEvent.click(screen.getByRole('button',{name:'Reset Inventory Management'}));expect(screen.getByRole('status')).toHaveTextContent('Inventory Management has been reset successfully!');fireEvent.click(screen.getByRole('link',{name:'Customer Segmentation'}));expect(screen.getByRole('heading',{name:'Add Data To Get Started'})).toBeTruthy();expect(getSharedData().data.sales).toHaveLength(0);expect(screen.queryByRole('button',{name:/^Location:/})).toBeNull();});
 it('keeps only the chosen planning tool visible',()=>{mount('/inventory-assistant/portfolio');expect(screen.getByRole('button',{name:'Optimize safety-stock portfolio'})).toBeTruthy();expect(screen.queryByRole('button',{name:'Calculate replenishment plan'})).toBeNull();fireEvent.click(screen.getByRole('link',{name:'Replenishment Planning'}));expect(screen.getByRole('button',{name:'Calculate replenishment plan'})).toBeTruthy();expect(screen.queryByRole('button',{name:'Optimize safety-stock portfolio'})).toBeNull();});
 it('shows quality cards beneath import and lists Overview after data',()=>{mount('/inventory-assistant/data');expect(screen.getByLabelText('Upload Files')).toBeTruthy();expect(screen.getByRole('heading',{name:'Data Readiness & Trust'})).toBeTruthy();expect(screen.getByRole('heading',{name:'History Older Than 90 Days'})).toBeTruthy();expect(screen.getByRole('link',{name:'Back to suite home'}).getAttribute('href')).toBe('/');const nav=screen.getByRole('navigation');const links=Array.from(nav.querySelectorAll('a'));expect(links.slice(0,2).map(a=>a.textContent)).toEqual(['Data Management','Overview']);expect(screen.queryByRole('link',{name:'Data Readiness & Trust'})).toBeNull();});
 it('redirects the old quality route without losing shared data',()=>{mount('/inventory-assistant/quality');expect(screen.getByLabelText('Upload Files')).toBeTruthy();expect(screen.getByRole('heading',{name:'Data Readiness & Trust'})).toBeTruthy();expect(getSharedData().data).toBe(dataset);});
 it('rebuilds from remaining files, preserves uploads on errors, and restores them after practice', async () => {
   const stock = {item:'Bolt',qty:20,location:'North',lead:2,supplier:'Supplier'};
   const files = [new File([''], 'demand.csv'), new File([''], 'stock.xlsx')];
   const results: (Data | string)[] = [
     {...dataset, stock:[stock], names:'demand.csv, stock.xlsx'},
     {...dataset, names:'demand.csv'},
     'Unsupported file type',
     {...emptyData, sales:[{...dataset.sales[0],item:'Example'}],names:'sample.csv'},
   ];
   const postMessage = vi.fn();
   vi.stubGlobal('Worker', class {
     onmessage?: (event:{data:{result?:Data;error?:string}})=>void;
     postMessage(payload:{files:File[]}) {
       postMessage(payload);
       const result = results.shift()!;
       queueMicrotask(() => this.onmessage?.({data:typeof result === "string" ? {error:result} : {result}}));
     }
     terminate() {}
   });
   try {
     setSharedData(emptyData);
     mount('/inventory-assistant/data');
     const input = screen.getByLabelText('Upload Files') as HTMLInputElement;
     expect(input.multiple).toBe(true);
     const help = screen.getByRole('button',{name:'HELP'});
     fireEvent.click(help);
     expect(help).toHaveAttribute('aria-expanded','true');
     fireEvent.change(input,{target:{files}});
     await waitFor(() => expect(getSharedData().data.stock[0]?.qty).toBe(20));
     expect(postMessage).toHaveBeenCalledWith({files,policy:'keep'});
     expect(help).toHaveAttribute('aria-expanded','false');
     fireEvent.click(screen.getByRole('button',{name:'Remove stock.xlsx'}));
     await waitFor(() => expect(getSharedData().data.stock).toHaveLength(0));
     expect(postMessage).toHaveBeenLastCalledWith({files:[files[0]],policy:'keep',allowEmpty:true});
     expect(getSharedData().data.sales).toEqual(dataset.sales);
     fireEvent.click(help);
     fireEvent.change(input,{target:{files:[new File([''],'invalid.txt')]}});
     expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported file type');
     expect(help).toHaveAttribute('aria-expanded','false');
     expect(getSharedData().data.sourceFiles).toEqual([files[0]]);
     fireEvent.click(help);
     fireEvent.change(screen.getByRole('combobox',{name:'Example dataset'}),{target:{value:'quality'}});
     fireEvent.click(screen.getByRole('button',{name:'Load selected example'}));
     fireEvent.click(await screen.findByRole('button',{name:'Remove example dataset'}));
     expect(screen.getByRole('button',{name:'Remove demand.csv'})).toBeVisible();
     expect(getSharedData().data.sales).toEqual(dataset.sales);
   } finally {
     vi.unstubAllGlobals();
   }
 });
 it('opens and closes one help panel beside the shared uploader', () => {
   mount('/inventory-assistant/data');
   const help = screen.getByRole('button',{name:'HELP'});
   expect(screen.queryByRole('table',{name:'Demand History'})).toBeNull();
   fireEvent.click(help);
   expect(help).toHaveAttribute('aria-expanded','true');
   expect(screen.getByRole('table',{name:'Demand History'})).toBeVisible();
   expect(screen.getByRole('table',{name:'Stock Balances'})).toBeVisible();
   fireEvent.click(help);
   expect(screen.queryByRole('table',{name:'Stock Balances'})).toBeNull();
 });
 it('selects a full location from the menu and closes on Escape', () => {
   const name = 'International Distribution Warehouse North Campus';
   setSharedData({...dataset, sales:[...dataset.sales,{...dataset.sales[0],location:name}]});
   mount();
   const trigger = screen.getByRole('button',{name:'Location: All Locations'});
   fireEvent.click(trigger);
   const location = screen.getByRole('button',{name});
   fireEvent.keyDown(location,{key:'Escape'});
   expect(location).not.toBeVisible();
   fireEvent.click(trigger);
   fireEvent.click(location);
   expect(trigger).toHaveAccessibleName('Location: '+name);
   expect(getSharedData().scope).toBe(name);
   expect(location).not.toBeVisible();
 });
 it('replaces data globally and resets the warehouse filter',()=>{setSharedScope('North');setSharedData({...dataset,names:'new.csv'});expect(getSharedData().scope).toBe('All locations');expect(getSharedData().data.names).toBe('new.csv');});
});

import { workspace } from '../../platform/workspace/store';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {Link,MemoryRouter,Routes,Route} from 'react-router-dom';
import Workspace from './Workspace';
import {setForecastIntent} from '../../platform/workspace/requirements';
import {setSharedData,setSharedScope,getSharedData,emptyData} from './shared-data';
import type {Data} from './workbook';
const dataset:Data={sales:[{item:'Bolt',qty:10,day:20000,invoice:'INV1',customer:'Acme',location:'North',price:2,value:20,unit:'EA',currency:'USD'}],stock:[],names:'uploaded.csv',skipped:0};
function mount(path='/inventory-assistant/overview'){return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/inventory-assistant/:workspace" element={<Workspace/>}/></Routes></MemoryRouter>);}
beforeEach(()=>setSharedData(dataset));afterEach(()=>{cleanup();setSharedData(emptyData);});
describe('connected supply chain workspace',()=>{
 it('keeps one dataset and location scope while moving between tools',()=>{setSharedScope('North');const imported=getSharedData().data;mount();fireEvent.click(screen.getByRole('link',{name:'Demand Analysis'}));expect(screen.getByRole('heading',{name:'ABC/XYZ Classification'})).toBeTruthy();expect(screen.queryByRole('heading',{name:'Forecast Parameters'})).toBeNull();fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));expect(screen.getByRole('heading',{name:'Forecast Parameters'})).toBeTruthy();expect(screen.getByRole('heading',{name:'Demand Analysis',level:1})).toBeVisible();expect(screen.getByRole('navigation',{name:'Demand Analysis views'}).parentElement).toHaveClass('sc-demand-toolbar');expect(screen.queryByRole('heading',{name:'ABC/XYZ Classification'})).toBeNull();expect(getSharedData().data).toBe(imported);expect(getSharedData().scope).toBe('North');expect(screen.getByRole('button',{name:'Location: North'})).toBeVisible();fireEvent.click(screen.getByRole('link',{name:'Customer Analysis'}));expect(screen.getByRole('button',{name:'Acme'})).toBeTruthy();expect(screen.queryByRole('heading',{name:'Customer Clustering'})).toBeNull();});
 it('preserves the selected SKU and forecast horizon across demand views', () => {
   setSharedData({...dataset, sales: [...dataset.sales, {...dataset.sales[0],item:'Nut',qty:2,value:4}]});
   mount('/inventory-assistant/inventory-demand');
   fireEvent.change(screen.getByLabelText('Selected SKU'), {target:{value:'Nut'}});
   fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));
   expect(screen.getByLabelText('Selected SKU')).toHaveValue('Nut');
   fireEvent.change(screen.getByLabelText('Forecast horizon (months)'), {target:{value:'6'}});
   fireEvent.click(screen.getByRole('link',{name:'ABC/XYZ Classification'}));
   fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));
   expect(screen.getByLabelText('Forecast horizon (months)')).toHaveValue(6);
   expect(screen.queryByRole('checkbox')).toBeNull();
 });
 it('restores dropdown, number and calendar inputs after leaving the tool and the app', () => {
   const sales = ['Bolt','Nut'].flatMap(item => Array.from({length:14}, (_,i) => ({
     ...dataset.sales[0], item, day:Date.UTC(2024,i,15)/86400000,
   })));
   setSharedData({...dataset,sales});
   render(<MemoryRouter initialEntries={['/inventory-assistant/inventory-demand']}>
     <Link to="/production-assistant">Switch app</Link><Link to="/inventory-assistant/forecast">Return to forecast</Link>
     <Routes><Route path="/inventory-assistant/:workspace" element={<Workspace/>}/>
       <Route path="/production-assistant" element={<div>Another app</div>}/></Routes></MemoryRouter>);
   fireEvent.change(screen.getByLabelText('Selected SKU'),{target:{value:'Nut'}});
   fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));
   fireEvent.change(screen.getByLabelText('History From'),{target:{value:'2024-03'}});
   fireEvent.change(screen.getByLabelText('History Through'),{target:{value:'2024-12'}});
   fireEvent.change(screen.getByLabelText('Forecast horizon (months)'),{target:{value:'7'}});
   for (const destination of ['Customer Analysis','Switch app']) {
     fireEvent.click(screen.getByRole('link',{name:destination}));
     fireEvent.click(screen.getByRole('link',{name:'Return to forecast'}));
     expect(screen.getByLabelText('Selected SKU')).toHaveValue('Nut');
     expect(screen.getByLabelText('History From')).toHaveValue('2024-03');
     expect(screen.getByLabelText('History Through')).toHaveValue('2024-12');
     expect(screen.getByLabelText('Forecast horizon (months)')).toHaveValue(7);
   }
 });
 it('forecasts only the calendar range, counts a missing month once, and invalidates old results', async () => {
   const sales = Array.from({length:12},(_,i)=>({...dataset.sales[0],qty:i+1,day:Date.UTC(2024,i,15)/86400000})).filter(row=>row.qty!==5);
   setSharedData({...dataset,sales});
   const post = vi.fn();
   vi.stubGlobal('Worker', class {
     onmessage?: (event:{data:unknown})=>void;
     postMessage(payload:unknown) {
       post(payload);
       queueMicrotask(()=>this.onmessage?.({data:{type:'result',result:{
         model:'Naive',forecast:[{'Forecast units':10},{'Forecast units':9},{'Forecast units':8}],test:[{MAE:1,'Bias units':1},{MAE:1}],testRows:[{Actual:9,Forecast:10}],
         validation:[],notes:[],weak:false
       }}}));
     }
     terminate(){}
   });
   try {
     mount('/inventory-assistant/forecast');
     const generate = screen.getByRole('button',{name:'Generate Forecast'});
     expect(generate).toBeEnabled();
     fireEvent.change(screen.getByLabelText('History From'),{target:{value:'2024-03'}});
     fireEvent.change(screen.getByLabelText('History Through'),{target:{value:'2024-10'}});
     expect(screen.getByText(/1 month has no sales records/)).toBeVisible();
     fireEvent.click(generate);
     expect(post).toHaveBeenCalledWith({task:'forecast',values:[3,4,0,6,7,8,9,10],horizon:3});
     expect(await screen.findByText('Next Month’s Demand')).toBeVisible();
     const chart = screen.getByRole('figure',{name:'Actual & Forecast Demand'});
     expect(chart.querySelector('svg')).toHaveAccessibleName(/Actual and forecast demand/);
     expect(screen.getByRole('region',{name:'Monthly quantities'})).toHaveTextContent('Nov 24');
     expect(document.querySelectorAll('.fc-desk details')).toHaveLength(0);
     expect(screen.getByText('Total Forecast Demand').nextElementSibling).toHaveTextContent('27 EA');
     expect(screen.getByText(/Only the first 1 of 3/)).toBeVisible();
     fireEvent.click(screen.getByRole('button',{name:'Review Stock Shortages'}));
     expect(screen.getByRole('heading',{name:'Stock Shortages',level:1})).toBeVisible();
     expect(screen.getByRole('rowheader',{name:'Bolt'})).toBeVisible();
     expect(screen.getByText('Finished stock balance missing')).toBeVisible();
     expect(screen.getByLabelText('Full-Month Forecast Units')).toHaveValue(10);
     fireEvent.click(screen.getByRole('link',{name:'Demand Analysis'}));
     expect(screen.getByText('Next Month’s Demand')).toBeVisible();
     expect(post).toHaveBeenCalledTimes(1);
     fireEvent.change(screen.getByLabelText('History From'),{target:{value:'2024-12'}});
     expect(screen.getByRole('button',{name:'Generate Forecast'})).toBeDisabled();
     expect(screen.queryByText('Next Month’s Demand')).toBeNull();
     fireEvent.change(screen.getByLabelText('History From'),{target:{value:'2024-08'}});
     expect(screen.getByText(/Select 8 to 240/)).toBeVisible();
   } finally { vi.unstubAllGlobals(); }
 });
 it.each([
   ['short',2,'2024-10-31','Shortage Review'],
   ['covered',40,'2024-10-31','Inventory Coverage'],
   ['misaligned',2,'2024-10-25','Data Checks'],
   ['partway through forecast month',2,'2024-11-22','Shortage Review'],
 ] as const)('shows only the reviewed forecast item and site when %s',(_,qty,snapshotDate,title)=>{
   const sale={...dataset.sales[0],day:Date.UTC(2024,9,31)/86400000};
   const stock={item:'Bolt',lead:null,supplier:'',qty,snapshotDate,location:'North',unit:'EA'};
   setSharedData({...dataset,sales:[sale,{...sale,item:'Other'},{...sale,location:'South'}],stock:[stock,{...stock,item:'Other'},{...stock,location:'South',qty:500}]});
   setSharedScope('North');
   const id=setForecastIntent({sku:'Bolt',site:'North',month:'2024-11',quantity:30,model:'Test'});
   mount('/inventory-assistant/overview?forecast='+id);
   expect(screen.getByRole('heading',{name:title})).toBeVisible();
   expect(screen.getAllByRole('rowheader').map(el=>el.textContent)).toEqual(['Bolt']);
   expect(screen.getByRole('cell',{name:'North'})).toBeVisible();
   expect(screen.queryByRole('cell',{name:'South'})).toBeNull();
   if(title==='Data Checks') expect(screen.getByText(/balance leaves a gap before the 2024-11 forecast/)).toBeVisible();
   fireEvent.click(screen.getByRole('link',{name:'View All Items'}));
   expect(screen.queryByLabelText('Full-Month Forecast Units')).toBeNull();
   expect(screen.getByRole('button',{name:/Projected Shortages/})).toBeVisible();
 });
 it('limits forecast SKUs to local sales and makes stock-only locations selectable',()=>{
   const south={...dataset.sales[0],location:'South',item:'Nut'};
   setSharedData({...dataset,sales:[...dataset.sales,south],stock:[{item:'Tea',location:'Depot',qty:8,lead:null,supplier:''}]});
   setSharedScope('South');
   mount('/inventory-assistant/forecast');
   const selector=screen.getByLabelText('Selected SKU');
   expect(selector.querySelectorAll('option')).toHaveLength(1);
   expect(selector).toHaveValue('Nut');
   fireEvent.click(screen.getByRole('button',{name:'Location: South'}));
   fireEvent.click(screen.getByRole('button',{name:'Depot'}));
   expect(screen.getByText('No demand history at this location.')).toBeVisible();
   expect(screen.queryByLabelText('Selected SKU')).toBeNull();
 });
 it('rejects an expired forecast link instead of substituting the worksheet',()=>{
   mount('/inventory-assistant/overview?forecast=expired');
   expect(screen.getByText(/unavailable for the current dataset or location/)).toBeVisible();
   expect(screen.queryByRole('region',{name:'Stock shortage worksheet'})).toBeNull();
 });
 it('opens policy and pattern discovery from their parent worksheets', () => {
   mount('/inventory-assistant/portfolio');
   expect(screen.getByRole('heading',{name:'Replenishment',level:1})).toBeVisible();
   fireEvent.change(screen.getByLabelText(/Review Interval/),{target:{value:'10'}});
   fireEvent.click(screen.getByRole('button',{name:'Safety Stock Policy'}));
   expect(screen.getByRole('button',{name:'Compare Buffers'})).toBeDisabled();
   fireEvent.click(screen.getByRole('button',{name:'Close'}));
   expect(screen.getByLabelText(/Review Interval/)).toHaveValue(10);
   fireEvent.click(screen.getByRole('link',{name:'Customer Analysis'}));
   fireEvent.click(screen.getByRole('button',{name:'Explore Buying Patterns'}));
   expect(screen.getByRole('dialog',{name:'Explore Buying Patterns'})).toBeVisible();
   expect(screen.getByRole('link',{name:'Customer Analysis'})).toHaveAttribute('aria-current','page');
   expect(screen.getByRole('button',{name:'Discover customer groups'})).toBeVisible();
 });
 it('confirms inventory reset and keeps manufacturing files available', () => {
   const file = new File(['time'], 'times.csv');
   workspace.publish('manufacturing-time-study', 'manufacturing', 'Time Study', {sourceFiles:[file]});
   try {
     mount('/inventory-assistant/data');
     const reset = screen.getByRole('button', {name:'Reset Inventory Management'});
     fireEvent.click(reset);
     expect(screen.getByRole('dialog', {name:'Reset Inventory Management?'})).toBeVisible();
     expect(screen.getByRole('button', {name:'Cancel'})).toHaveFocus();
     fireEvent.click(screen.getByRole('button', {name:'Cancel'}));
     expect(reset).toHaveFocus();
     expect(getSharedData().data.sales).toHaveLength(1);
     fireEvent.click(reset);
     fireEvent.click(screen.getByRole('button', {name:'Reset App'}));
     expect(screen.getByRole('status')).toHaveTextContent('Inventory Management has been reset successfully!');
     fireEvent.click(screen.getByRole('link',{name:'Customer Analysis'}));
     expect(screen.getByRole('heading',{name:'Add Data To Get Started'})).toBeVisible();
     expect(getSharedData().data.sales).toHaveLength(0);
     expect(screen.queryByRole('button',{name:/^Location:/})).toBeNull();
     expect(workspace.list().find(row => row.kind === 'manufacturing')).toBeDefined();
   } finally { cleanup(); workspace.remove('manufacturing-time-study'); }
 });
 it('opens account scoring on demand and restores the originating account button',()=>{
   mount('/inventory-assistant/customers');
   const account=screen.getByRole('button',{name:'Acme'});
   account.focus();fireEvent.click(account);
   expect(screen.getByRole('dialog',{name:'Acme'})).toHaveTextContent('Suggested action');
   fireEvent.click(screen.getByRole('button',{name:'Close'}));
   expect(account).toHaveFocus();
 });
 it('keeps quality controls in the card with no KPI strip or shortage shortcut',()=>{
     mount('/inventory-assistant/data');
     const card=screen.getByRole('heading',{name:'Data Quality'}).closest('.iw-panel')!;
     expect(card).toContainElement(screen.getByRole('combobox',{name:'Worksheet'}));
     expect(card.querySelector('.iw-measures')).toBeNull();
     expect(screen.queryByRole('link',{name:'Review Stock Shortages'})).not.toBeInTheDocument();
 });
 it('changes quality worksheets and opens import evidence without closing the worksheet',()=>{
   mount('/inventory-assistant/data');
   fireEvent.change(screen.getByLabelText('Worksheet'),{target:{value:'Analysis Readiness'}});
   fireEvent.click(screen.getByRole('button',{name:'View Import Details'}));
   expect(screen.getByRole('dialog',{name:'Import Details'})).toBeVisible();
   fireEvent.change(screen.getByLabelText('Import evidence'),{target:{value:'Original Row References'}});
   fireEvent.click(screen.getByRole('button',{name:'Close'}));
   expect(screen.getByRole('region',{name:'Analysis Readiness table'})).toBeVisible();
 });
 it('retains financial assumptions after the settings dialog closes',()=>{
   mount('/inventory-assistant/replenishment');
   fireEvent.click(screen.getByRole('button',{name:'Supplier & Cost Settings'}));
   fireEvent.change(screen.getByLabelText('Annual holding cost · %'),{target:{value:'33'}});
   fireEvent.click(screen.getByRole('button',{name:'Close'}));
   fireEvent.click(screen.getByRole('button',{name:'Supplier & Cost Settings'}));
   expect(screen.getByLabelText('Annual holding cost · %')).toHaveValue(33);
 });
 it('opens the unified worksheet from the old safety allocation bookmark',()=>{mount('/inventory-assistant/portfolio');expect(screen.getByRole('heading',{name:'Planned Orders'})).toBeVisible();expect(screen.getByRole('button',{name:'Calculate Planned Orders'})).toBeVisible();expect(screen.queryByRole('navigation',{name:'Replenishment views'})).toBeNull();});
 it('shows the quality worksheet beneath import and lists Demand Analysis before Stock Shortages',()=>{mount('/inventory-assistant/data');expect(screen.getByLabelText('Upload Files')).toBeTruthy();expect(screen.getByRole('heading',{name:'Data Quality'})).toBeTruthy();expect(screen.getByRole('cell',{name:/history older than 90 days/i})).toBeTruthy();expect(screen.getByRole('link',{name:'Home'}).getAttribute('href')).toBe('/');const nav=screen.getByRole('navigation');const links=Array.from(nav.querySelectorAll('a'));expect(links.slice(0,3).map(a=>a.textContent)).toEqual(['Data Management','Demand Analysis','Stock Shortages']);expect(screen.queryByRole('link',{name:'Data Quality'})).toBeNull();});
 it.each(['forecast','replenishment','customers'])('hides mode switches before data on %s', view=>{
   setSharedData(emptyData); mount('/inventory-assistant/'+view);
   expect(screen.getByRole('heading',{name:'Add Data To Get Started'})).toBeVisible();
   expect(screen.queryByRole('navigation',{name:/ views$/})).toBeNull();
 });
 it('adds monthly demand only within the same unit and separates history from forecasting',()=>{
   const bolt=dataset.sales[0];
   setSharedData({...dataset,sales:[bolt,{...bolt,item:'Nut',qty:5},{...bolt,item:'Oil',qty:60,unit:'KG'}]});
   mount('/inventory-assistant/inventory-demand');
   expect(screen.getByLabelText('Selected SKU')).toHaveValue('');
   expect(screen.getByText('15 EA')).toBeVisible();
   fireEvent.change(screen.getByLabelText('Unit of Measure'),{target:{value:'KG'}});
   expect(screen.getByText('60 KG')).toBeVisible();
   fireEvent.click(screen.getByRole('link',{name:'Demand Forecasting'}));
   expect(screen.queryByRole('figure',{name:/Monthly Demand/})).toBeNull();
   expect(screen.getByRole('button',{name:'Generate Forecast'})).toBeDisabled();
 });
 it('changes only the low-demand flag when the peak cutoff changes',()=>{
   const sales=[100,80,40].map((qty,i)=>({...dataset.sales[0],qty,day:Date.UTC(2025,i,1)/86400000}));
   setSharedData({...dataset,sales}); mount('/inventory-assistant/inventory-demand');
   expect(screen.getByText('Above low-demand cutoff · 40% of peak')).toBeVisible();
   fireEvent.change(screen.getByRole('spinbutton',{name:/Low Demand Cutoff/}),{target:{value:'40'}});
   expect(screen.getByText('Low and trending down · 40% of peak')).toBeVisible();
   expect(screen.getByRole('cell',{name:'A'})).toBeVisible();
 });
 it('redirects the old quality route without losing shared data',()=>{const imported=getSharedData().data;mount('/inventory-assistant/quality');expect(screen.getByLabelText('Upload Files')).toBeTruthy();expect(screen.getByRole('heading',{name:'Data Quality'})).toBeTruthy();expect(getSharedData().data).toBe(imported);});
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

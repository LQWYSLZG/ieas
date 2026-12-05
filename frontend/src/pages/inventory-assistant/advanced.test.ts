// @vitest-environment node
import {customerReview} from './customer-review';
import {describe,it,expect} from 'vitest';
import {buildPlanInput,reliableCustomers,portfolioRank,type PlanOptions} from './planning-input';
import {parseFiles,type Sale,type Data} from './workbook';
const opts:PlanOptions={days:56,window:30,lead:14,reviewDays:7,service:95,holding:25,orderCost:50,budget:null,fillTarget:95,useConstraints:true,useLeadVariation:true};
const sale=(patch:Partial<Sale>={}):Sale=>({item:'A',qty:10,day:20000,invoice:'I1',customer:'C',location:'W1',price:20,value:200,...patch});
const data=(sales:Sale[]):Data=>({sales,stock:[],names:'test',skipped:0});
describe('Advanced input integrity',()=>{
 it('uses location history as the observation date, includes unidentified demand and requires repeat purchases for cadence',()=>{
   const sales=[0,7,14,21].map(i=>sale({day:20000+i,invoice:String(i)}));
   sales.push(sale({day:20050,item:'B'}),sale({day:20004,customer:'',qty:10}),sale({day:20010,customer:'New',qty:10}));
   const {rows}=customerReview(data(sales),'A');
   expect(rows.find(r=>r.Customer==='C')).toMatchObject({'Recency (days)':29,'Median interval (days)':7,'Review after (days)':11,'Order cadence':'Past usual interval'});
   expect(Number(rows.find(r=>r.Customer==='C')?.['Unit share (%)'])).toBeCloseTo(100*40/60);
   expect(rows.find(r=>r.Customer==='New')?.['Order cadence']).toBe('Insufficient history');
 });
 it('anchors the plan to the balance date and excludes later demand',()=>{
   const iso=(day:number)=>new Date(day*86400000).toISOString().slice(0,10);
   const d=data([sale(),sale({day:20004,qty:999}),sale({day:20009,location:'W2'})]);
   d.stock=[{item:'A',location:'W1',qty:8,supplier:'S',lead:2,snapshotDate:iso(20002)}];
   expect(buildPlanInput(d,opts,{})[0]).toMatchObject({mean:10/3,observations:3,planningDate:iso(20002),dateBasis:'Stock snapshot'});
   d.stock[0].snapshotDate=iso(19999);
   expect(buildPlanInput(d,opts,{})[0].observations).toBe(0);
   d.stock.push({...d.stock[0],snapshotDate:iso(20000)});
   expect(buildPlanInput(d,opts,{})[0].conflict).toBe(true);
   d.stock=[];
   expect(buildPlanInput(d,opts,{})[0].planningDate).toBe(iso(20004));
 });
 it('never pools warehouses',()=>{const d=data([sale(),sale({location:'W2'})]);d.stock=[{item:'A',qty:100,location:'W2',supplier:'S',lead:2}];const r=buildPlanInput(d,opts,{});expect(r[0].stock).toBeNull();expect(r[1].stock).toBe(100);});
 it('includes zero days and uses sample deviation',()=>{const r=buildPlanInput(data([sale(),sale({day:20002})]),opts,{})[0];expect(r.mean).toBeCloseTo(20/3);expect(r.std).toBeCloseTo(Math.sqrt(100/3));});
 it('requires a choice between quotes',()=>{const d=data([sale()]);d.stock=['S1','S2'].map(supplier=>({item:'A',qty:10,location:'W1',supplier,lead:2}));expect(()=>buildPlanInput(d,opts,{})).toThrow('Choose a supplier');expect(buildPlanInput(d,opts,{'["A","W1"]':'S1'})[0].stock).toBe(10);});
 it('never replaces cost with selling price',()=>expect(buildPlanInput(data([sale()]),opts,{})[0].cost).toBeNull());
 it('blocks undated planning',()=>expect(()=>buildPlanInput(data([sale({day:null})]),opts,{})).toThrow('Dated demand'));
 it('keeps RFM ties equal and falls back consistently to units',()=>{const r=reliableCustomers([sale(),sale({customer:'D',invoice:'I2',value:null})]);expect(r[0].R).toBe(r[1].R);expect(r[0].F).toBe(r[1].F);expect(r[0].M).toBe(r[1].M);expect(r[0].Quantity).toBe(10);expect(r[0].Revenue).toBeUndefined();});
 it('does not drop customers without invoice IDs',()=>{const r=reliableCustomers([sale(),sale({customer:'D',invoice:''})]);expect(r[1].Orders).toBe(1);});
 it('classifies a dominant SKU as A',()=>{const r=portfolioRank([sale({qty:99}),sale({item:'B',qty:1})]);expect(r[0].abc).toBe('A');expect(r[1].abc).toBe('C');});
 it('rejects ambiguous dates while keeping quantity analysis',async()=>{const f=new File(['Item Name,Quantity,Invoice Date\nA,2,04/05/2026'],'test.csv');expect((await parseFiles([f])).sales[0].day).toBeNull();});
 it('does not deduplicate separate warehouses with the same invoice',async()=>{const f=new File(['Item Name,Quantity,Invoice Number,Warehouse\nA,2,X,W1\nA,2,X,W2'],'test.csv');expect((await parseFiles([f])).sales.length).toBe(2);});
 it('rejects invalid supplier constraints',async()=>{const f=new File(['Item Name,Current Stock,Pack Size\nA,2,-3'],'test.csv');await expect(parseFiles([f])).rejects.toThrow('invalid pack');});
});

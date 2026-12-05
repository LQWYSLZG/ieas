import {describe,it,expect,afterEach} from "vitest";
import {render,screen,fireEvent,cleanup} from "@testing-library/react";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {Overview} from "./Overview";
import ProductionWorkspace from "../production-assistant/ProductionWorkspace";
import {finishedNeeds} from "./finished-needs";
import {getSharedData,setSharedData} from "./shared-data";
import {workspace} from "../../platform/workspace/store";
import {openRequirement,reviewedRequirements} from "../../platform/workspace/requirements";
import {projectedBalances,remainingNeed,scheduledSupply} from "../production-assistant/finished-coverage";
import {purchaseWindow} from "../production-assistant/PurchaseWindow";
import type {Data} from "./workbook";
const day=Date.parse("2026-11-22")/86400000;
const data:Data={names:"demo",skipped:0,sales:[{item:"Tea",location:"Boston",unit:"EA",day,qty:10,customer:"A",invoice:"1",value:null,price:null}],
 stock:[{item:"Tea",location:"Boston",unit:"EA",qty:20,supplier:"S",lead:2,pack:12,snapshotDate:"2026-11-22",onOrder:30,dueDays:6}]};
const need={...finishedNeeds(data,7).findings[0],dueDays:6,id:"opaque",kind:"make" as const};
afterEach(()=>{cleanup();workspace.clear();});
describe("finished product decisions",()=>{
 it("keeps a shortage before a later receipt and counts supplier quotes once",()=>{
  const f=finishedNeeds({...data,stock:[...data.stock,{...data.stock[0],supplier:"T"}]},7).findings[0];
  expect([f.needDate,f.quantity]).toEqual(["2026-11-25",30]);
 });
 it("blocks conflicting snapshots, unknown inbound timing and unknown balances",()=>{
  for(const stock of [[...data.stock,{...data.stock[0],snapshotDate:"2026-11-01"}],[{...data.stock[0],dueDays:null}],[]])
    expect(finishedNeeds({...data,stock},7)).toMatchObject({findings:[],covered:0,issues:[{sku:"Tea"}]});
 });
 it("isolates missing dates and only applies a monthly forecast to its actual period",()=>{
  const f={sku:"Tea",site:"Boston",month:"2026-12",quantity:310,model:"ETS"};
  expect(finishedNeeds(data,7,f).issues).toHaveLength(1);
  const aligned={...data,stock:[{...data.stock[0],snapshotDate:"2026-11-30"}]};
  expect(finishedNeeds(aligned,7,f).findings[0]).toMatchObject({periodDays:31,horizonEnd:"2026-12-31",quantity:260});
 });
 it("projects the remaining eight November days using the full-month daily rate",()=>{
  const forecast={sku:"Tea",site:"Boston",month:"2026-11",quantity:300,model:"Test"};
  const result=finishedNeeds(data,28,forecast);
  expect(result.issues).toEqual([]);
  expect(result.forecastWindow).toEqual({from:"2026-11-23",through:"2026-11-30",quantity:80,unit:"EA"});
  expect(result.findings[0]).toMatchObject({asOf:"2026-11-22",periodDays:8,gross:80,dailyDemand:10,needDate:"2026-11-25",quantity:30});
  const dates=[...projectedBalances({...need,...result.findings[0]},[],0)];
  expect(dates[0]).toMatchObject({date:"2026-11-22",demand:0,closing:20});
  expect(dates[6]).toMatchObject({date:"2026-11-28",receipt:30});
  expect(dates[dates.length-1]).toMatchObject({date:"2026-11-30",closing:-30});
  expect(finishedNeeds(data,28,{...forecast,quantity:30})).toMatchObject({covered:1,findings:[],forecastWindow:{quantity:8}});
 });
 it("handles leap day and rejects snapshots with no remaining forecast days",()=>{
  const balance=(snapshotDate:string)=>({...data,stock:[{...data.stock[0],snapshotDate}]});
  const f={sku:"Tea",site:"Boston",month:"2028-02",quantity:290,model:"Test"};
  expect(finishedNeeds(balance("2028-02-28"),7,f).forecastWindow).toMatchObject({quantity:10,from:"2028-02-29",through:"2028-02-29"});
  for(const date of ["2028-02-29","2028-03-01"]) {
    expect(finishedNeeds(balance(date),7,f).issues[0].reason).toContain("No forecast days remain");
  }
 });
 it("credits a later firm batch only on arrival and reconciles duplicate inbound",()=>{
  type B=ReturnType<typeof scheduledSupply>[number];
  const batch=(arrival:string,quantity:number):B=>({arrival,line:{id:"MO",sku:"Tea",revision:"1",site:"Boston",date:arrival,slot:"S",quantity,unit:"EA",status:"firm",source:{sheet:"MPS",row:2}}});
  const ledger = [...projectedBalances({...need,backlog:4},[batch("2026-11-26",30)],10)];
  expect(ledger[0]).toMatchObject({opening:20,backlog:4,demand:0,closing:16});
  expect(ledger[4]).toMatchObject({date:"2026-11-26",production:20,receipt:0,closing:-4});
  expect(ledger[6]).toMatchObject({receipt:30,production:0,closing:6});
  for (const [index, row] of ledger.entries()) {
    expect(row.closing).toBeCloseTo(row.opening + row.receipt + row.production - row.backlog - row.demand);
    if (index > 0) expect(row.opening).toBeCloseTo(ledger[index-1].closing);
  }
  expect(remainingNeed(need,[batch("2026-11-26",30)],0)).toEqual({quantity:10,date:"2026-11-25"});
  expect(remainingNeed(need,[batch("2026-11-26",30)],30)).toEqual({quantity:30,date:"2026-11-25"});
 });
 it("reopens one draft and invalidates it after inventory replacement",()=>{
  setSharedData(data); const a=openRequirement(need);expect(openRequirement(need).id).toBe(a.id);
  expect(reviewedRequirements()).toHaveLength(1);setSharedData({...data,names:"replacement"});expect(reviewedRequirements()).toHaveLength(0);
 });
 it("carries a reviewed item through the real Overview and Production routes",()=>{
  setSharedData(data);render(<MemoryRouter initialEntries={["/inventory-assistant/overview"]}><Routes>
   <Route path="/inventory-assistant/overview" element={<Overview data={getSharedData().data}/>}/><Route path="/production-assistant" element={<ProductionWorkspace/>}/>
  </Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Review Tea at Boston"}));
  expect(screen.getByRole("figure",{name:"Projected Available Balance"})).toBeVisible();
  fireEvent.click(screen.getByText("Review Purchase"));expect(screen.getByText("Draft Purchase Review")).toBeVisible();
  fireEvent.click(screen.getByText("Back to Projected Balance"));
  fireEvent.click(screen.getByText("Plan Production"));expect(screen.getByText("Finished Product Requirement")).toBeVisible();expect(screen.getByText("Boston")).toBeVisible();
 });
 it("separates unresolved items from coverage and exposes checks beyond the first 50",()=>{
  const other={...data.sales[0],item:"Covered"};
  const missing=Array.from({length:61},(_,i)=>({...other,item:"Missing-"+i}));
  const mixed={...data,sales:[...data.sales,other,...missing],stock:[...data.stock,{...data.stock[0],item:"Covered",qty:9000}]};
  setSharedData(mixed);
  render(<MemoryRouter><Overview data={mixed}/></MemoryRouter>);
  expect(document.querySelector(".fg-queue details")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Covered Item-Locations/}));
  expect(screen.getByRole("rowheader",{name:"Covered"})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:/Data Checks/}));
  fireEvent.click(screen.getByRole("button",{name:"Next"}));
  expect(screen.getByText("13–24 of 61")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Find Item or Location"),{target:{value:"Missing-60"}});
  expect(screen.getByRole("rowheader",{name:"Missing-60"})).toBeVisible();
  expect(screen.getByText("Finished stock balance missing")).toBeVisible();
 });
 it("derives an inclusive guaranteed-life receipt window and credits later same-site gaps only",()=>{
  const p={requirement:{date:"2026-12-10",site:"N",component:"Tea",unit:"KG",order:"M",timeZone:"UTC",gross:3,source:{sheet:"BOM",row:2}},quantity:3,candidate:10,term:undefined,findings:[],orderBy:null};
  const later={...p,requirement:{...p.requirement,date:"2026-12-13"},quantity:2};
  expect(purchaseWindow(p,[p,later,{...later,requirement:{...later.requirement,site:"W"}}],2,5)).toMatchObject({earliestArrival:"2026-12-05",latestArrival:"2026-12-08",useBy:"2026-12-13",residual:5});
 });
});

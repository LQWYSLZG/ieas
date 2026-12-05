import type {Data,Row} from './workbook';
export function readiness(data:Data,reviewDay=Math.floor(Date.now()/86400000)){
 const issues:Row[]=[];
 const add=(check:string,count:number,impact:string,action:string)=>{if(count)issues.push({Check:check,Count:count,Impact:impact,'Next step':action});};
 const units=new Map<string,Set<string>>();
 for(const r of [...data.sales,...data.stock])if(r.unit){if(!units.has(r.item))units.set(r.item,new Set());units.get(r.item)!.add(r.unit);}
 const conflictingUnits = [...units.values()].filter(values => values.size > 1).length;
 const currencies=new Set(data.sales.map(r=>r.currency).filter(Boolean));
 const purchaseCurrencies=new Set(data.stock.map(r=>r.currency).filter(Boolean));
 const invalid=data.sales.filter(r=>r.day===null).length;
 const dates=data.sales.flatMap(r=>r.day===null?[]:[r.day]);
 const latest=dates.reduce((a,b)=>Math.max(a,b),-Infinity);
 add('Conflicting units for a SKU',conflictingUnits,'Quantity analyses blocked','Normalize units upstream; no conversion is inferred.');
 add('Multiple demand currencies',currencies.size>1?currencies.size:0,'Monetary analyses blocked','Convert using an explicit currency policy upstream.');
 add('Multiple purchase currencies',purchaseCurrencies.size>1?purchaseCurrencies.size:0,'Planning blocked','Use a common purchase currency.');
 add('Missing / invalid dates',invalid,'Forecasting and planning blocked','Use Excel dates or YYYY-MM-DD and re-import.');
 add('History older than 90 days',Number(Number.isFinite(latest)&&reviewDay-latest>90),'Review before current decisions','Upload current records or choose a historical review date.');
 add('Records after review date',dates.filter(d=>d>reviewDay).length,'Review date does not filter history','Correct dates or choose the intended historical date.');
 add('Missing unit metadata',data.sales.filter(r=>!r.unit).length,'Units cannot be verified','Confirm consistent units per SKU.');
 add('Missing currency metadata',data.sales.filter(r=>r.value!==null&&!r.currency).length,'Currency cannot be verified','Confirm a common currency before using money totals.');
 add('Missing customer or valid date',data.sales.filter(r=>!r.customer || r.day === null).length,'Affected rows are excluded from customer segmentation','Supply a customer identifier and valid invoice date for each row.');
 add('Missing revenue',data.sales.filter(r=>r.value===null).length,'Revenue ranking excludes these rows','Supply revenue or unit price; customer scoring falls back to quantity.');
 const groups=new Map<string,Data['stock']>();
 for(const r of data.stock){const k=JSON.stringify([r.item,r.location]);const records = groups.get(k) ?? []; records.push(r); groups.set(k, records);}
 const demand=new Map(data.sales.map(r=>[JSON.stringify([r.item,r.location]),r]));
 const coverage:Row[]=[];
 for(const [k,r] of demand){const records=groups.get(k)??[];
 const conflict=new Set(records.map(s=>JSON.stringify([s.qty,s.snapshotDate??null,s.onOrder??0,s.backorders??0,s.dueDays??null]))).size>1;
 const undated=records.some(s=>(s.onOrder??0)>0&&s.dueDays==null);
 const status=!records.length?'Missing balance':conflict?'Conflicting balances':undated?'Inbound date missing':'Matched';
 coverage.push({SKU:r.item,Warehouse:r.location||'Unspecified',Status:status,'Stock records':records.length});
 }
 const stockProblems=coverage.filter(r=>r.Status!=='Matched').length;
 add('Unresolved stock / inbound',stockProblems,'Affected orders cannot be recommended','Match SKU and warehouse exactly; resolve balances and receipt timing. Missing stock is not zero.');
 add('Stock keys without demand',[...groups.keys()].filter(k=>!demand.has(k)).length,'Excluded from demand-derived plans','Check identifiers; absence of sales is not proof of zero demand.');
 const quantity=!!data.sales.length&&!conflictingUnits;
 return {issues,coverage,latest:Number.isFinite(latest)?latest:null,gates:{quantity,revenue:quantity&&currencies.size<=1,forecast:quantity&&!invalid,planning:quantity&&!invalid&&purchaseCurrencies.size<=1},stockProblems};
}

// Describe the prerequisites used by each tool, including partial availability.
export function analysisReadiness(data: Data, result: ReturnType<typeof readiness>): Row[] {
  const row = (analysis: string, status: string, next: string): Row =>
    ({ Analysis: analysis, Status: status, "What to check": next });
  const demand = data.sales.length;
  const withRevenue = data.sales.filter(sale => sale.value !== null).length;
  const customerRows = data.sales.filter(sale => sale.customer && sale.day !== null).length;
  const stockMatches = result.coverage.length - result.stockProblems;
  return [
    row("Quantity ranking", result.gates.quantity ? "Available" : "Blocked",
      !demand ? "Upload demand history." : result.gates.quantity ? "Confirm consistent units per SKU." : "Resolve conflicting units."),
    row("Revenue ranking", !result.gates.revenue || !withRevenue ? "Blocked" : withRevenue < demand ? "Partial" : "Available",
      !demand ? "Upload demand history." : !result.gates.revenue ? "Review units and demand currencies." :
      !withRevenue ? "Add Revenue or Unit Price." : `${withRevenue.toLocaleString()} of ${demand.toLocaleString()} demand rows have a sales value.`),
    row("Forecasting", result.gates.forecast ? "Check History" : "Blocked",
      !demand ? "Upload dated demand history." : result.gates.forecast ? "Check the selected SKU has enough dated history for the chosen model." : "Review missing dates and conflicting units."),
    row("Replenishment", !result.gates.planning ? "Blocked" : stockMatches ? "Check Stock & Suppliers" : "Demand Analysis Only",
      !demand ? "Upload dated demand history." : !result.gates.planning ? "Review dates, units and purchase currencies." :
      stockMatches ? `${stockMatches.toLocaleString()} of ${result.coverage.length.toLocaleString()} SKU and location pairs have usable stock inputs. Check supplier requirements before ordering.` :
      "Add or correct matching stock balances to calculate order quantities."),
    row("Customer segmentation", !result.gates.quantity || !customerRows ? "Blocked" : customerRows < demand ? "Partial" : "Available",
      !demand ? "Upload demand history with invoice dates and customer names." : !result.gates.quantity ? "Resolve conflicting units." :
      !customerRows ? "Add customer names and valid invoice dates." :
      `${customerRows.toLocaleString()} of ${demand.toLocaleString()} rows qualify for segmentation.`),
  ];
}

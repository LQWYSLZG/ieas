"""FORGEYI local analytics v1. Explicit assumptions; no network or disk writes."""
import json, math, warnings
import numpy as np

def finite_vector(values, minimum=1, maximum=240):
    x=np.asarray(values,dtype=float)
    if x.ndim!=1 or not minimum<=len(x)<=maximum or not np.isfinite(x).all() or (x<0).any():
        raise ValueError(f'Expected {minimum}–{maximum} finite, nonnegative observations.')
    return x

def metric(actual,pred,scale=None):
    a=np.asarray(actual); p=np.asarray(pred); e=p-a
    return {'MAE':float(np.mean(np.abs(e))), 'WAPE %':float(np.sum(np.abs(e))/np.sum(a)*100) if np.sum(a)>0 else None,
            'Bias units':float(np.mean(e)), 'MASE':float(np.mean(np.abs(e))/scale) if scale and scale>0 else None}

def lag_ridge(y, horizon):
    # Standardize using only the prefix available at this forecast origin.
    lags = np.array([1, 2, 3, 12])
    target = y[12:]
    features = y[np.arange(12, len(y))[:, None] - lags]
    center = features.mean(axis=0)
    scale = features.std(axis=0)
    scale[scale == 0] = 1.
    x = (features - center) / scale
    mean = target.mean()
    weights = np.linalg.solve(x.T @ x + 4. * np.eye(len(lags)), x.T @ (target - mean))
    history = list(y)
    for _ in range(horizon):
        row = np.array([history[-lag] for lag in lags])
        estimate = mean + ((row - center) / scale) @ weights
        if not np.isfinite(estimate):
            raise ValueError('Non-finite forecast')
        history.append(max(0., float(estimate)))
    return np.array(history[-horizon:])

def aggregated_demand(y, horizon):
    """ADIDA with end-aligned complete buckets and fitted level smoothing."""
    sales = np.flatnonzero(y > 0)
    if len(sales) < 2:
        raise ValueError('Aggregation needs at least two observed sales periods.')
    width = max(1, int(round(float(np.mean(np.diff(sales))))))
    buckets = y[len(y) % width:].reshape(-1, width).sum(axis=1)
    if len(buckets) < 2:
        raise ValueError('Insufficient complete aggregate periods.')
    if np.ptp(buckets) == 0:
        level = buckets[-1]
    else:
        from statsmodels.tsa.holtwinters import SimpleExpSmoothing
        level = SimpleExpSmoothing(buckets, initialization_method='known',
                                   initial_level=buckets[0]).fit().forecast(1)[0]
    return np.repeat(max(0., float(level) / width), horizon)

def forecast_candidates(prefix):
    # Decide eligibility before the first validation month is observed.
    count = len(prefix)
    positive = int(np.count_nonzero(prefix))
    models = ['Naive', 'Trailing mean', 'SES', 'Damped trend']
    routes = []
    if positive < count:
        models.extend(['Croston SBA', 'TSB'])
        # A one-month aggregation is just level smoothing, already present as SES.
        if positive >= 2 and round(float(np.mean(np.diff(np.flatnonzero(prefix > 0))))) >= 2:
            models.append('ADIDA')
        routes.append(f'{count-positive} of the first {count} training months had zero recorded demand. Intermittent-demand methods were included.')
    if count >= 12:
        models.extend(['Seasonal naive', 'Theta'])
    if count >= 18:
        models.append('ARIMA (1,1,1)')
    if count >= 24:
        models.append('Seasonal ETS')
    if count >= 48:
        models.append('Lagged ridge regression')
    routes.append(f'The earliest training window had {count} months. Annual repetition and Theta start at 12, ARIMA at 18, seasonal smoothing at 24, and lagged regression at 48.')
    return models, routes

def prediction(y,h,model):
    if model=='Lagged ridge regression':return lag_ridge(y,h)
    if model=='ADIDA':return aggregated_demand(y,h)
    if model=='Theta':
        # A constant series has zero Theta drift. statsmodels' constant-column
        # detection makes its OLS trend design degenerate on this exact input.
        if np.ptp(y)==0:return np.repeat(y[0],h)
        from statsmodels.tsa.forecasting.theta import ThetaModel
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            out=np.asarray(ThetaModel(y,period=1,deseasonalize=False).fit().forecast(h),float)
        if not np.isfinite(out).all():raise ValueError('Non-finite Theta forecast')
        return np.maximum(0,out)
    if model=='Naive':return np.repeat(y[-1],h)
    if model=='Trailing mean':return np.repeat(np.mean(y[-3:]),h)
    if model=='Seasonal naive':return np.resize(y[-12:],h)
    if model in ['Croston SBA','TSB']:
        alpha=.1; p=1.; z=0.; gap=1.; prior=None
        for i,v in enumerate(y):
            if model=='TSB':p=alpha*float(v>0)+(1-alpha)*p
            if v>0:
                if prior is None:z=v;gap=i+1;p=1/(i+1)
                else:z=alpha*v+(1-alpha)*z;gap=alpha*(i-prior)+(1-alpha)*gap
                prior=i
        return np.repeat(z*p if model=='TSB' else (1-alpha/2)*z/gap,h)
    from statsmodels.tsa.holtwinters import SimpleExpSmoothing, ExponentialSmoothing
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        if model=='SES':fit=SimpleExpSmoothing(y,initialization_method='estimated').fit()
        elif model=='Damped trend':fit=ExponentialSmoothing(y,trend='add',damped_trend=True,initialization_method='estimated').fit()
        elif model=='Seasonal ETS':fit=ExponentialSmoothing(y,trend='add',damped_trend=True,seasonal='add',seasonal_periods=12,initialization_method='estimated').fit()
        else:
            from statsmodels.tsa.statespace.sarimax import SARIMAX
            fit=SARIMAX(y,order=(1,1,1),trend='n',enforce_stationarity=True,enforce_invertibility=True).fit(disp=False,maxiter=80)
            if not fit.mle_retvals.get('converged',False):raise ValueError('Model did not converge')
        if hasattr(fit,'mle_retvals') and hasattr(fit.mle_retvals,'get') and fit.mle_retvals.get('success') is False:
            raise ValueError('Model did not converge')
        out=np.asarray(fit.forecast(h),dtype=float)
    if not np.isfinite(out).all():raise ValueError('Non-finite forecast')
    return np.maximum(0,out)

def forecasting(req):
    y=finite_vector(req['values'],minimum=8); h=int(req.get('horizon',3))
    if not 1<=h<=24:raise ValueError('Forecast horizon must be 1–24 months.')
    test_h=min(h,max(1,len(y)//6)); dev=y[:-test_h]
    # Keep at least two selection origins even for the shortest supported history.
    eval_h=min(h,max(1,len(dev)//4),len(dev)-5)
    start=max(4,len(dev)-eval_h-5)
    last_origin = len(dev) - eval_h
    # Retain the annual benchmark when at least three equally scored origins
    # can see a full year. Earlier folds would exclude it from every comparison.
    if start < 12 and last_origin >= 14:
        start = 12
    origins=list(range(start,last_origin+1))
    if not origins:raise ValueError('Not enough history for validation and a separate test period.')
    models, routes = forecast_candidates(dev[:origins[0]])
    scored=[]; excluded=[]
    for model in models:
        truth=[]; pred=[]; errors=[[] for _ in range(eval_h)]
        try:
            for cut in origins:
                p=prediction(dev[:cut],eval_h,model); actual=dev[cut:cut+eval_h]
                truth.extend(actual);pred.extend(p)
                for j in range(eval_h):errors[j].append(float(abs(p[j]-actual[j])))
            scored.append((metric(truth,pred),model,errors))
        except Exception:excluded.append(model+' did not converge in all validation folds.')
    scored.sort(key=lambda t:(t[0]['MAE'],models.index(t[1])))
    if not scored:raise ValueError('No model passed validation.')
    # Select only on development history; final test never influences selection.
    chosen=scored[0]; model=chosen[1]
    try:
        test_p=prediction(dev,test_h,model); future=prediction(y,h,model)
    except Exception:
        raise ValueError('Selected model failed its final fit. Try a shorter history or inspect the data; no result was substituted.')
    scale=float(np.mean(np.abs(np.diff(dev))))
    test=metric(y[-test_h:],test_p,scale)
    naive_test=metric(y[-test_h:],prediction(dev,test_h,'Naive'),scale)
    return {'model':model,'routing':routes,'validation':[{'Model':m,**{k:v for k,v in s.items() if k!='MASE'},'Origins':len(origins),'Horizon':eval_h} for s,m,_ in scored],
      'test':[{'Model':model,**test},{'Model':'Naive reference',**naive_test}],
      'forecast':[{'Step':i+1,'Forecast units':float(v)} for i,v in enumerate(future)],
      'testRows':[{'Step':i+1,'Actual':float(a),'Forecast':float(p)} for i,(a,p) in enumerate(zip(y[-test_h:],test_p))],
      'notes':[f'{len(origins)} rolling origins × {eval_h} month(s) select the model. Final {test_h} month(s) are an untouched test.',
       'MAE is mean absolute error in units; lower is better. WAPE is total absolute error / total actual demand. Positive bias means overforecasting. MASE below 1 beats average historical one-step naive error.',
       'Forecasts are nonnegative. Within the selected history, months without sales records contribute zero recorded units. Incomplete records or stockouts can understate demand.',
       'No calibrated prediction interval is claimed from this small validation sample.',
       'Test performance is not a guarantee of future accuracy. Long horizons beyond the tested horizon have less evidence.']+excluded,
      'weak':test['MAE']>naive_test['MAE']+1e-8}

def clustering(req):
    from sklearn.preprocessing import StandardScaler
    from sklearn.cluster import KMeans, DBSCAN
    from sklearn.mixture import GaussianMixture
    from sklearn.metrics import silhouette_score, adjusted_rand_score
    rows=req['rows']; n=len(rows)
    if not 12<=n<=10000:raise ValueError('Clustering needs 12–10,000 customers. RFM remains available outside this range.')
    values=np.asarray([[r['Recency (days)'],r['Orders'],r.get('Revenue',r.get('Quantity',0))] for r in rows],float)
    if not np.isfinite(values).all() or (values<0).any():raise ValueError('RFM features must be finite and nonnegative.')
    X=StandardScaler().fit_transform(np.log1p(values))
    if len(np.unique(X,axis=0))<3:raise ValueError('Too few distinct customer profiles to support clustering.')
    candidates=[]
    def add(name,labels,repeat):
        mask=labels>=0; groups,counts=np.unique(labels[mask],return_counts=True)
        if len(groups)<2 or min(counts)<3 or mask.mean()<.8:return
        sil=float(silhouette_score(X[mask],labels[mask],sample_size=min(1000,int(mask.sum())),random_state=42))
        stability=float(adjusted_rand_score(labels,repeat))
        candidates.append((sil*float(mask.mean()),name,labels,sil,stability,float(mask.mean())))
    for k in range(2,min(6,n//3,len(np.unique(X,axis=0))-1)+1):
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            km=KMeans(n_clusters=k,random_state=42,n_init=10).fit_predict(X)
            km2=KMeans(n_clusters=k,random_state=73,n_init=10).fit_predict(X)
            add(f'K-means · {k}',km,km2)
            try:
                a=GaussianMixture(n_components=k,random_state=42,n_init=2,reg_covar=1e-5).fit(X)
                b=GaussianMixture(n_components=k,random_state=73,n_init=2,reg_covar=1e-5).fit(X)
                if a.converged_ and b.converged_:add(f'Gaussian mixture · {k}',a.predict(X),b.predict(X))
            except ValueError:pass
    for eps in [.35,.6,.9,1.2]:
        a=DBSCAN(eps=eps,min_samples=max(3,min(10,n//30)),n_jobs=1).fit_predict(X)
        # Order perturbation measures sensitivity without forcing noise into a segment.
        perm=np.random.default_rng(73).permutation(n); b=np.empty(n,dtype=int)
        b[perm]=DBSCAN(eps=eps,min_samples=max(3,min(10,n//30)),n_jobs=1).fit_predict(X[perm])
        add(f'DBSCAN · ε {eps}',a,b)
    if not candidates:raise ValueError('No stable-size grouping found. Keep RFM segments; there is insufficient evidence for clustering.')
    candidates.sort(key=lambda c:c[0],reverse=True); _,name,labels,sil,stable,coverage=candidates[0]
    # Canonical cluster numbering by average customer value makes exports reproducible.
    groups=sorted(set(labels)-{-1},key=lambda g:-float(values[labels==g,2].mean()))
    mapping={g:i+1 for i,g in enumerate(groups)}
    summary=[]
    names=['Days since purchase','Orders','Revenue' if 'Revenue' in rows[0] else 'Quantity']
    population=np.median(values,axis=0)
    for g in groups:
        median=np.median(values[labels==g],axis=0)
        differences=np.median(X[labels==g],axis=0)-np.median(X,axis=0)
        axis=int(np.argmax(np.abs(differences)))
        descriptions=[['More recent purchases','Longer since purchase'],['Fewer orders','More orders'],
                      ['Lower '+names[2].lower(),'Higher '+names[2].lower()]]
        summary.append({'Cluster':f'Group {mapping[g]}','Pattern':descriptions[axis][int(differences[axis]>0)] if abs(differences[axis])>.05 else 'Near the overall median',
                        'Accounts':int((labels==g).sum()),'Customers':int((labels==g).sum()),
                        **{k:float(v) for k,v in zip(names,median)}})
    mask=labels>=0
    overlap=float(adjusted_rand_score([rows[i].get('Segment','') for i in np.flatnonzero(mask)],labels[mask]))
    return {'model':name,'overlap':overlap,'population':{k:float(v) for k,v in zip(names,population)},'weak':sil<.25 or stable<.8,
      'summary':summary,'rows':[{**r,'Cluster':f'Group {mapping[g]}' if g>=0 else 'Noise / unassigned'} for r,g in zip(rows,labels)],
      'comparison':[{'Model':c[1],'Silhouette':c[3],'Seed / order agreement':c[4],'Assigned %':100*c[5]} for c in candidates],
      'notes':['Log1p transformed RFM features are standardized before fitting. Fixed seeds make runs reproducible.',
      'Model selection uses silhouette × assigned fraction; clusters need at least three customers and at least 80% coverage.',
      'Noise remains unassigned. Group numbers describe similarities, not customer importance or proven churn probabilities.',
      'A silhouette below 0.25 or seed/order agreement below 0.8 is exploratory; use RFM for decisions.']}

def planning(req):
    from scipy.stats import norm
    from scipy.optimize import milp, Bounds, LinearConstraint, minimize
    items=req['items']; opts=req['options']; n=len(items)
    if not 1<=n<=500:raise ValueError('Plan 1–500 SKU / warehouse combinations at a time.')
    service=float(opts.get('service',95))/100; review_days=int(opts.get('reviewDays',7)); days=int(opts.get('days',56))
    if not .8<=service<=.999 or not 1<=review_days<=90 or not 7<=days<=366:raise ValueError('Invalid planning controls.')
    z=float(norm.ppf(service)); plans=[]; schedules=[]; warns=[]
    for r in items:
        vals=[r.get(k) for k in ['mean','std','lead','leadStd']]
        if any(v is None or not math.isfinite(v) or v<0 for v in vals):raise ValueError('Invalid demand or lead-time inputs.')
        mu,sd,lead,lead_sd=vals; period=math.ceil(lead)+review_days
        # Independent daily demand and lead time: Var(D_L)=E[L] Var(D)+E[D]^2 Var(L).
        sigma=math.sqrt(period*sd**2+(mu*lead_sd)**2)
        ss=r.get('policyBuffer', z*sigma)
        if not math.isfinite(ss) or ss<0:raise ValueError('Invalid safety-stock policy.')
        target=math.ceil(mu*period+ss)
        onhand=r.get('stock'); inbound=float(r.get('onOrder',0)); backlog=float(r.get('backorders',0)); due=r.get('dueDays')
        if onhand is not None and (not math.isfinite(onhand) or onhand<0):raise ValueError('Stock must be nonnegative.')
        status='Stock needed' if onhand is None else 'Ready'
        if r.get('conflict'):status='Resolve stock conflict';onhand=None
        if inbound and due is None:status='Inbound due date needed'
        if r.get('observations')==0:status='Demand history needed on or before stock date'
        pack=int(r.get('pack',1)); moq=float(r.get('moq',0)); cap=r.get('capacity');cost=r.get('cost')
        if pack<1 or moq<0:raise ValueError('Pack size must be a positive integer; MOQ must be nonnegative.')
        position=None if onhand is None else onhand+inbound-backlog
        arrival=max(1,math.ceil(lead))
        receipt_day=max(1,math.ceil(due)) if inbound and due is not None else None
        opening=onhand-backlog if onhand is not None else None
        raw=0
        reason=status
        deadline=None
        if status=='Ready':
            # Receipts arrive before daily demand. Size today's order to cover each
            # reachable day through the next review's arrival, including the buffer.
            def baseline(day):
                return opening+(inbound if receipt_day and receipt_day<=day else 0)-day*mu
            need_day=next((d for d in range(1,period+1) if baseline(d)<ss-1e-9),None)
            shortage_day=0 if opening<0 else next((d for d in range(1,period+1) if baseline(d)<-1e-9),None)
            raw=max(0,math.ceil(max(ss-baseline(d) for d in range(arrival,period+1))-1e-9))
            if shortage_day is not None and shortage_day<arrival:
                reason='Expedite · shortage before arrival'
            elif shortage_day is not None:reason='Prevent stockout'
            elif need_day is not None:reason='Restore safety stock'
            else:reason='Covered through review'
            if raw or shortage_day is not None:
                deadline=0 if shortage_day is not None and shortage_day<arrival else max(0,(need_day or arrival)-arrival)

        need=math.ceil(max(raw,moq)/pack)*pack if raw>0 else 0
        capacity=math.floor(cap/pack)*pack if cap is not None else need
        order=min(need,capacity)
        if order and order<moq:order=0
        if status!='Ready':order=0
        if status=='Ready' and order<need:status='Supplier capacity shortfall'
        elif status=='Ready':status='Order now' if order else ('Expedite existing supply' if reason.startswith('Expedite') else ('Review buffer timing' if reason=='Restore safety stock' else 'Covered'))
        eoq=math.sqrt(2*mu*365*float(opts.get('orderCost',50))/(cost*float(opts.get('holding',25))/100)) if cost and mu else None
        plans.append({'Item':r['item'],'Warehouse':r['location'] or 'Unspecified','Supplier':r.get('supplier') or 'Unassigned',
          'Planning date':r.get('planningDate'),'Date basis':r.get('dateBasis'),'Status':status,'Reason':reason,'Order by day':deadline,'Planned arrival day':arrival,'Inbound due day':receipt_day,'Protection days':period,'Daily demand':mu,'Daily SD':sd,'Lead days':lead,'Lead SD':lead_sd,'On hand':onhand,'Inbound':inbound,
          'Backorders':backlog,'Inventory position':position,'Safety stock':math.ceil(ss),'Order-up-to':target,
          'Unconstrained need':need,'Order units':order,'Pack':pack,'MOQ':moq,'Unit cost':cost,'Order cost':order*cost if cost else None,
          'EOQ reference':eoq,'_sigma':sigma,'_r':r})
    # Optional global cash allocation is a mixed-integer program: integer packs and binary order activation.
    budget=opts.get('budget'); optstatus='No budget constraint'; gap=None
    eligible=[i for i,p in enumerate(plans) if p['Order units']>0]
    if budget is not None:
        budget=float(budget)
        if not math.isfinite(budget) or budget<0:raise ValueError('Budget must be nonnegative.')
        if any(plans[i]['Unit cost'] is None or plans[i]['Unit cost']<=0 for i in eligible):
            raise ValueError('Budget optimization needs an explicit positive Unit Cost for every candidate. Selling price is not purchase cost.')
        m=len(eligible)
        if m:
            costs=np.array([plans[i]['Unit cost']*plans[i]['Pack'] for i in eligible]); upper=np.array([plans[i]['Order units']//plans[i]['Pack'] for i in eligible])
            lower=np.array([max(1,math.ceil(plans[i]['MOQ']/plans[i]['Pack'])) for i in eligible])
            weights=np.array([max(1e-6,plans[i]['_r'].get('priority',1)) for i in eligible])
            objective=np.r_[-weights/np.maximum(upper,1),np.zeros(m)]
            A=np.zeros((1+2*m,2*m));A[0,:m]=costs
            for j in range(m):A[1+j,j]=1;A[1+j,m+j]=-upper[j];A[1+m+j,j]=-1;A[1+m+j,m+j]=lower[j]
            res=milp(objective,integrality=np.ones(2*m),bounds=Bounds(np.zeros(2*m),np.r_[upper,np.ones(m)]),
              constraints=LinearConstraint(A,np.full(1+2*m,-np.inf),np.r_[budget,np.zeros(2*m)]),options={'time_limit':15,'mip_rel_gap':.001})
            if res.x is None:raise ValueError('No feasible budget allocation returned. Reduce the portfolio or revise constraints.')
            x=np.rint(res.x[:m]); total=float(x@costs)
            if abs(res.x[:m]-x).max()>1e-5 or total>budget+1e-6 or (x<0).any() or (x>upper).any() or any(0<v<lo for v,lo in zip(x,lower)):
                raise ValueError('Optimizer result failed independent constraint validation; no allocation shown.')
            gap=float(res.mip_gap) if getattr(res,'mip_gap',None) is not None else None
            optstatus='Optimal within 0.1% tolerance' if res.success else 'Feasible time-limited solution'
            for j,i in enumerate(eligible):
                p=plans[i];p['Order units']=int(x[j])*p['Pack'];p['Order cost']=p['Order units']*p['Unit cost']
                if p['Order units']<p['Unconstrained need']:p['Status']='Partially funded' if p['Order units'] else 'Unfunded'
    # Simulate only the proposed order and known inbound. Do not imply repeated orders obey a one-time budget.
    for p in plans:
        r=p['_r']; balance=p['On hand']
        if r.get('observations')==0 or balance is None or (r.get('onOrder',0) and r.get('dueDays') is None):continue
        balance-=r.get('backorders',0); arrival=max(1,math.ceil(r['lead'])); known=max(1,math.ceil(r.get('dueDays') or 1))
        first=0 if balance<0 else None; received=0
        for day in range(1,days+1):
            receipt=(p['Order units'] if day==arrival else 0)+(r.get('onOrder',0) if day==known else 0)
            balance+=receipt-r['mean'];received+=receipt
            if balance<0 and first is None:first=day
            if day==1 or day==first or day==arrival or day==known or day%7==0 or day==days:
                schedules.append({'Item':r['item'],'Warehouse':p['Warehouse'],'Day':day,'Receipts since last row':received,'Projected balance':balance,'Expected backlog':max(0,-balance)})
                received=0
        p['First shortage day']=first
    out=[{k:v for k,v in p.items() if not k.startswith('_')} for p in plans]
    return {'review':out,'schedule':schedules,'solver':optstatus,'gap':gap,'spend':sum(p['Order cost'] or 0 for p in plans),
      'notes':['Periodic-review order-up-to policy. Service target is cycle service probability, not fill rate.',
      'Daily mean and sample deviation include zero-demand days in the selected window. Demand and lead-time variation are assumed independent.',
      'Locations are planned separately; inventory is never silently pooled. Choose a supplier before relying on its lead time or constraints.',
      'Projection includes only this purchase decision and dated inbound, with constant mean demand and backorders carried forward. Re-plan at the next review.',
      'Budget allocation maximizes priority-weighted fraction of requested packs. MOQ, pack, capacity and budget are checked after solving.',
      'Normal safety-stock approximation is less reliable for intermittent or strongly seasonal demand; review these items separately.']+warns}

def safety_portfolio(req):
    from scipy.stats import norm
    from scipy.optimize import minimize, brentq
    items=req['items'];opts=req['options'];target=float(opts.get('fillTarget',95))/100
    if not .8<=target<=.99:raise ValueError('Portfolio fill target must be 80–99%.')
    if not 1<=len(items)<=200:raise ValueError('Optimize up to 200 SKU / warehouse combinations at a time.')
    mu=np.array([r['mean'] for r in items],float);sd=np.array([r['std'] for r in items],float)
    lead=np.array([math.ceil(r['lead'])+opts.get('reviewDays',7) for r in items],float); lsd=np.array([r['leadStd'] for r in items],float)
    cost=np.array([r.get('cost') or 0 for r in items],float)
    if (cost<=0).any():raise ValueError('Safety-stock cost optimization requires positive Unit Cost for every item.')
    if mu.sum()<=0:raise ValueError('Positive demand is required.')
    sigma=np.sqrt(lead*sd**2+(mu*lsd)**2); Q=np.maximum(mu*opts.get('reviewDays',7),1)
    w=mu/mu.sum();holding=cost*opts.get('holding',25)/100
    def fill(ss):
        z=ss/np.maximum(sigma,1e-12)
        shortage=sigma*(norm.pdf(z)-z*norm.sf(z))
        return np.maximum(0,1-shortage/Q)
    def constraint(ss):return float(w@fill(ss)-target)
    start=np.where(sigma>0,2.33*sigma,0)
    res=minimize(lambda ss:float(ss@holding),start,method='SLSQP',bounds=[(0,max(1,8*s)) for s in sigma],constraints=[{'type':'ineq','fun':constraint}],options={'maxiter':500,'ftol':1e-8})
    if not res.success or constraint(res.x)<-1e-6:raise ValueError('No converged feasible safety-stock solution. No allocation applied.')
    ss=np.ceil(np.maximum(0,res.x));achieved=float(w@fill(ss))
    if achieved+1e-8<target:raise ValueError('Rounded solution failed service validation.')
    return {'rows':[{'Item':r['item'],'Warehouse':r['location'] or 'Unspecified','Safety units':int(s),'Approx. item fill %':float(f*100),'Annual buffer holding cost':float(s*c)} for r,s,f,c in zip(items,ss,fill(ss),holding)],
      'achieved':achieved*100,'cost':float(ss@holding),'notes':['Proposed buffers take effect only when you apply them to Planned Orders.',
      'Normal-loss approximation: expected shortage = σ[φ(z) − z(1−Φ(z))]; item fill ≈ 1 − expected shortage / review-cycle quantity.',
      'Demand-weighted portfolio target can leave individual items below target. Inspect each item before adopting the allocation.',
      'Assumes independent stationary demand, backorders, and normal protection-period demand; not a certified service guarantee.']}

def policy_review(req):
    items=req['items']
    if len({r.get('unit','') for r in items})!=1:
        raise ValueError('Choose items with a common demand unit for a portfolio fill-rate target.')
    if any(r.get('observations')==0 or r.get('conflict') or r.get('stock') is None or (r.get('onOrder') and r.get('dueDays') is None) for r in items):
        raise ValueError('Resolve missing demand history, stock balances, conflicting snapshots or undated receipts before comparing portfolio policies.')
    policy=safety_portfolio(req)
    before=planning(req)
    adjusted=[dict(item,policyBuffer=row['Safety units']) for item,row in zip(items,policy['rows'])]
    after=planning(dict(req,items=adjusted))
    for row,old,new in zip(policy['rows'],before['review'],after['review']):
        row.update({'Current buffer':old['Safety stock'],'Current order':old['Order units'],
                    'Proposed order':new['Order units'],'Order change':new['Order units']-old['Order units']})
    policy['plan']=after
    return policy

def run_json(payload):
    req=json.loads(payload)
    fn={'forecast':forecasting,'cluster':clustering,'plan':planning,'safety':safety_portfolio,'policy':policy_review}.get(req.get('task'))
    if fn is None:raise ValueError('Unknown analysis task.')
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        result=fn(req)
    return json.dumps(result,allow_nan=False)

"""Paired study of simulated throughput for selected synthetic instances."""
import statistics
from app.simulation.models import Layout, SimulationConfig
from app.simulation.engine import run_simulation


def layout_for(case, assignment, machines):
    # Synthetic task ids follow a true topological order by construction.
    # Tasks retain processing time and identity at their selected destination.
    stations=[]
    for s, station in enumerate(case['stations']):
        ops=[dict(name=t['id'],cycle_time=t['seconds'],operators_required=0)
             for t in case['tasks'] if assignment[t['id']]==s]
        stations.append(dict(id=station['id'],name=station['id'],x=200*(s+1),y=100,
                             cycle_time=sum(t['cycle_time'] for t in ops),operations=ops,
                             num_machines=machines[s],operators_required=0,
                             reliability=100*station['availability'],variability=.15,
                             has_machine=True,line_ids=['line']))
    ids=['in',*(s['id'] for s in stations),'out']
    return Layout.model_validate(dict(
        lines=[dict(id='line',name='Synthetic line',takt_time=case['takt'])],
        sources=[dict(id='in',name='Source',x=0,y=100,arrival_rate=1.05*3600/case['takt'],
                      variability=.12,line_id='line')],
        stations=stations,
        sinks=[dict(id='out',name='Sink',x=200*len(ids),y=100,line_id='line')],
        connections=[dict(id=f'c{i}',source_id=a,target_id=b) for i,(a,b) in enumerate(zip(ids,ids[1:]))]))


def evaluate(case, assignment, machines, seeds, arrival_multiple=1.05):
    original={t['id']:t['origin'] for t in case['tasks']}
    before=layout_for(case,original,[s['current'] for s in case['stations']])
    after=layout_for(case,assignment,machines)
    target=3600/case['takt']
    for layout in (before,after):
        layout.sources[0].arrival_rate=arrival_multiple*target
    pairs=[]
    for seed in seeds:
        config=SimulationConfig(duration_seconds=7200,warmup_seconds=600,
                                target_throughput=target,takt_time=case['takt'],operator_count=1,seed=seed)
        a=run_simulation(before,config).throughput
        b=run_simulation(after,config).throughput
        pairs.append(dict(seed=seed,before=a,after=b,paired_difference=b-a,
                          before_met_target=a>=target,after_met_target=b>=target))
    measures=lambda key:[p[key] for p in pairs]
    a,b=statistics.mean(measures('before')),statistics.mean(measures('after'))
    return dict(pairs=pairs,before_mean=a,after_mean=b,delta_pct=100*(b-a)/a if a else None,
                paired_difference_mean=b-a,paired_difference_variance=statistics.variance(measures('paired_difference')),
                arrival_multiple=arrival_multiple,target_per_hour=target,before_target_count=sum(measures('before_met_target')),
                after_target_count=sum(measures('after_met_target')),
                within_screening_tolerance_count=sum(p['after']>=.995*p['before'] for p in pairs),
                duration_seconds=7200,warmup_seconds=600,operator_pool=1,
                baseline_machines=sum(s['current'] for s in case['stations']),proposed_machines=sum(machines))

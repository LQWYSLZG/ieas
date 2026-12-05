"""Solve and validate the FORGEYI A/B/C/D experiments with the product solver."""
import argparse
import csv
import hashlib
import json
import platform
import re
import subprocess
import sys
from importlib.metadata import version
from pathlib import Path

ROOT=Path(__file__).resolve().parent
SITE=ROOT.parents[1]
sys.path.insert(0,str(SITE/'backend'))

from check_solution import enumerate_reference, verify
from simulate_pairs import evaluate
from app.optimization.study_solver import solve
import pulp


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value,indent=2,allow_nan=False)+'\n')


def write_csv(path, rows):
    if rows:
        with path.open('w', newline='') as handle:
            writer=csv.DictWriter(handle,fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)


def run(args):
    output=args.output
    output.mkdir(exist_ok=True,parents=True)
    binary=pulp.PULP_CBC_CMD().path
    banner=subprocess.run([binary,'-version','-quit'],capture_output=True,text=True,check=True).stdout
    solver_ver=re.search(r'Version:\s*([^\s]+)',banner).group(1)
    try:
        sha=subprocess.check_output(['git','rev-parse','HEAD'],cwd=SITE,text=True,stderr=subprocess.DEVNULL).strip()
    except (OSError,subprocess.CalledProcessError):
        sha=None
    input_paths=sorted(args.directory.glob('*.json'))
    if not input_paths:
        raise SystemExit('No input cases found')
    source_paths=[*ROOT.glob('*.py'),SITE/'backend/app/simulation/engine.py',SITE/'backend/app/simulation/models.py',
                  SITE/'backend/app/optimization/study_solver.py']
    write_json(output/'environment.json',dict(base_commit=sha,python=sys.version,platform=platform.platform(),
        cpu=platform.machine(),pulp=version('pulp'),simpy=version('simpy'),cbc=solver_ver,cbc_sha256=checksum(Path(binary)),
        per_solve_limit_s=args.limit, paired_seeds=list(range(12001,12021)),
        input_sha256={p.name:checksum(p) for p in input_paths},
        source_sha256={str(p.relative_to(SITE)):checksum(p) for p in sorted(source_paths)}))
    rows=[]
    details={}
    for path in input_paths:
        case=json.loads(path.read_text())
        case_id=case['instance_id']
        n,k=len(case['tasks']),len(case['stations'])
        reference=enumerate_reference(case) if n<=8 else None
        results={}
        print(f'{case_id} ({n} tasks, {k} stations)',flush=True)
        for variant in 'ABCD':
            lp=solve(case,variant,time_limit_s=args.limit,relaxation=True)
            mip=solve(case,variant,time_limit_s=args.limit)
            if lp['status']!='lp_optimal':
                raise RuntimeError(f'{case_id}/{variant}: unexpected relaxation status {lp["status"]}')
            incumbent=mip.get('objective')
            machines=mip.get('machine_total')
            verified=None
            simulation=None
            if incumbent is not None:
                actual=verify(case,mip['assignment'],mip['machines'])
                verified=True
                if actual!=(machines,mip['moves']) or abs(incumbent-((n+1)*actual[0]+actual[1]))>1e-5:
                    raise ValueError(f'{case_id}/{variant}: inconsistent reported objective')
                if mip['status']=='optimal' and reference and actual!=(reference['opt_machines'],reference['opt_moves']):
                    raise ValueError(f'{case_id}/{variant}: mismatch with complete enumeration')
                if variant=='B' and case_id in {'tiny-5-3','syn-08-3-17'}:
                    simulation=evaluate(case,mip['assignment'],mip['machines'],range(12001,12021))
            lpbound=lp.get('objective')
            if lpbound is not None and incumbent is not None and lpbound>incumbent+1e-4:
                raise ValueError(f'{case_id}/{variant}: invalid lower bound')
            if variant in 'BCD' and results[chr(ord(variant)-1)]['lp']['objective'] > lpbound+1e-4:
                raise ValueError(f'{case_id}/{variant}: relaxation weakened')
            if variant=='D' and abs(results['C']['lp']['objective']-lpbound)>1e-4:
                raise ValueError(f'{case_id}: warm start changed LP')
            results[variant]=dict(lp=lp,mip=mip)
            if simulation is not None:
                results[variant]['simulation']=simulation
            row=dict(instance_id=case_id,task_count=n,station_count=k,seed=case['seed'],variant=variant,
                     time_limit_s=args.limit,solver='CBC',solver_version=solver_ver,runtime_s=mip.get('runtime_s'),
                     lp_relax_bound=lpbound,mip_incumbent=incumbent,mip_best_bound=mip.get('best_bound'),
                     gap_pct=mip.get('gap_pct'),node_count=mip.get('nodes'),status=mip['status'],machine_total=machines,
                     operator_assumption='fixed pool; automated tasks',moves=mip.get('moves'),cuts_added=mip.get('cuts_added'),
                     warm_start_valid=mip.get('warm_start_valid'),throughput_before_mean=simulation and simulation['before_mean'],
                     throughput_after_mean=simulation and simulation['after_mean'],throughput_delta_pct=simulation and simulation['delta_pct'],
                     paired_seeds='12001-12020' if simulation else None,assumptions_valid=verified,commit_sha=sha,
                     constraint_count=lp.get('constraints'),variable_count=lp.get('variables'),
                     lp_gap_to_incumbent_pct=100*(incumbent-lpbound)/abs(incumbent) if incumbent and lpbound is not None else None)
            rows.append(row)
            print(f"  {variant}: {mip['status']}, LP={lpbound}, integer={incumbent}, seconds={mip['runtime_s']:.3f}",flush=True)
        optima={r['mip']['objective'] for r in results.values() if r['mip']['status']=='optimal'}
        if len(optima)>1:
            raise ValueError(f'{case_id}: certified optima differ')
        details[case_id]=dict(reference=reference,variants=results)
        write_csv(output/'benchmark.csv',rows)
        write_json(output/'solutions.json',details)
    pair_rows=[dict(instance_id=name,variant=variant,**p) for name,case in details.items()
               for variant,r in case['variants'].items() if 'simulation' in r for p in r['simulation']['pairs']]
    write_csv(output/'paired_simulation.csv',pair_rows)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--directory',type=Path,default=ROOT/'data')
    parser.add_argument('--output',type=Path,default=ROOT/'outputs')
    parser.add_argument('--limit',type=int,default=20)
    run(parser.parse_args())

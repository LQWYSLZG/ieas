"""Secondary sensitivity run for the two nominated layouts at 150% offered load."""
import argparse
import json
from pathlib import Path

from run_experiments import ROOT, write_csv, write_json
from simulate_pairs import evaluate


def run(data, output):
    measured=json.loads((output/'solutions.json').read_text())
    rows=[]
    summaries={}
    for name in ('tiny-5-3','syn-08-3-17'):
        case=json.loads((data/(name+'.json')).read_text())
        result=measured[name]['variants']['B']['mip']
        summary=evaluate(case,result['assignment'],result['machines'],range(12001,12021),
                         arrival_multiple=1.50)
        for row in summary.pop('pairs'):
            rows.append(dict(instance_id=name,variant='B',arrival_multiple=1.5,**row))
        summaries[name]=summary
    write_csv(output/'stress_paired_simulation.csv',rows)
    write_json(output/'stress_summary.json',summaries)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--directory',type=Path,default=ROOT/'data')
    parser.add_argument('--output',type=Path,default=ROOT/'outputs')
    args=parser.parse_args()
    run(args.directory,args.output)

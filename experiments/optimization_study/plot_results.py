"""Render bounds and measured CBC solve times from benchmark.csv only."""
import argparse
import csv
from collections import defaultdict
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent


def plot(path, output):
    cases = defaultdict(dict)
    with path.open() as stream:
        for row in csv.DictReader(stream):
            cases[row['instance_id']][row['variant']] = row
    cases = dict(sorted(cases.items(),key=lambda pair:(int(pair[1]['A']['task_count']),pair[0])))
    labels = list(cases)
    width = .18
    fig, axes = plt.subplots(2, 1, figsize=(12, 8.5), sharex=True, constrained_layout=True)
    colors = ['#366698','#de872d','#40866d','#80639e']
    for index, (variant,color) in enumerate(zip('ABCD', colors)):
        data=[case[variant] for case in cases.values()]
        positions=[i + (index-1.5)*width for i in range(len(labels))]
        # For comparability each LP uses the best verified incumbent observed on that instance.
        gaps=[]
        for case,row in zip(cases.values(),data):
            incumbent=min(float(r['mip_incumbent']) for r in case.values() if r['mip_incumbent'])
            gaps.append(100*(incumbent-float(row['lp_relax_bound']))/incumbent)
        axes[0].bar(positions,gaps,width,color=color,label=variant)
        axes[1].scatter(positions,[float(row['runtime_s']) for row in data],marker='o',s=32,
                        c=color,label=variant)
        for x,row in zip(positions,data):
            if row['status']!='optimal':
                axes[1].scatter([x],[float(row['runtime_s'])],marker='x',color='black',s=32)
    axes[0].set_ylabel('LP gap to best observed incumbent (%)')
    axes[0].set_title('Relaxation strength and solve time across identical serial-line instances',loc='left')
    axes[0].legend(title='Formulation',ncols=4)
    axes[1].set_ylabel('CBC solve and model build (s, log scale)')
    axes[1].set_yscale('log')
    axes[1].set_xticks(range(len(labels)),[s.replace('syn-','').replace('otto-20-1-adapted','Otto 20/1') for s in labels],
                       rotation=28,ha='right')
    axes[1].set_xlabel('Instance (synthetic labels give tasks, stations and seed)')
    for ax in axes:
        ax.set_axisbelow(True)
        ax.grid(axis='y',color='#d9e0e4',linewidth=.7)
        ax.spines[['top','right']].set_visible(False)
    output.parent.mkdir(parents=True,exist_ok=True)
    fig.savefig(output,dpi=175)
    plt.close(fig)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--csv',type=Path,default=ROOT/'outputs/benchmark.csv')
    parser.add_argument('--output',type=Path,default=ROOT/'plots/bounds-and-runtime.png')
    args=parser.parse_args()
    plot(args.csv,args.output)

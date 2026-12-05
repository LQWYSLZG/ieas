"""Build reproducible FORGEYI serial-line study cases. Indices are zero-based."""
import argparse
import hashlib
import io
import json
import random
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OTTO_URL = 'https://assembly-line-balancing.de/wp-content/uploads/2017/01/SALBP_benchmark.zip'
OTTO_MEMBER = 'small data set_n=20/instance_n=20_1.alb'
OTTO_SHA = 'f47d4df09b90cae0c13cfc06a1af909dd732cc0d899660c8fcbd78ba4c7b1bc5'


def save(case, directory):
    directory.mkdir(exist_ok=True, parents=True)
    (directory / (case['instance_id'] + '.json')).write_text(json.dumps(case, indent=2) + '\n')


def stations(maxima):
    return [dict(id=f'S{s+1}', min=1, max=maximum, current=maximum, availability=1)
            for s, maximum in enumerate(maxima)]


def synthetic(n, k, seed):
    rng = random.Random(seed)
    takt, util = 60, .85
    tasks = []
    for i in range(n):
        origin = i*k//n
        # Adjacent alternatives are typical; some tasks require a fixed workstation.
        eligible = [s for s in range(k) if s == origin or
                    (abs(s-origin) <= 2 and rng.random() < .78)]
        if i == 0 or i == n-1:
            eligible = [origin]
        tasks.append(dict(id=f'T{i+1:02}', seconds=rng.randint(10, 29), origin=origin, eligible=eligible))
    arcs = [[t['id'], tasks[j]['id']] for i,t in enumerate(tasks) for j in range(i+1,n)
            if rng.random() < min(.40, 2.6/n)]
    proposed = [1 + (sum(t['seconds'] for t in tasks if t['origin']==s)-1)//51 for s in range(k)]
    maxima = proposed.copy()
    if seed == 31:  # relaxed: one spare server in every station, no restrictive facility cap
        maxima = [v+1 for v in maxima]
    else:  # tighter: furnish one spare in half the stations, cap the line at initial need
        for s in range(seed%2,k,2):
            maxima[s] += 1
    return dict(instance_id=f'syn-{n:02}-{k}-{seed}', source='Synthetic',
                seed=seed, tasks=tasks, stations=stations(maxima), precedences=arcs,
                takt=takt, util=util, cap=sum(maxima) if seed==31 else sum(proposed),
                machine_weight=1)


def tiny():
    # Original workloads 10, 2, 6. Moving one four-second task from S1
    # to S2 gives 6, 6, 6, each covered by one server at eight seconds.
    origins=[0,0,1,2,2]
    times=[6,4,2,3,3]
    tasks=[dict(id=f'T{i+1}',seconds=t,origin=o,eligible=list(range(3)))
           for i,(o,t) in enumerate(zip(origins,times))]
    tasks[0]['eligible']=[0]
    tasks[-1]['eligible']=[2]
    return dict(instance_id='tiny-5-3', source='Synthetic hand-check', seed=None,
                tasks=tasks, stations=stations([2,1,1]),
                precedences=[['T1','T3'],['T2','T4'],['T3','T5'],['T4','T5']],
                takt=10, util=.80, cap=4, machine_weight=1)


def read_otto(path):
    with zipfile.ZipFile(path) as outer:
        inner=outer.read('small data set_n=20.zip')
    with zipfile.ZipFile(io.BytesIO(inner)) as folder:
        raw=folder.read(OTTO_MEMBER)
    if hashlib.sha256(raw).hexdigest() != OTTO_SHA:
        raise ValueError('Otto ALB checksum differs; verify the source before comparison.')
    sections={}
    for line in raw.decode('ascii').splitlines():
        line=line.strip()
        if line.startswith('<'):
            section=line.strip('<>')
            sections[section]=[]
        elif line:
            sections[section].append(line)
    n=int(sections['number of tasks'][0])
    tasks=[dict(id=f'T{i:02}', seconds=seconds, origin=(i-1)*3//n, eligible=[0,1,2])
           for i,seconds in (map(int,v.split()) for v in sections['task times'])]
    arcs=[[f'T{int(t):02}' for t in arc.split(',')] for arc in sections['precedence relations']]
    return dict(instance_id='otto-20-1-adapted', source='Otto et al. 2013 / adapted',
                source_member=OTTO_MEMBER, source_sha256=OTTO_SHA, seed=None,
                tasks=tasks, stations=stations([2,2,2]), precedences=arcs,
                takt=int(sections['cycle time'][0]), util=.85, cap=6, machine_weight=1)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--directory', type=Path, default=ROOT/'data')
    parser.add_argument('--otto-archive',type=Path,
                        help='Path to the official SALBP_benchmark.zip; field checksum verified')
    parser.add_argument('--download-otto',action='store_true',help='Read the official ZIP in memory')
    args=parser.parse_args()
    save(tiny(),args.directory)
    for n,k in [(8,3),(16,4),(24,6)]:
        for seed in [17,31,47]:
            save(synthetic(n,k,seed),args.directory)
    if args.otto_archive or args.download_otto:
        archive=args.otto_archive
        if args.download_otto and not archive:
            with urllib.request.urlopen(OTTO_URL,timeout=45) as response:
                archive=io.BytesIO(response.read())
        save(read_otto(archive),args.directory)

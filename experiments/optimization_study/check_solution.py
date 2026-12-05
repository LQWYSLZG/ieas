"""Independent direct feasibility check and exhaustive tiny-case reference.

Only the Python standard library is used. Does not import the MILP builder.
"""
from itertools import combinations, product
from math import ceil


def workloads(case, assignment):
    if set(assignment) != {t['id'] for t in case['tasks']}:
        raise ValueError('Missing or unknown task identity')
    loads = [0.] * len(case['stations'])
    for task in case['tasks']:
        station = assignment[task['id']]
        if type(station) is not int or station not in task['eligible']:
            raise ValueError('Assignment outside task domain')
        loads[station] += task['seconds']
    if any(work <= 0 for work in loads):
        raise ValueError('Empty station, or invalid task duration')
    if any(assignment[a] > assignment[b] for a,b in case['precedences']):
        raise ValueError('Precedence violation')
    return loads


def verify(case, assignment, machines):
    loads = workloads(case,assignment)
    if len(machines) != len(loads) or any(type(m) is not int for m in machines):
        raise ValueError('Missing or noninteger station server count')
    if case['cap'] is not None and sum(machines) > case['cap']:
        raise ValueError('Facility machine cap violated')
    for station, n, work in zip(case['stations'], machines, loads):
        if not station['min'] <= n <= station['max']:
            raise ValueError('Station bounds violated')
        if work > n * case['takt'] * station['availability'] * case['util'] + 1e-7:
            raise ValueError('Station capacity violated')
    return (sum(machines), sum(assignment[t['id']] != t['origin'] for t in case['tasks']))


def enumerate_reference(case):
    if len(case['tasks']) > 8:
        raise ValueError('Enumeration is limited to at most eight tasks')
    tasks, stations = case['tasks'], case['stations']
    covers=[]
    for s, station in enumerate(stations):
        max_work = case['takt']*case['util']*station['availability']*station['max']
        available=[t for t in tasks if s in t['eligible']]
        for size in [2,3]:
            for group in combinations(available,size):
                if sum(t['seconds'] for t in group) > max_work + 1e-7:
                    covers.append((s,[t['id'] for t in group]))
    optimum=None
    optimal_assignments=0
    feasible=0
    considered=0
    ids=[t['id'] for t in tasks]
    for seq in product(*(t['eligible'] for t in tasks)):
        considered += 1
        assignment=dict(zip(ids,seq))
        compact=all(assignment[a] <= assignment[b] for a,b in case['precedences'])
        cumulative=all(int(assignment[b] <= k) <= int(assignment[a] <= k)
                       for a,b in case['precedences'] for k in range(len(stations)-1))
        if compact != cumulative:
            raise AssertionError('Compact and cumulative disagree on an integer assignment')
        try:
            loads=workloads(case,assignment)
            machines=[max(s['min'],ceil(w/(case['takt']*case['util']*s['availability'])-1e-10))
                      for s,w in zip(stations,loads)]
            objective=verify(case,assignment,machines)
        except ValueError:
            continue
        if any(all(assignment[t] == s for t in group) for s,group in covers):
            raise AssertionError('An integer feasible assignment violates a capacity cover')
        feasible += 1
        if optimum is None or objective < optimum:
            optimum=objective
            optimal_assignments=1
        elif objective==optimum:
            optimal_assignments += 1
    return dict(assignments_enumerated=considered, feasible_assignments=feasible,
                valid_pair_triple_covers=len(covers), opt_machines=optimum[0] if optimum else None,
                opt_moves=optimum[1] if optimum else None, opt_assignment_count=optimal_assignments)

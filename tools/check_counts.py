#!/usr/bin/env python3
"""Audit sessions, counterbalancing lists, and item x cell coverage.

Experimental vignette trials are tagged task=narrative in the data (an internal
code kept for compatibility); practice trials (task=practice) are excluded.

Session rules:
  * Test runs (participant IDs starting with TEST, or is_test_run=true) are skipped.
  * If the same participant ID has several sessions (e.g., the page was reloaded),
    only the FIRST complete, valid session (by session_start_iso) is counted;
    the others are marked as duplicates.
  * DataPipe's .partial.json files (abandoned sessions) are listed, not analysed.

Usage: python3 tools/check_counts.py /path/to/participant_files
Outputs in the current working directory:
  sessions.csv        one row per file, with its status (kept / duplicate / test / ...)
  list_counts.csv     sessions started and completed, and participants kept, by list
  condition_counts.csv, item_cell_counts.csv   counts from kept sessions only
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

PREDICATES = ('looks', 'sounds', 'seems')
ACCESSES = ('both', 'visual_only', 'auditory_only', 'neither')
CELLS = [(p, a) for p in PREDICATES for a in ACCESSES]
BASE_CELL_BY_ITEM = [
    2, 7, 11, 0, 5, 9, 4, 1, 10, 6, 3, 8,
    9, 3, 5, 11, 1, 6, 0, 8, 2, 10, 7, 4,
    4, 10, 0, 6, 8, 2, 11, 5, 7, 3, 1, 9,
]
OUTPUTS = {'sessions.csv', 'list_counts.csv', 'condition_counts.csv', 'item_cell_counts.csv'}


def csv_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def as_true(value):
    return str(value).strip().lower() in ('1', 'true', 'yes')


def write_csv(name, headings, rows):
    with open(name, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(headings)
        w.writerows(rows)


def first_value(rows, key):
    return next((r.get(key) for r in rows if r.get(key) not in (None, '')), '')


def is_test(participant_id, rows):
    return str(participant_id).upper().startswith('TEST') or any(as_true(r.get('is_test_run')) for r in rows)


def find_key(obj, key):
    """First value of `key` anywhere in a parsed JSON structure."""
    if isinstance(obj, dict):
        if obj.get(key) not in (None, ''):
            return obj[key]
        obj = list(obj.values())
    if isinstance(obj, list):
        for item in obj:
            found = find_key(item, key)
            if found not in (None, ''):
                return found
    return ''


def check_session(rows, items):
    """Return (list_id, item_events, complete, problem) for one session's rows."""
    item_events = [r for r in rows if r.get('task') == 'narrative' and r.get('phase') == 'word'
                   and r.get('region') == 'predicate']
    complete = any(r.get('phase') == 'end' and as_true(r.get('completed')) for r in rows)
    if not item_events:
        return None, [], complete, 'no predicate events: stopped before the first vignette'
    lists = {r.get('list_num', '') for r in item_events}
    if len(lists) != 1:
        return None, item_events, complete, f'inconsistent list identifiers {lists}'
    list_id = int(next(iter(lists)))
    if list_id < 0 or list_id >= 12:
        return None, item_events, complete, f'list outside 0..11: {list_id}'
    if not complete:
        return list_id, item_events, False, ''
    ids = [r.get('item_id') for r in item_events]
    if len(ids) != 36 or set(ids) != items:
        return list_id, item_events, True, f'completed with {len(ids)} predicate trials, {len(set(ids))} unique items'
    counts = Counter((r['predicate'], r['access']) for r in item_events)
    if any(counts.get(cell, 0) != 3 for cell in CELLS):
        return list_id, item_events, True, f'list does not contain 3 items in every cell: {counts}'
    for r in item_events:
        num = int(r['item_num'])
        if (r['predicate'], r['access']) != CELLS[(BASE_CELL_BY_ITEM[num - 1] + list_id) % 12]:
            return list_id, item_events, True, f'mismatched assignment for item {num} list {list_id}'
    return list_id, item_events, True, ''


def main():
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 tools/check_counts.py results')
    folder = Path(sys.argv[1])
    files = sorted(p for p in folder.glob('*.csv') if p.name not in OUTPUTS)
    partials = sorted(folder.glob('*.partial.json'))
    if not files and not partials:
        sys.exit('No participant files found in the results directory.')

    qpath = Path(__file__).resolve().parents[1] / 'data' / 'questions.csv'
    items = {q['item_id'] for q in csv_rows(qpath)}
    assert len(items) == 36

    sessions = []  # dicts describing each file
    for path in files:
        try:
            rows = csv_rows(path)
        except Exception as exc:
            sessions.append({'file': path.name, 'status': 'unreadable', 'note': str(exc)})
            continue
        pid = first_value(rows, 'participant_id')
        s = {'file': path.name, 'participant_id': pid, 'session_id': first_value(rows, 'session_id'),
             'session_start_iso': first_value(rows, 'session_start_iso'), 'rows': rows}
        if is_test(pid, rows):
            s.update(status='test run (skipped)', list_num=first_value(rows, 'list_num'),
                     completed=any(as_true(r.get('completed')) for r in rows), note='')
            sessions.append(s)
            continue
        list_id, events, complete, problem = check_session(rows, items)
        s.update(list_num='' if list_id is None else list_id, completed=complete, events=events, note=problem)
        if problem:
            s['status'] = 'needs review'
        elif not complete:
            s['status'] = 'incomplete'
        else:
            s['status'] = 'valid'
        sessions.append(s)

    # Keep the first complete, valid session per participant; mark later ones.
    by_pid = defaultdict(list)
    for s in sessions:
        if s.get('participant_id') and s['status'] in ('valid', 'incomplete', 'needs review'):
            by_pid[s['participant_id']].append(s)
    for pid, group in by_pid.items():
        group.sort(key=lambda s: (s.get('session_start_iso') or '9999', s['file']))
        kept = next((s for s in group if s['status'] == 'valid'), None)
        if kept:
            kept['status'] = 'kept'
        for s in group:
            if len(group) > 1 and s is not kept:
                s['note'] = (s['note'] + '; ' if s['note'] else '') + \
                    f'participant has {len(group)} sessions'
                if s['status'] == 'valid':
                    s['status'] = 'duplicate (later complete session, not counted)'

    for path in partials:
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            pid = find_key(data, 'participant_id')
            start = find_key(data, 'session_start_iso')
        except Exception:
            pid, start = '', ''
        note = 'abandoned session recovered by DataPipe (not analysed)'
        if pid and pid in by_pid:
            note += '; this participant also has another session'
        sessions.append({'file': path.name, 'participant_id': pid, 'session_start_iso': start,
                         'status': 'abandoned (partial)', 'note': note})

    list_stats = defaultdict(lambda: Counter(started=0, complete=0, valid_36=0))
    cell_counts = Counter()
    item_cell_counts = Counter()
    for s in sessions:
        if s['status'] in ('kept', 'valid', 'incomplete', 'needs review') or s['status'].startswith('duplicate'):
            if s.get('list_num') not in ('', None):
                stat = list_stats[int(s['list_num'])]
                stat['started'] += 1
                stat['complete'] += int(bool(s.get('completed')))
        if s['status'] == 'kept':
            list_stats[int(s['list_num'])]['valid_36'] += 1
            for r in s['events']:
                cell = (r['predicate'], r['access'])
                item_cell_counts[(r['item_id'], cell)] += 1
                cell_counts[cell] += 1

    write_csv('sessions.csv', ['file', 'participant_id', 'session_id', 'session_start_iso',
                               'list_num', 'completed', 'status', 'note'],
              [[s.get('file', ''), s.get('participant_id', ''), s.get('session_id', ''),
                s.get('session_start_iso', ''), s.get('list_num', ''), s.get('completed', ''),
                s['status'], s.get('note', '')] for s in sessions])
    write_csv('list_counts.csv', ['list_num', 'sessions_started', 'sessions_complete', 'participants_kept'],
              [[i, *[list_stats[i][k] for k in ('started', 'complete', 'valid_36')]] for i in range(12)])
    write_csv('condition_counts.csv', ['condition_num', 'predicate', 'access', 'n_item_trials_valid'],
              [[i, p, a, cell_counts[(p, a)]] for i, (p, a) in enumerate(CELLS)])
    write_csv('item_cell_counts.csv', ['item_id', 'condition_num', 'predicate', 'access', 'n_valid'],
              [[item, i, p, a, item_cell_counts[(item, (p, a))]] for item in sorted(items)
               for i, (p, a) in enumerate(CELLS)])

    status_counts = Counter(s['status'] for s in sessions)
    print('Files by status:')
    for status, n in sorted(status_counts.items()):
        print(f'  {status}: {n}')
    print('\nList assignments (sessions started / sessions complete / participants kept):')
    for i in range(12):
        st = list_stats[i]
        print(f'  List {i:02d}: {st["started"]:>3} / {st["complete"]:>3} / {st["valid_36"]:>3}')
    vals = [item_cell_counts[(item, cell)] for item in items for cell in CELLS]
    print(f'Item x cell coverage: min={min(vals)}, max={max(vals)} across 432 combinations')
    print('Wrote sessions.csv, list_counts.csv, condition_counts.csv, item_cell_counts.csv.')
    review = [s for s in sessions if s.get('note') and s['status'] != 'test run (skipped)']
    if review:
        print('\nFiles needing review:')
        for s in review:
            print(f'  {s["file"]} [{s["status"]}]: {s["note"]}')


if __name__ == '__main__':
    main()

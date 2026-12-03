"""Read-only QA/QC coverage. Missing evidence never means work is incomplete."""
from collections import Counter, defaultdict
from datetime import date, datetime
import math
from zoneinfo import ZoneInfo

VERSION = 'qaqc-core-applicability-20261204'
STATES = ('complete', 'incomplete', 'unknown', 'earlier')
CORE_METRICS = {'geotech', 'photos', 'pointload'}
CORE_POPULATION = ('Cored holes only: recorded cored hole type (PC / FC / C), positive core size or recovery, '
                   'core photos, geotechnical logging or point-load records. Hole-name suffixes are not used.')
CAT = {'Gas': 'Gas', 'Geotech': 'Geotechnical', 'CQ': 'Coal quality',
       'FI': 'Frictional ignition', 'Spon Comb': 'Spontaneous combustion'}


def day(value):
    if isinstance(value, datetime): return value.date()
    if isinstance(value, date): return value
    raw = str(value or '').strip()
    try:
        if '/' in raw:
            d, m, y = map(int, raw.split('/'))
            return date(y, m, d)
        return date.fromisoformat(raw[:10])
    except (ValueError, TypeError): return None


def flag(value):
    s = str(value).strip().lower()
    if s in ('true', 'yes', 'y', 'complete', 'completed'): return True
    if s in ('false', 'no', 'n', 'incomplete', 'pending', 'not started'): return False
    return None


def evidence(value=None, when=None):
    """A date is completion evidence; an invalid supplied date is not a flag."""
    if when not in (None, ''):
        return (True, day(when)) if day(when) else (None, None)
    return (flag(value), None)


class Report:
    def __init__(self, mode='latest', start=None, end=None, today=None):
        self.mode, self.start, self.end = mode, day(start), day(end)
        self.today = today or datetime.now(ZoneInfo('Australia/Brisbane')).date()
        if mode not in ('latest', 'period', 'asof'): raise ValueError('Unknown report view.')
        if mode != 'latest' and (not self.end or self.end > self.today):
            raise ValueError('Choose an end date no later than today.')
        if mode == 'period' and (not self.start or self.start > self.end):
            raise ValueError('From must be on or before To.')
        self.metrics, self.notes, self.coverage = [], [], []

    def state(self, obs):
        value, completed = obs
        if completed and completed > self.today: return 'unknown'
        if value is None: return 'unknown'
        if self.mode == 'latest': return 'complete' if value else 'incomplete'
        # Current booleans without milestone dates cannot establish past status.
        if not completed: return 'unknown'
        if completed > self.end: return 'incomplete'
        if self.mode == 'period' and completed < self.start: return 'earlier'
        return 'complete'

    def add(self, key, page, title, observations, unit, note='', group=''):
        obs = list(observations)
        counts = Counter(self.state(o) for o in obs)
        total = len(obs)
        self.metrics.append(dict(id=key, page=page, title=title, group=group,
            unit=unit, total=total, counts={s: counts[s] for s in STATES},
            percent=round(100*counts['complete']/total, 1) if total and counts['unknown'] != total else None,
            undated=sum(v is True and d is None for v, d in obs), note=note))

    def finish(self, source):
        return dict(version=VERSION, source=source, mode=self.mode,
            start=self.start.isoformat() if self.start else None,
            end=self.end.isoformat() if self.end else None,
            generated_at=datetime.now(ZoneInfo('Australia/Brisbane')).isoformat(),
            metrics=self.metrics, notes=self.notes, coverage=self.coverage)


def key(row): return tuple(row.get(k) for k in ('source_project', 'borehole', 'version'))


def cored_hole(fields, sheets):
    """Use recorded type and core evidence, never the borehole's name/suffix."""
    hole_type = str(fields.get('BoreholeType') or '').strip().upper()
    if hole_type in ('PC', 'FC', 'C', 'CORED', 'CORE', 'PART CORED', 'PARTIALLY CORED', 'FULLY CORED'):
        return True
    if flag(fields.get('CorePhotos')) is True or flag(fields.get('GeotechLog')) is True:
        return True
    if sheets.get('Point Loads') or sheets.get('RMU & Defects'):
        return True
    def positive(value):
        if isinstance(value, bool): return False
        try: return math.isfinite(float(value)) and float(value) > 0
        except (TypeError, ValueError): return False
    return any(positive(r.get('CoreSize')) or positive(r.get('RecovLength')) or
               bool(str(r.get('RunPhoto') or '').strip()) for r in sheets.get('Drilling', []))


def library_report(headers, records, source, mode='latest', start=None, end=None):
    out = Report(mode, start, end)
    headers = list(headers)
    cement, points, lith, dispatch = defaultdict(list), set(), {}, {}
    sheets = defaultdict(lambda: defaultdict(list))
    for r in records:
        k, f = key(r), r['fields']
        sheets[k][r['sheet']].append(f)
        if r['sheet'] == 'Cementing': cement[k].append(evidence(True, f.get('CementingDate')))
        if r['sheet'] == 'Point Loads': points.add(k)
        sample = str(f.get('SampleNo') or '').strip()
        if sample and r['sheet'] in ('Lithology', 'Sample Dispatch'):
            target = lith if r['sheet'] == 'Lithology' else dispatch
            sk = (*k, sample)
            item = target.setdefault(sk, {'purposes': set(), 'dates': []})
            purpose = str(f.get('SamplePurpose') or '').strip()
            if purpose: item['purposes'].add(purpose)
            if r['sheet'] == 'Sample Dispatch': item['dates'].append(f.get('DispatchDate'))
    core_headers = [h for h in headers if cored_hole(h['fields'], sheets[key(h)])]
    unknown = [(None, None)] * len(headers)
    out.add('pegged', 1, 'Sites pegged', unknown, 'recorded hole versions', 'Pegging is not recorded in this 1Point import.')
    out.add('prepped', 1, 'Sites prepped', unknown, 'recorded hole versions', 'Site preparation is not recorded in this 1Point import.')
    def earliest(items):
        dates = [d for v, d in items if v and d]
        return (True, min(dates)) if dates else ((True, None) if any(v for v, d in items) else (None, None))
    out.add('cemented', 1, 'Cementing recorded', (earliest(cement[key(h)]) for h in headers), 'recorded hole versions', 'A cementing entry is evidence of cementing work, not certification of a complete borehole seal.')
    out.add('rehabbed', 1, 'Boreholes rehabbed', (evidence(when=h['fields'].get('RehabDate')) for h in headers), 'recorded hole versions', 'RehabDate; blank or invalid dates remain unknown.')
    out.add('drilled', 2, 'Drilling completed', (evidence(when=h['fields'].get('CompleteDate')) for h in headers), 'recorded hole versions', 'CompleteDate; missing dates do not prove incomplete drilling.')
    out.add('logged', 2, 'Geophysics log recorded', ((True, None) if any(h['fields'].get('GeophysLog'+str(i)) for i in range(1, 13)) else (None, None) for h in headers), 'recorded hole versions', 'At least one GeophysLog code. Contractor name alone is not logging evidence.')
    out.add('corrected', 2, 'Geophysically corrected', unknown, 'recorded hole versions', 'No confirmed correction-complete status mapping.')
    out.add('approved', 2, 'Data reviewed / approved', unknown, 'recorded hole versions', 'DataStatus F / R / A meanings are unconfirmed.')
    for mid, title, field in [('geotech', 'Geotechnical logging', 'GeotechLog'), ('photos', 'Core photographed', 'CorePhotos')]:
        out.add(mid, 2, title, (evidence(h['fields'].get(field)) for h in core_headers), 'cored borehole versions', CORE_POPULATION+' '+field+' flag; this measures record coverage.')
    out.add('survey', 2, 'Collar surveyed', (evidence(when=h['fields'].get('SurveyDate')) for h in headers), 'recorded hole versions', 'SurveyDate; coordinates alone are not survey completion evidence.')
    out.add('pointload', 2, 'Point-load tests recorded', ((True, None) if key(h) in points else (None, None) for h in core_headers), 'cored borehole versions', CORE_POPULATION+' Test-row presence, not a passed test or signed-off result.')
    # Purpose codes remain raw until the owner supplies a maintained code dictionary.
    groups = defaultdict(list)
    for sk in lith.keys() | dispatch.keys():
        purposes = lith.get(sk, {}).get('purposes', set()) | dispatch.get(sk, {}).get('purposes', set())
        label = next(iter(purposes)) if len(purposes) == 1 else 'Unspecified / conflicting'
        ds = dispatch.get(sk)
        obs = earliest([evidence(True, d) for d in ds['dates']]) if ds else (None, None)
        groups[label].append(obs)
    for label, obs in sorted(groups.items()):
        counts = Counter(out.state(o) for o in obs)
        out.coverage.append(dict(purpose=label, samples=len(obs), counts={s: counts[s] for s in STATES}))
    for group in CAT.values():
        sample_metrics(out, group, [], library=True)
    out.notes += ['Historical site library only. No campaign membership is inferred.',
        'Hole rings measure coverage of recorded hole versions, not compliance against an approved work plan.',
        'Sample purpose codes are not mapped to gas/geotech categories. Raw sample-to-dispatch coverage is available below; missing matches are unknown.',
        'Date views retain undated evidence as unknown. Latest recorded status can show undated positive flags.']
    return out.finish(source)


def sample_metrics(out, group, batches, library=False, gas_results=()):
    prefix = next(k for k, v in CAT.items() if v == group)
    unit = 'recorded batches' if group != 'Gas' else 'recorded canister movements'
    titles = ('Dispatched', 'Received by GeoGAS', 'Gas results available') if group == 'Gas' else (
        ('Dispatched', 'UCS results received', 'Triaxial results received') if group == 'Geotechnical' else ('Dispatched', 'Results received', 'Reviewed / accepted'))
    for i, title in enumerate(titles):
        eligible = [b for b in batches if b.get('obs', {}).get(i, 'missing') != 'na']
        observations = [b.get('obs', {}).get(i, (None, None)) for b in eligible]
        note = 'No confirmed 1Point sample-purpose mapping; choose a campaign register source.' if library else (
            'Required report marked N/A is excluded. Blank evidence remains unknown.' if group == 'Geotechnical' and i else
            'Imported register entries; this is recorded-population coverage, not a planned sample target.')
        if title == 'Reviewed / accepted': note = 'Result receipt is not approval; no dated approval evidence is linked.'
        if group == 'Gas' and i == 2:
            observations = list(gas_results)
            note = 'Numeric results in the gas register. Separate population from canister movements; core date is not a result-received date.'
            unit_here = 'recorded gas assessments'
        else: unit_here = unit
        out.add(prefix+'-'+str(i), 3, title, observations, unit_here, note, group)


def campaign_report(holes, registers, project, source, mode='latest', start=None, end=None):
    out = Report(mode, start, end)
    # A contractor duplicate is not a second physical planned hole.
    by_hole = defaultdict(list)
    for h in holes:
        if str(h.get('status') or '').lower() != 'cancelled': by_hole[str(h['hole_id']).strip()].append(h)
    unknown = [(None, None)] * len(by_hole)
    for mid, title in [('pegged', 'Sites pegged'), ('prepped', 'Sites prepped')]:
        out.add(mid, 1, title, unknown, 'non-cancelled planned holes', 'No authoritative shared completion record is linked. Browser-only notes are not used.')
    linked = defaultdict(list)
    for r in registers:
        if r['kind']=='boreholes' and str(r.get('year') or '')==str(project['year']):
            linked[str(r.get('hole_id') or '').strip()].append(r)
    for mid, title in [('cemented','Boreholes cemented'),('rehabbed','Boreholes rehabbed')]:
        obs=[]
        for hole in by_hole:
            found=[]
            for r in linked[hole]:
                f=r.get('fields') or {}
                if mid=='rehabbed': found.append(evidence(f.get('Rehab'),f.get('Rehab Date')))
                else:
                    raw=str(f.get('Cement Status') or f.get('Cemented') or '').strip().lower()
                    value=True if raw in ('cemented','borehole cemented to surface','grout came to surface') else flag(raw)
                    found.append((value,None))
            known={v for v,d in found if v is not None}
            dates=[d for v,d in found if v and d]
            obs.append((next(iter(known)),min(dates) if dates else None) if len(known)==1 else (None,None))
        out.add(mid,1,title,obs,'non-cancelled planned holes','Exact hole ID and campaign-year match to the master borehole register. Ambiguous statuses remain unknown.')
    drilled = []
    for rows in by_hole.values():
        statuses = {str(h.get('status') or '').lower() for h in rows}
        drilled.append((True, None) if statuses <= {'complete', 'completed'} else
                       (False, None) if statuses <= {'planned', 'in progress'} else (None, None))
    out.add('drilled', 2, 'Drilling completed', drilled, 'non-cancelled planned holes', 'Saved planner status; completion dates are not inferred from scheduled dates.')
    for mid, title in [('logged', 'Geophysics logged'), ('corrected', 'Geophysically corrected'), ('approved', 'Data reviewed / approved'), ('geotech', 'Geotechnical logging'), ('photos', 'Core photographed'), ('survey', 'Collar surveyed'), ('pointload', 'Point-load tests recorded')]:
        out.add(mid, 2, title, unknown, 'non-cancelled planned holes', 'No confirmed milestone evidence linked to these campaign holes.')
    groups = defaultdict(list)
    gas_results = []
    excluded = 0
    # Imported registers contain historical worksheets. Exact campaign year only.
    for r in registers:
        if str(r.get('year') or '') != str(project['year']):
            excluded += 1
            continue
        f, m = r.get('fields') or {}, r.get('metrics') or {}
        if r['kind'] == 'canisters':
            groups['Gas'].append({'obs': {0: evidence(when=r.get('record_date')), 1: evidence(when=m.get('received_geogas'))}})
        if r['kind'] == 'gas':
            numeric=any(isinstance(m.get(k),(int,float)) and not isinstance(m.get(k),bool) for k in ('maximum','weighted_average'))
            gas_results.append((True,None) if numeric else (None,None))
        if r['kind'] == 'samples':
            for b in m.get('batches', []):
                group = CAT.get(b.get('category'))
                if not group or group == 'Gas': continue
                status = b.get('status')
                dispatch_flag = False if status == 'Collected' else True if status in ('Dispatched', 'Partial results', 'Results received') else None
                obs = {0: evidence(dispatch_flag, b.get('sent_on'))}
                if group == 'Geotechnical':
                    for i, field in [(1, 'Geotech Report Received date UCS'), (2, 'Geotech Report Received date Triaxial')]:
                        v = f.get(field)
                        if i==1 and v is None: v=f.get('Geotech Report Received date UCS (Uniaxial) & SLAKE')
                        obs[i] = 'na' if str(v or '').strip().lower() in ('n/a', 'na') else evidence(flag(v)) if flag(v) is not None else evidence(when=v)
                else:
                    obs[1] = evidence(True, b.get('results_on')) if status == 'Results received' else evidence(False) if status in ('Collected', 'Dispatched', 'Partial results') else (None, None)
                    obs[2] = (None, None)
                groups[group].append({'obs': obs})
    for group in CAT.values(): sample_metrics(out, group, groups[group], gas_results=gas_results)
    out.notes += [f'Campaign year {project["year"]}: {excluded} historical or undated-year register rows excluded.',
        'The master sample register is used once; its synchronised Labs copies are not added again.',
        'No historical 1Point library has been automatically attached to this campaign.',
        'Missing milestones and undated historical status remain unknown. No source records were changed.']
    return out.finish(source)

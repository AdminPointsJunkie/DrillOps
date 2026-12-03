"""Compare reported field activity with recorded borehole data, without inventing completion."""
import re
from datetime import datetime
from collections import defaultdict
from project_register_parser import number, day
from qaqc_site_audit import historical_hole, hole_key
from project_sites import normalise_site_id, is_ironbark_site_id, source_site


def eos_day(value):
    parsed=day(value)
    if parsed: return parsed
    try: return datetime.strptime(str(value),'%d/%b/%Y').date().isoformat()
    except (ValueError,TypeError): return None


def expectations(row):
    code=str(row.get('code') or '').upper(); note=str(row.get('notes') or '')
    metres=number(row.get('total_metres')) or 0
    started=metres>0 and bool(re.search(r'DRILL_(?:CORE|CHIP)|_CORE_|_PCD_',code))
    # Reject intention, negation and abandonment. Activity near EOH alone is not completion.
    future=re.search(r'\b(not|no|await|awaiting|plan\w*|will|target\w*|intend\w*|abandon\w*|towards|to reach)\b',note,re.I)
    complete=not future and bool(re.search(r'\b(?:reached|at|completed|pooh|flush(?:ing)?)\s+(?:the\s+)?(?:eoh|end of hole)\b|\b(?:eoh|end of hole)\s+(?:reached|complete[d]?|flush(?:ing)?)\b',note,re.I))
    cement='CEMENTING' in code and 'STANDBY' not in code and (number(row.get('total_time')) or 0)>0
    return started,complete,cement


def eos_audit(headers,records,activities,mode='latest',start='',end='',exclude_historical=False,site=''):
    lookup=defaultdict(list); sheets=defaultdict(set); pads=defaultdict(set)
    def token(value):
        if source_site(site)=='Ironbark No.1' and is_ironbark_site_id(value,site):
            return normalise_site_id(value,site)
        return hole_key(value)
    for h in headers:
        if h.get('fields'): lookup[token(h['borehole'])].append(h['fields'])
        if source_site(site)=='Ironbark No.1' and not is_ironbark_site_id(h['borehole'],site):
            pad=normalise_site_id((h.get('fields') or {}).get('SiteId'),site)
            if is_ironbark_site_id(pad,site): pads[pad].add(hole_key(h['borehole']))
    for r in records: sheets[token(r['borehole'])].add(r['sheet'])
    findings={}; checked=set(); undated=0
    for row in activities:
        hole=token(row.get('hole_num')); dt=eos_day(row.get('date'))
        if not hole: continue
        flags=expectations(row)
        if not any(flags): continue
        candidates=set()
        if source_site(site)=='Ironbark No.1' and hole not in lookup and is_ironbark_site_id(hole,site):
            candidates=pads[normalise_site_id(hole,site)]
            if len(candidates)==1: hole=next(iter(candidates))
        if exclude_historical and historical_hole(hole): continue
        if mode=='period':
            if not dt: undated+=1;continue
            if not start<=dt<=end:continue
        checked.add(hole)
        def add(code,detail):
            identity=(hole,code)
            finding=findings.setdefault(identity,dict(hole=hole,code=code,detail=detail,evidence=[]))
            ev=dict(date=dt or str(row.get('date') or ''),source=row.get('source_file') or '',contractor=row.get('contractor') or '',notes=row.get('notes') or '',activity_id=row.get('id'),source_hole=row.get('hole_num') or '')
            if ev not in finding['evidence']: finding['evidence'].append(ev)
        if len(candidates)>1:
            add('ambiguous_site','EOS uses a site ID linked to multiple boreholes; the borehole link needs review.');continue
        hs=lookup.get(hole,[])
        if not hs:
            add('missing_header','EOS records field work, but no populated borehole header is recorded.');continue
        drilling,complete,cement=flags
        if drilling:
            if not any(h.get('StartDate') for h in hs): add('missing_start','EOS records drilled metres, but StartDate is not recorded.')
            if 'Drilling' not in sheets[hole]: add('missing_drilling','EOS records drilled metres, but drilling rows are not recorded.')
            depth=number(row.get('metres_to'))
            known=[number(h.get('TotalDepth')) for h in hs]; known=[d for d in known if d is not None]
            if depth is not None and known and depth>max(known)+0.01:
                add('depth_behind','EOS reaches '+str(depth)+' m; recorded total depth is '+str(max(known))+' m.')
        if complete and not any(h.get('CompleteDate') for h in hs): add('missing_completion','EOS explicitly records end of hole, but CompleteDate is not recorded.')
        if cement and 'Cementing' not in sheets[hole]: add('missing_cementing','EOS records cementing work, but no cementing worksheet row is recorded.')
    return dict(findings=sorted(findings.values(),key=lambda f:(f['hole'],f['code'])),count=len(findings),holes_checked=len(checked),undated_excluded=undated,
        note='EOS evidence identifies records to review in DrillOps. Cementing activity does not prove full cementing completion. Exact hole IDs or unique explicit Ironbark site links are used; suffixes remain distinct. Date filters select EOS activity dates.')

"""Conservative size comparisons: explicit units, scoped EOS evidence, no nominal-size lookup."""
from collections import defaultdict
import re
import math

SIZE_RULES = {
 'missing_hole_size': ('Review','Missing drill-hole diameter','Confirm HoleSize in millimetres from the drilling report; review any proposed value and its source.'),
 'missing_core_size': ('Review','Missing core diameter','Confirm CoreSize from the core barrel specification or original log; EOS hole diameter is not core diameter.'),
 'missing_drill_size_name': ('Review','Missing core drill-size designation','Confirm the drill-size designation from the original log; do not infer it from hole diameter alone.'),
 'invalid_drill_size': ('Review','Invalid drill diameter','Confirm a positive diameter and its units in the original record.'),
 'core_exceeds_hole_size': ('Review','Core diameter is not smaller than hole diameter','Check that core and hole diameters have not been confused.'),
 'eos_size_mismatch': ('Review','1Point / EOS drill-size disagreement','Reconcile the original drilling reports, units, depth corrections and reaming before correcting 1Point.'),
 'eos_size_boundary': ('Review','EOS size changes within the 1Point interval','Review size-change depths and split or correct the 1Point interval only after checking source reports.'),
 'eos_size_partial': ('Review','Incomplete or ambiguous EOS size evidence','Resolve incomplete coverage, units, conflicting reports or reaming before proposing a diameter.'),
}

def norm(v):return str(v or '').strip().upper()

def missing(v):return v is None or (isinstance(v,str) and not v.strip())

def diameter(v, numeric_mm=False):
    if isinstance(v,bool):return None
    raw=str(v or '').strip().lower().replace('\\"','"')
    match=re.fullmatch(r'(\d+(?:\.\d+)?)\s*(mm|millimetres?|millimeters?|in|inch(?:es)?|\")?',raw)
    if not match:return None
    unit=match[2]
    if not unit and not numeric_mm:return None
    value=float(match[1])*(25.4 if unit in ('in','inch','inches','"') else 1)
    return value if math.isfinite(value) and value>0 else None

class SizeAudit:
    def __init__(self,audit,activities):
        self.audit=audit;self.by_key=defaultdict(list);self.matched=0;self.rows=len(activities)
        names=defaultdict(set);sites=defaultdict(set)
        for key,h in audit.headers.items():
            names[norm(key[1])].add(key)
            if h['fields'].get('SiteId'):sites[norm(h['fields']['SiteId'])].add(key)
        self.unmatched=0
        for a in activities:
            # Ambiguous source-project/version matches are never guessed.
            keys=names.get(norm(a.get('hole_num'))) or sites.get(norm(a.get('hole_num')),set())
            if len(keys)!=1:self.unmatched+=1;continue
            self.by_key[next(iter(keys))].append(a)

    def record(self,key,row,f,start,end):
        audit=self.audit
        def check(rule,bad,evidence):audit.check(rule,bad,key,'Drilling',row,evidence)
        hole=diameter(f.get('HoleSize'),True);core=diameter(f.get('CoreSize'),True)
        evidence=[]
        if start is not None and end is not None and end>start:
            for a in self.by_key[key]:
                x=a.get('metres_from');y=a.get('metres_to')
                if x is not None and y is not None and x>=0 and y>x and min(y,end)-max(x,start)>0.01:evidence.append(a)
        if evidence:self.matched+=1
        refs=[f"Activity {a['id']} | {a.get('source_file')} | {a.get('date')} | {a.get('contractor')} | {a.get('hole_num')} | {a.get('metres_from')}–{a.get('metres_to')} m | {a.get('diameter') or 'diameter absent'} | {a.get('code')}" for a in evidence]
        ev={'FromDepth':start,'ToDepth':end,'HoleSize':f.get('HoleSize'),'CoreSize':f.get('CoreSize'),'DrillSizeName':f.get('DrillSizeName'),'EOS sources':refs}
        is_core=bool(f.get('CoreSize') or f.get('DrillSizeName') or any(a.get('code')=='Drill_Core' for a in evidence))
        for label,value in [('HoleSize',hole),('CoreSize',core)]:
            if str(f.get(label) or '').strip() or f.get(label)==0:check('invalid_drill_size',value is None,{label:f.get(label),'expected_units':'mm'})
        check('core_exceeds_hole_size',core is not None and hole is not None and core>=hole,ev)
        check('missing_core_size',is_core and missing(f.get('CoreSize')),ev)
        check('missing_drill_size_name',is_core and missing(f.get('DrillSizeName')),ev)
        valid=[(max(start,a['metres_from']),min(end,a['metres_to']),diameter(a.get('diameter'))) for a in evidence if diameter(a.get('diameter')) is not None]
        sizes=sorted(set(v for _,_,v in valid))
        covered=start
        for x,y,v in sorted(valid):
            if x>covered+0.01:break
            covered=max(covered,y)
        full=bool(valid) and covered>=end-0.01
        reamed=norm(f.get('Reamed')) in ('TRUE','YES','1')
        unparsed=any(str(a.get('diameter') or '').strip() and diameter(a['diameter']) is None for a in evidence)
        if sizes:ev['EOS hole diameters (mm)']=sizes
        if len(sizes)==1 and full and not reamed and not unparsed and missing(f.get('HoleSize')):
            ev['Proposed HoleSize (mm)']=sizes[0]
            ev['Proposal status']='Review source evidence before applying to 1Point'
        check('missing_hole_size',missing(f.get('HoleSize')),ev)
        if evidence:
            ev['Reamed']=f.get('Reamed');ev['EOS covers full interval']=full
            check('eos_size_partial',not full or unparsed or reamed,ev)
            check('eos_size_boundary',len(sizes)>1,ev)
            check('eos_size_mismatch',hole is not None and any(abs(hole-v)>0.5 for v in sizes),ev)

    def limitations(self):
        return [f'Drill-size comparison: {self.rows} scoped EOS drilling rows examined; {self.matched} 1Point intervals have overlapping EOS evidence; {self.unmatched} EOS rows have no unique borehole/version match. No evidence is not a passed comparison.',
          'EOS evidence is restricted to the selected campaign and current access permissions. Exact borehole names or unique source SiteId aliases are matched; ambiguous versions are excluded. Other campaigns and unallocated records are not used.',
          '1Point numeric HoleSize/CoreSize values are interpreted as millimetres. EOS requires explicit mm/inch units. Bit types and nominal designations are not converted to diameters. Core, casing and hole diameters are not interchangeable.',
          'Size disagreements use 0.5 mm tolerance; interval coverage uses 0.01 m. Different EOS sizes within one interval may mean a size change or conflicting reports. Reamed intervals and incomplete/ambiguous evidence do not receive a proposed diameter. Suggestions never change 1Point or the uploaded snapshot.']

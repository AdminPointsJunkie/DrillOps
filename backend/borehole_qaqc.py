"""Reproducible data-integrity checks for an immutable borehole import."""
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from hashlib import sha256
import json
import math
from borehole_qaqc_sizes import SizeAudit, SIZE_RULES

RULESET_VERSION = '1.1'
DEPTH_TOLERANCE = 0.01
SHEETS = ('Borehole Header','Casing','Cementing','Drilling','Geologists','Lithology','Point Loads','Sample Dispatch','RMU & Defects')
# Review findings require interpretation; they are not asserted source errors.
RULES = {
 'missing_header': ('Error', 'Missing source header', 'Locate the source header for this exact borehole version and reimport.'),
 'missing_collar': ('Review', 'Incomplete collar coordinates', 'Check the collar survey and supply the missing coordinate values if available.'),
 'invalid_number': ('Error', 'Non-numeric measurement', 'Correct the value or document why the source measurement is unavailable.'),
 'missing_depth': ('Review', 'Missing total depth', 'Confirm the borehole total depth from the authoritative drilling record.'),
 'negative_depth': ('Error', 'Negative depth or recovery', 'Check the units and sign against the original record.'),
 'missing_crs': ('Review', 'Incomplete coordinate reference', 'Confirm the geodetic datum and zone before using coordinates on a map.'),
 'invalid_zone': ('Error', 'Invalid UTM zone', 'Check the zone; a UTM zone must be a whole number from 1 to 60.'),
 'missing_interval': ('Review', 'Incomplete depth interval', 'Check whether both interval depths are required and complete the source record.'),
 'reversed_interval': ('Error', 'Reversed depth interval', 'Check the original log and correct From/To depths; do not swap them automatically.'),
 'zero_interval': ('Review', 'Zero-length interval', 'Confirm whether this is an intentional point observation or an interval entry error.'),
 'beyond_depth': ('Review', 'Record extends beyond total depth', 'Reconcile the record depth and header total depth, including depth corrections.'),
 'duplicate_row': ('Review', 'Repeated source row', 'Confirm whether the identical record is intentional before removing it.'),
 'interval_overlap': ('Review', 'Overlapping intervals', 'Review the log. Reaming, repeated runs or secondary descriptions may explain overlaps.'),
 'interval_gap': ('Review', 'Gap in lithology coverage', 'Confirm whether the uncovered interval was deliberately not logged.'),
 'invalid_percentage': ('Error', 'Lithology percentage outside 0–100', 'Check the percentage and its units against the original description.'),
 'recovery_exceeds_interval': ('Review', 'Recovery exceeds run length', 'Check recovery, run depths and recorded gain/loss before correcting.'),
 'invalid_date': ('Review', 'Unrecognised date', 'Use an unambiguous source date; accepted formats are ISO or day/month/year.'),
 'date_order': ('Error', 'Completion precedes start', 'Verify the start and completion dates against drilling records.'),
 'missing_sample_id': ('Review', 'Sample dispatch has no sample ID', 'Locate the sample identifier in the dispatch record.'),
}
RULES.update(SIZE_RULES)


def blank(value):
    return value is None or (isinstance(value,str) and not value.strip())


def number(value):
    if blank(value) or isinstance(value,bool):return None
    try:
        result=float(value)
        return result if math.isfinite(result) else None
    except (ValueError,TypeError):return None


def parse_date(value):
    if blank(value):return None
    if isinstance(value,datetime):return value.date()
    if isinstance(value,date):return value
    raw=str(value).strip()
    try:return datetime.fromisoformat(raw.replace('Z','+00:00')).date()
    except ValueError:pass
    for fmt in ('%d/%m/%Y','%d/%m/%y'):
        try:return datetime.strptime(raw,fmt).date()
        except ValueError:pass
    return None


class Audit:
    def __init__(self, headers, sheet_columns=None, activities=None):
        self.headers={tuple(str(h[k]) for k in ('source_project','borehole','version')):h for h in headers}
        self.columns=sheet_columns or {}
        self.findings=[]
        self.checked=Counter()
        self.counts=Counter()
        self.holes_by_sheet=defaultdict(set)
        self.seen=defaultdict(dict)
        self.intervals=defaultdict(dict)
        self.depths={}
        for key,h in self.headers.items():self.header(key,h)
        self.sizes=SizeAudit(self,activities or [])

    def check(self, rule, bad, key, sheet, row, evidence, related_row=None):
        self.checked[rule]+=1
        if not bad:return
        if len(self.findings)>=100000:
            raise ValueError('More than 100,000 findings. Split the source into smaller campaign libraries before running this audit.')
        severity,title,action=RULES[rule]
        identity=json.dumps([key,sheet,row,rule,evidence],sort_keys=True,default=str)
        self.findings.append(dict(id=sha256(identity.encode()).hexdigest()[:20],rule=rule,severity=severity,
          title=title,source_project=key[0],borehole=key[1],version=key[2],sheet=sheet,
          source_row=row or None,related_row=related_row,evidence=json.loads(json.dumps(evidence,default=str)),action=action))

    def measurement(self, key, sheet, row, fields, label, nonnegative=False):
        value=fields.get(label)
        if blank(value):return None
        result=number(value)
        self.check('invalid_number',result is None,key,sheet,row,{label:value})
        if result is not None and nonnegative:
            self.check('negative_depth',result<0,key,sheet,row,{label:value})
        return result

    def header(self,key,h):
        sheet='Borehole Header';row=h['source_row'];f=h['fields']
        self.check('missing_header',not row,key,sheet,row,{'header':'Missing' if not row else 'Present'})
        if not row:return
        self.counts[sheet]+=1;self.holes_by_sheet[sheet].add(key)
        missing=[c for c in ('Easting','Northing','Elevation') if blank(f.get(c))]
        self.check('missing_collar',bool(missing),key,sheet,row,{'missing':missing})
        for c in ('Easting','Northing','Elevation'):self.measurement(key,sheet,row,f,c)
        self.check('missing_depth',blank(f.get('TotalDepth')),key,sheet,row,{'TotalDepth':f.get('TotalDepth')})
        self.depths[key]=self.measurement(key,sheet,row,f,'TotalDepth',True)
        if not blank(f.get('Easting')) or not blank(f.get('Northing')):
            missing=[c for c in ('GeodeticDatum','UtmZone') if blank(f.get(c))]
            self.check('missing_crs',bool(missing),key,sheet,row,{'missing':missing})
        if not blank(f.get('UtmZone')):
            zone=number(f['UtmZone'])
            self.check('invalid_zone',zone is None or not 1<=zone<=60 or zone!=int(zone),key,sheet,row,{'UtmZone':f['UtmZone']})
        dates={}
        for label in ('StartDate','CompleteDate','SurveyDate','SwLevelDate','RehabDate'):
            if not blank(f.get(label)):
                dates[label]=parse_date(f[label])
                self.check('invalid_date',dates[label] is None,key,sheet,row,{label:f[label]})
        if dates.get('StartDate') and dates.get('CompleteDate'):
            self.check('date_order',dates['CompleteDate']<dates['StartDate'],key,sheet,row,
                       {k:f[k] for k in ('StartDate','CompleteDate')})

    def record(self,record):
        key=tuple(str(record[k]) for k in ('source_project','borehole','version'))
        if key not in self.headers:raise ValueError('A detail record has no library identity. The audit cannot be completed.')
        sheet,row,f=record['sheet'],record['source_row'],record['fields']
        self.counts[sheet]+=1;self.holes_by_sheet[sheet].add(key)
        fingerprint=sha256(json.dumps(f,sort_keys=True,separators=(',',':'),default=str).encode()).digest()
        seen=self.seen[(key,sheet)];previous=seen.get(fingerprint)
        self.check('duplicate_row',previous is not None,key,sheet,row,{'first_source_row':previous},previous)
        seen.setdefault(fingerprint,row)
        start_label,end_label=('SampFromDepth','SampToDepth') if sheet=='Sample Dispatch' else ('FromDepth','ToDepth')
        a=self.measurement(key,sheet,row,f,start_label,True)
        b=self.measurement(key,sheet,row,f,end_label,True)
        required=sheet in ('Lithology','Drilling','Casing','Cementing','Geologists','Sample Dispatch')
        if required or not blank(f.get(start_label)) or not blank(f.get(end_label)):
            self.check('missing_interval',blank(f.get(start_label)) or blank(f.get(end_label)),key,sheet,row,
                       {start_label:f.get(start_label),end_label:f.get(end_label)})
        if a is not None and b is not None:
            self.check('reversed_interval',b<a,key,sheet,row,{start_label:a,end_label:b})
            if sheet!='RMU & Defects':self.check('zero_interval',a==b,key,sheet,row,{start_label:a,end_label:b})
            if a>=0 and b>a and sheet in ('Lithology','Drilling'):
                # Keep RecordSeqFlag streams separate; equal intervals can be multi-component descriptions.
                stream=str(f.get('RecordSeqFlag','')) if sheet=='Lithology' else ''
                self.intervals[(key,sheet,stream)].setdefault((a,b),row)
        total=self.depths.get(key)
        for label,value in ((start_label,a),(end_label,b)):
            if value is not None and total is not None and total>=0:
                self.check('beyond_depth',value>total+DEPTH_TOLERANCE,key,sheet,row,{label:value,'TotalDepth':total})
        for label in ('DefectDepth','TestMidDepth'):
            value=self.measurement(key,sheet,row,f,label,True)
            if value is not None and total is not None and total>=0:
                self.check('beyond_depth',value>total+DEPTH_TOLERANCE,key,sheet,row,{label:value,'TotalDepth':total})
        if sheet=='Lithology' and not blank(f.get('LithoPerc')):
            percent=self.measurement(key,sheet,row,f,'LithoPerc')
            if percent is not None:self.check('invalid_percentage',not 0<=percent<=100,key,sheet,row,{'LithoPerc':percent})
        if sheet=='Drilling':
            self.sizes.record(key,row,f,a,b)
            recovery=self.measurement(key,sheet,row,f,'RecovLength',True)
            if recovery is not None and a is not None and b is not None and b>=a:
                self.check('recovery_exceeds_interval',recovery>b-a+DEPTH_TOLERANCE,key,sheet,row,{'RecovLength':recovery,'run_length':b-a})
        if sheet=='Sample Dispatch':
            self.check('missing_sample_id',blank(f.get('SampleNo')),key,sheet,row,{'SampleNo':f.get('SampleNo')})
        for label in ('CementingDate','DrillDate','DispatchDate'):
            if not blank(f.get(label)):
                self.check('invalid_date',parse_date(f[label]) is None,key,sheet,row,{label:f[label]})

    def finish(self):
        for (key,sheet,stream),intervals in self.intervals.items():
            end=None;end_row=None
            for (a,b),row in sorted(intervals.items()):
                if end is not None:
                    evidence={'FromDepth':a,'ToDepth':b,'previous_coverage_to':end}
                    if sheet=='Lithology':evidence['RecordSeqFlag']=stream
                    self.check('interval_overlap',a<end-DEPTH_TOLERANCE,key,sheet,row,evidence,end_row)
                    if sheet=='Lithology':self.check('interval_gap',a>end+DEPTH_TOLERANCE,key,sheet,row,evidence,end_row)
                if end is None or b>end:end=b;end_row=row
        severity=Counter(f['severity'] for f in self.findings)
        affected={tuple(f[k] for k in ('source_project','borehole','version')) for f in self.findings}
        rule_counts=Counter(f['rule'] for f in self.findings)
        self.findings.sort(key=lambda f:(f['severity']!='Error',f['borehole'],f['source_project'],f['version'],f['sheet'],f['source_row'] or 0,f['rule']))
        return dict(ruleset_version=RULESET_VERSION,depth_tolerance_m=DEPTH_TOLERANCE,
          generated_at=datetime.now(timezone.utc).isoformat(),
          summary=dict(borehole_versions=len(self.headers),source_rows=sum(self.counts.values()),
            findings=len(self.findings),errors=severity['Error'],reviews=severity['Review'],
            affected_boreholes=len(affected),no_findings_boreholes=len(self.headers)-len(affected)),
          coverage=[dict(sheet=s,source_rows=self.counts[s],borehole_versions=len(self.holes_by_sheet[s]),
                         supplied=s in self.columns) for s in dict.fromkeys([*SHEETS,*self.columns,*self.counts])],
          checks=[dict(rule=k,severity=v[0],title=v[1],evaluations=self.checked[k],findings=rule_counts[k],action=v[2]) for k,v in RULES.items()],
          limitations=[
            'Automated data-integrity review, not geological sign-off or laboratory QA/QC certification.',
            'Missing optional worksheets or tests are shown as coverage, not treated as failed requirements.',
            'Overlap and internal gap findings require review; repeated runs and secondary descriptions may be valid. Lithology intervals are compared within each RecordSeqFlag value. Equal intervals are not treated as overlap. Unlogged sections above the first or below the last interval are not assessed.',
            'Depth comparisons use a 0.01 m tolerance. Reversed intervals use the exact source values. Coordinate datum codes and survey accuracy are not independently verified.',
            'No assay control results, reference standards or acceptance limits were supplied, so laboratory accuracy and precision are not assessed.',
          ]+self.sizes.limitations(),findings=self.findings)

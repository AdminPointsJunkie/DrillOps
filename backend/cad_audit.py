"""Validate CAD evidence and derive one current snapshot per site.

Manifest hashes bind uploaded files together. They are provenance checks,
not signatures: the route still enforces authentication and company access.
"""
from collections import defaultdict
from copy import deepcopy
from datetime import datetime, timezone, timedelta
import hashlib
import json
import math
import ntpath
import re

SOURCES = {
    'master':'12. Exploration/IB Master Borehole Spreadsheet.xlsx',
    'survey':'12. Exploration/2. Survey Request/IB- Survey Requests.xlsx',
    'gasRegister':'12. Exploration/Ironbark Gas Compliance Register.xlsx',
    'baseDwg':'9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6006 Ironbark No1 Borehole Base Map.dwg',
    'gasDwg':'9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6007 Ironbark No1 Gas Compliance Results.dwg',
}
PROFILES = {
    'ironbark': {
        'key':'ironbark','site':'Ironbark No.1','label':'Ironbark',
        'project_aliases':('ironbark','ironbarkno1'),
        'sources':SOURCES,'master_sheet':'All Holes Final','gas_metric':'Highest sample',
    },
    'carborough': {
        'key':'carborough','site':'Carborough Downs','label':'Carborough Downs',
        'project_aliases':('carboroughdowns','cdowns','carborough'),
        'sources': {
            'master':'17. Exploration/Master Borehole Spreadsheet.xls',
            'survey':'17. Exploration/2026/2026 CD Survey Requests.xlsx',
            'gasRegister':'4. Gas Drainage/16.4.1  Results/CDCMC Gas Compliance Register.xlsx',
            'baseDwg':'11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6001 BHBasemap.dwg',
            'gasDwg':'11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6015 Gas Compliance Results.dwg',
        },
        'master_sheet':'CDJV All Holes Final','gas_metric':'Weighted average',
    },
}
AUDIT_PATH='12. Exploration/0. 2026/9_Borehole QAQC/AutoCAd Audit/audit-data/runs'
CAD_COLUMNS=('CAD collar QAQC','CAD gas QAQC','CAD tails QAQC','CAD tails audit date','CAD tails findings','CAD audit date','CAD source check')
DEPENDENCIES={'collar':('master','survey','baseDwg'),'gas':('gasRegister','baseDwg','gasDwg'),'tails':('baseDwg',)}
TAIL_FIELDS={'seamRoofRL':2,'seamRoofDepth':2,'thickness':2,'roofInterceptX':3,'roofInterceptY':3,'roofInterceptZ':3}
TAIL_INTERCEPT_LAYER=re.compile(r'^(?:New\s+)?Borehole\s+(?:Leichhardt|Leichardt)\s+Roof\s+Intercept$',re.IGNORECASE)
TAIL_LAYER_RERUN='Rerun with checker 1.2.1: earlier audit omitted alternate roof-intercept layers.'
TAIL_LABELS={'seamRoofRL':'Seam roof RL','seamRoofDepth':'Seam roof depth','thickness':'Seam thickness',
             'roofInterceptX':'Roof intercept X','roofInterceptY':'Roof intercept Y','roofInterceptZ':'Roof intercept Z'}
LEGACY='Unbound legacy audit / rerun'
# Current Queensland audits use UTC+10; no Windows tzdata package is required.
AUDIT_TIMEZONE=timezone(timedelta(hours=10),'Australia/Brisbane')
FRESHNESS_ORDER={'Unchanged':0,'Not rechecked':1,'Unbound legacy audit':2,'Source changed':3}


def profile_for_site(value):
    """Resolve only explicit known site names, never borehole-prefix guesses."""
    key=re.sub(r'[^a-z0-9]','',str(value or '').casefold())
    for profile in PROFILES.values():
        aliases=(*profile['project_aliases'],profile['key'],re.sub(r'[^a-z0-9]','',profile['site'].casefold()))
        if key in aliases:return profile
    raise ValueError('Choose Ironbark No.1 or Carborough Downs for the CAD audit.')


def timestamp(value):
    try:
        dt=datetime.fromisoformat(str(value).replace('Z','+00:00'))
        if dt.tzinfo is None: raise ValueError()
        return dt.astimezone(timezone.utc)
    except (ValueError,TypeError): raise ValueError('Audit timestamp is missing or invalid.')


def read_json(content):
    if not isinstance(content,bytes): raise ValueError('Audit uploads must contain the original file bytes.')
    if len(content)>15*1024*1024: raise ValueError('Audit file exceeds 15 MB.')
    def invalid_constant(value): raise ValueError('Non-finite JSON number.')
    try: return json.loads(content.decode('utf-8-sig'),parse_constant=invalid_constant)
    except (ValueError,UnicodeError): raise ValueError('Audit file is not valid JSON.')


def checksum(value):
    if not isinstance(value,str) or not re.fullmatch('[A-Fa-f0-9]{64}',value):
        raise ValueError('Audit checksum is missing or invalid.')
    return value.lower()


def windows_path(value):
    """Canonical comparison only: never open a path supplied in an upload."""
    if not isinstance(value,str) or not value or '\x00' in value:
        raise ValueError('Audit provenance path is missing or invalid.')
    path=value.replace('/','\\')
    if any(p in ('.','..') for p in path.split('\\')) or not ntpath.isabs(path) or not ntpath.splitdrive(path)[0]:
        raise ValueError('Audit provenance requires an absolute path without traversal.')
    return ntpath.normcase(ntpath.normpath(path))


def tail_sources(report,meta,profile):
    """Bind a variable workbook population without inventing coverage for old runs."""
    sources=dict(profile['sources']);section=report.get('tails')
    if section is None:
        if report.get('tailWorkbookSet') or meta.get('tailWorkbookSet'):
            raise ValueError('Tail workbook provenance has no corresponding audit section.')
        return sources,False
    if not isinstance(section,dict) or not isinstance(section.get('supported'),bool):
        raise ValueError('Tail audit configuration is invalid.')
    if not section['supported']:
        if (section.get('rows') or section.get('workbookErrors') or section.get('inputWorkbookCount') or
                report.get('tailWorkbookSet') or meta.get('tailWorkbookSet')):
            raise ValueError('An unconfigured site cannot include tail audit evidence.')
        return sources,False
    if profile['key']!='ironbark' or section.get('seam')!='LHD':
        raise ValueError('Coal seam tail checks are configured only for Ironbark LHD.')
    snapshot=report.get('tailWorkbookSet')
    if not isinstance(snapshot,dict) or snapshot!=meta.get('tailWorkbookSet'):
        raise ValueError('Tail workbook set and completion metadata differ.')
    folder=windows_path(snapshot.get('path'));files=snapshot.get('files')
    if not isinstance(files,list) or len(files)>500 or section.get('inputWorkbookCount')!=len(files):
        raise ValueError('Tail audit requires a bound set of at most 500 workbooks.')
    names=set()
    for index,item in enumerate(files,1):
        if not isinstance(item,dict):raise ValueError('Tail workbook set is invalid.')
        name=item.get('name');role=item.get('role')
        if (not isinstance(name,str) or ntpath.basename(name)!=name or '/' in name or
                ntpath.splitext(name)[1].casefold()!='.xlsx' or name.casefold() in names or
                role!='tailWorkbook'+str(index).zfill(3)):
            raise ValueError('Tail workbook names or roles are invalid or duplicated.')
        names.add(name.casefold());sources[role]=ntpath.join(folder,name).replace('\\','/')
    rows=section.get('rows');errors=section.get('workbookErrors');counts=meta.get('tails') or {}
    if (not isinstance(counts,dict) or not isinstance(rows,list) or not isinstance(errors,list) or section.get('rowCount')!=len(rows) or
            counts.get('rowCount')!=len(rows) or counts.get('inputWorkbookCount')!=len(files) or counts.get('workbookErrorCount')!=len(errors)):
        raise ValueError('Tail audit and completion metadata have different input or row counts.')
    roles={item['role'] for item in files};represented=set()
    if not roles and (rows or not errors):raise ValueError('An empty tail folder must have a visible input finding and no borehole results.')
    for item in [*rows,*errors]:
        if not roles and isinstance(item,dict) and item.get('sourceRole') is None and item.get('sourceFile') is None:continue
        if not isinstance(item,dict) or item.get('sourceRole') not in roles:
            raise ValueError('Tail evidence has no matching source workbook.')
        dependencies=item.get('sourceRoles',[item['sourceRole']])
        if (not isinstance(dependencies,list) or not dependencies or any(not isinstance(v,str) for v in dependencies) or len(set(dependencies))!=len(dependencies) or
                item['sourceRole'] not in dependencies or set(dependencies)-roles):
            raise ValueError('Tail evidence workbook dependencies are invalid.')
        represented.update(dependencies)
        if windows_path(item.get('sourceFile'))!=windows_path((report.get('inputs') or {}).get(item['sourceRole'],{}).get('path')):
            raise ValueError('Tail evidence workbook path does not match its source role.')
    if represented!=roles:raise ValueError('Every tail workbook must have audited rows or a visible input finding.')
    if any(not isinstance(item.get('error'),str) or not item['error'].strip() for item in errors):
        raise ValueError('Tail input findings must describe the workbook error.')
    return sources,True


def tail_set_checksum(snapshot):
    # A separately re-enumerated filename membership check catches new or
    # removed workbooks even when every surviving workbook hash is unchanged.
    names=sorted(item['name'].lower() for item in snapshot['files'])
    return hashlib.sha256('\n'.join(names).encode('utf-8')).hexdigest()


def validate_manifest(content,metadata,verification,manifest,report,meta,verified,source_meta,profile,sources):
    data=read_json(manifest)
    if not isinstance(data,dict) or data.get('format')!='drillops-cad-audit/v1' or data.get('completed') is not True:
        raise ValueError('A completed DrillOps CAD audit manifest is required.')
    for key in ('profile','site'):
        # v1 Ironbark bundles predate site profiles; absent keys remain IB-only.
        if data.get(key) is None and profile['key']=='ironbark':continue
        if data.get(key)!=profile['key']:raise ValueError('Manifest and audit identify different sites.')
    if data.get('site_name') is not None and data['site_name'] not in (profile['site'],profile['label']):
        raise ValueError('Manifest site name does not match its profile.')
    run_id=meta.get('runId')
    if not isinstance(run_id,str) or not re.fullmatch('[A-Za-z0-9][A-Za-z0-9_.-]{0,99}',run_id) or '..' in run_id:
        raise ValueError('Audit run ID is missing or invalid.')
    if data.get('run_id')!=run_id or timestamp(data.get('generated_at'))!=timestamp(meta.get('generatedAt')):
        raise ValueError('Manifest and audit completion refer to different runs.')
    files=data.get('files')
    if not isinstance(files,dict) or set(files)!= {'audit','metadata','verification'}:
        raise ValueError('Manifest must identify all three audit files.')
    for key,name,raw in [('audit','combined-audit.json',content),('metadata','run-metadata.json',metadata),('verification','verification.json',verification)]:
        item=files[key]
        if not isinstance(item,dict) or item.get('name')!=name or checksum(item.get('sha256'))!=hashlib.sha256(raw).hexdigest():
            raise ValueError('Manifest checksum does not match '+name+'.')
    if verified.get('allCellsVerified') is not True:
        raise ValueError('Bound audits must confirm all report cells were verified.')
    report_path=windows_path(meta.get('report'))
    run_dir=ntpath.dirname(report_path)
    if ntpath.basename(run_dir)!=run_id.casefold() or windows_path(verified.get('workbook'))!=report_path:
        raise ValueError('Report output is not in its declared audit run folder.')
    copy_dir=ntpath.join(run_dir,'source-copies')
    rows=data.get('inputs')
    if not isinstance(rows,list) or len(rows)!=len(sources) or any(not isinstance(r,dict) for r in rows):
        raise ValueError('Manifest must contain all configured source dependencies.')
    by_role={r.get('role'):r for r in rows}
    if set(by_role)!=set(sources): raise ValueError('Manifest has duplicate or missing source roles.')
    if data.get('tail_workbook_set')!=report.get('tailWorkbookSet'):
        raise ValueError('Manifest tail workbook set does not match the audit snapshot.')
    inputs=report.get('inputs')
    if not isinstance(inputs,dict): raise ValueError('Audit input provenance is missing.')
    for role,path in sources.items():
        item=by_role[role];source=source_meta[path.rsplit('/',1)[-1]]
        source_hash=checksum(source.get('CopyHash'))
        if source.get('HashVerified') is not True or checksum(source.get('SourceHashBefore'))!=source_hash:
            raise ValueError('Source copy verification is incomplete: '+role)
        if source.get('Role',role)!=role: raise ValueError('Source role does not match its metadata.')
        if windows_path(item.get('path'))!=windows_path(source.get('Source')):
            raise ValueError('Manifest source path does not match completion metadata: '+role)
        if role.startswith('tailWorkbook') and windows_path(source.get('Source'))!=windows_path(path):
            raise ValueError('Tail workbook source is outside its declared folder snapshot.')
        copy_path=windows_path(item.get('copy_path'))
        if copy_path!=windows_path(source.get('Copy')) or ntpath.dirname(copy_path)!=copy_dir or ntpath.basename(copy_path)!=path.rsplit('/',1)[-1].casefold():
            raise ValueError('Source copy does not belong to the declared run: '+role)
        if checksum(item.get('sha256'))!=source_hash or checksum(item.get('copy_sha256'))!=source_hash:
            raise ValueError('Manifest source checksum does not match its verified copy: '+role)
        input_role={'baseDwg':'baseDxf','gasDwg':'gasDxf'}.get(role,role)
        audit_input=inputs.get(input_role)
        if not isinstance(audit_input,dict): raise ValueError('Audit input is missing: '+input_role)
        expected_path=copy_path;expected_hash=source_hash
        if role=='master' and profile['key']=='carborough':
            conversion=meta.get('masterLocalConversion') or {}
            if conversion.get('sourceFormat')!='.xls' or conversion.get('auditFormat')!='.xlsx':
                raise ValueError('Carborough master requires verified local XLS conversion provenance.')
            expected_path=windows_path(item.get('analysis_input_path'))
            expected_hash=checksum(item.get('analysis_input_sha256'))
            if (expected_path!=windows_path(conversion.get('auditCopy')) or
                    ntpath.dirname(expected_path)!=copy_dir or ntpath.splitext(expected_path)[1]!='.xlsx' or
                    expected_hash!=checksum(conversion.get('auditCopyHash'))):
                raise ValueError('Converted master input does not belong to this audit run.')
        if role in ('baseDwg','gasDwg'):
            expected_path=ntpath.splitext(copy_path)[0]+'.dxf'
            if windows_path(item.get('dxf_path'))!=expected_path:
                raise ValueError('Drawing export does not belong to its copied DWG: '+role)
            expected_hash=checksum(item.get('dxf_sha256'))
        if windows_path(audit_input.get('path'))!=expected_path or checksum(audit_input.get('sha256'))!=expected_hash:
            raise ValueError('Audit input does not match the manifest: '+input_role)
    engine=data.get('engine') or {};engine_files=engine.get('files')
    if not isinstance(engine.get('version'),str) or not engine['version'].strip() or not isinstance(engine_files,list) or not engine_files:
        raise ValueError('Manifest engine provenance is missing.')
    names=set()
    for item in engine_files:
        if not isinstance(item,dict) or not isinstance(item.get('name'),str) or not item['name'].strip() or item['name'] in names:
            raise ValueError('Manifest engine files are invalid or duplicated.')
        names.add(item['name']);checksum(item.get('sha256'))
    return data


def numeric(value):
    if isinstance(value,bool) or value in (None,''): return None
    try:
        result=float(value)
        return result if math.isfinite(result) else None
    except (ValueError,TypeError): return None


def tail_layer_coverage(version):
    match=re.fullmatch(r'(\d+)\.(\d+)\.(\d+)(?:\+[A-Za-z0-9.-]+)?',str(version or ''))
    return bool(match and tuple(map(int,match.groups()))>=(1,2,1))


def evidence_state(group,row):
    """A status label alone is not evidence; keep spatial ambiguity in review."""
    if group=='tails':
        if row.get('seam')!='LHD':return 'unknown','Tail evidence does not identify the configured LHD seam.'
        if row['status']=='REVIEW':return 'unknown',None
        checks=row.get('checks');expected=row.get('expected');cad=row.get('cad')
        if (not isinstance(checks,list) or len(checks)!=len(TAIL_FIELDS) or any(not isinstance(c,dict) or not isinstance(c.get('field'),str) for c in checks) or
                {c.get('field') for c in checks}!=set(TAIL_FIELDS) or not isinstance(expected,dict) or not isinstance(cad,dict)):
            return 'unknown','Required seam annotation and intercept checks are missing or invalid.'
        # A new engine status, missing match or ambiguous candidate cannot become
        # a pass simply because the row's summary label says PASS.
        if any(c.get('status') not in ('PASS','FAIL','REVIEW') for c in checks):return 'unknown','Tail checks require review.'
        points=[c for c in checks if c['field'].startswith('roofIntercept') and (c.get('cad') is not None or c.get('cadHandle'))]
        if any(not TAIL_INTERCEPT_LAYER.fullmatch(str(c.get('cadLayer') or '').strip()) for c in points):
            return 'unknown','The plotted POINT is not on a recognized Leichhardt roof intercept layer.'
        if points and (any(not str(c.get('cadHandle') or '').strip() for c in points) or len({str(c['cadHandle']).upper() for c in points})!=1):
            return 'unknown','Intersection coordinates must identify the same plotted CAD POINT.'
        if row['status']=='FAIL' or any(c['status']=='FAIL' for c in checks):return 'incomplete',None
        if any(c['status']=='REVIEW' for c in checks):return 'unknown','Tail checks require review.'
        for check in checks:
            key=check['field'];decimals=TAIL_FIELDS[key]
            values=[numeric(v) for v in (expected.get(key),cad.get(key),check.get('expected'),check.get('cad'))]
            if any(v is None for v in values) or check.get('decimals')!=decimals:
                return 'unknown','Required seam annotation or intercept values are missing or invalid.'
            if abs(values[0]-values[2])>1e-8 or abs(values[1]-values[3])>1e-8:
                return 'unknown','Tail check values disagree with their recorded evidence.'
            rounded=[math.floor(v*(10**decimals)+0.5+1e-7) for v in values[:2]]
            if rounded[0]!=rounded[1]:return 'incomplete','CAD '+TAIL_LABELS[key].lower()+' differs at '+str(decimals)+' decimal places.'
        if any(str(i.get('severity','')).casefold() not in ('low','pass') for i in row['issues']):return 'unknown',None
        return 'complete',None
    if row['status']=='FAIL': return 'incomplete',None
    if group=='collar':
        values=[(row.get(key) or {}) for key in ('survey','master','cad')]
        if any(not isinstance(v,dict) or any(numeric(v.get(axis)) is None for axis in 'xyz') for v in values):
            return 'unknown','Required survey, master or CAD coordinates are missing or invalid.'
        if any(abs(numeric(v[axis])-numeric(values[0][axis]))>0.01+1e-9 for v in values[1:] for axis in 'xyz'):
            return 'incomplete','Coordinate evidence exceeds the 0.01 m agreement tolerance.'
    else:
        expected=numeric(row.get('expectedRegisterValue'));plot=row.get('plot') or {}
        value=numeric(plot.get('value')) if isinstance(plot,dict) else None
        if expected is None or value is None:
            return 'unknown','Required register or CAD gas value is missing or invalid.'
        # The serialized expected value is rounded to two decimals: allow that
        # rounding plus the engine's 0.005 gas comparison tolerance.
        if abs(expected-value)>0.01+1e-9:
            return 'incomplete','CAD gas value disagrees with the recorded register evidence.'
    if any(str(i.get('severity','')).casefold() not in ('low','pass') for i in row['issues']):
        return 'unknown',None
    return 'complete',None


def worst_freshness(values):
    return max(values,key=lambda v:FRESHNESS_ORDER.get(v,1),default='Not rechecked')


def outcome(state,fresh,bound):
    if not bound:return 'unknown',LEGACY
    if fresh=='Source changed':return 'unknown','Source changed — rerun'
    if fresh!='Unchanged':return 'unknown','Sources not rechecked'
    return state,{'incomplete':'Exceptions','unknown':'Review matching','complete':'Passed'}[state]


def parse_audit(content,metadata,verification,fingerprints=None,manifest=None):
    report,meta,verified=map(read_json,(content,metadata,verification))
    if not all(isinstance(v,dict) for v in (report,meta,verified)):raise ValueError('Choose the three JSON files from one completed audit run.')
    profile=PROFILES.get(report.get('site'))
    if not profile:raise ValueError('This import expects an Ironbark or Carborough Downs combined CAD audit.')
    if not isinstance(report.get('inputs'),dict):raise ValueError('Audit input provenance is missing.')
    sources,has_tails=tail_sources(report,meta,profile)
    dependencies={group:roles for group,roles in DEPENDENCIES.items() if group!='tails'}
    if has_tails:dependencies['tails']=('baseDwg','tailWorkbookSet',*[role for role in sources if role.startswith('tailWorkbook')])
    for key in ('profile','site','siteName'):
        if meta.get(key) is not None and profile_for_site(meta[key])['key']!=profile['key']:
            raise ValueError('Audit and completion metadata identify different sites.')
    if (report.get('masterSheet') is not None or profile['key']=='carborough') and report.get('masterSheet')!=profile['master_sheet']:
        raise ValueError('Audit master worksheet does not match its site profile.')
    generated=timestamp(report.get('generatedAt'));finished=timestamp(meta.get('generatedAt'))
    if not generated<=finished<=generated+timedelta(hours=1) or finished>datetime.now(timezone.utc)+timedelta(minutes=5):
        raise ValueError('Audit and completion metadata do not describe the same completed run.')
    if meta.get('allAnalysisUsedLocalCopies') is not True or meta.get('sourceFilesUnchanged') is not True:
        raise ValueError('The audit must confirm source files were unchanged and analysis used copies.')
    sheets={'Summary','Collar Exceptions','Collar All','Gas Exceptions','Gas All','Source Quality','Audit Basis'}
    if has_tails:sheets.update(('Tail Exceptions','Tail All','Tail Details','Tail Inputs'))
    verified_sheets={s.get('name') for s in verified.get('sheets',[]) if isinstance(s,dict)} or set(verified.get('renderedSheets',[]))
    if not sheets<=verified_sheets or verified.get('formulaErrors') or verified.get('allCellsVerified') is False:
        raise ValueError('Report verification is incomplete or contains errors.')
    if verified.get('workbook')!=meta.get('report'):raise ValueError('Verification and run metadata refer to different reports.')
    fingerprints={} if fingerprints is None else fingerprints
    allowed_fingerprints=set(sources)|({'tailWorkbookSet'} if has_tails else set())
    if not isinstance(fingerprints,dict) or set(fingerprints)-allowed_fingerprints:raise ValueError('Invalid source fingerprints.')
    source_meta={}
    for source in meta.get('sources',[]):
        if not isinstance(source,dict):raise ValueError('Source metadata is invalid.')
        name=str(source.get('Source','')).replace('\\','/').rsplit('/',1)[-1]
        if name in source_meta:raise ValueError('Duplicate source metadata: '+name)
        source_meta[name]=source
    source_checks={};source_hashes={}
    for role,path in sources.items():
        filename=path.rsplit('/',1)[-1];source=source_meta.get(filename)
        if not source:raise ValueError('Audit metadata is missing a source checksum: '+filename)
        source_hashes[role]=checksum(source.get('CopyHash'))
        analysis_hash=source_hashes[role]
        if role=='master' and profile['key']=='carborough':
            conversion=meta.get('masterLocalConversion') or {}
            analysis_hash=checksum(conversion.get('auditCopyHash'))
            if windows_path(conversion.get('auditCopy'))!=windows_path(report.get('inputs',{}).get('master',{}).get('path')):
                raise ValueError('Converted master input does not match its completion metadata.')
        if role not in ('baseDwg','gasDwg') and checksum(report.get('inputs',{}).get(role,{}).get('sha256'))!=analysis_hash:
            raise ValueError('Audit inputs and completion metadata have different checksums: '+filename)
        current=fingerprints.get(role)
        source_checks[role]='Not rechecked' if current is None else 'Unchanged' if checksum(current)==source_hashes[role] else 'Source changed'
    if has_tails:
        source_hashes['tailWorkbookSet']=tail_set_checksum(report['tailWorkbookSet'])
        current=fingerprints.get('tailWorkbookSet')
        source_checks['tailWorkbookSet']='Not rechecked' if current is None else 'Unchanged' if checksum(current)==source_hashes['tailWorkbookSet'] else 'Source changed'
    manifest_data=validate_manifest(content,metadata,verification,manifest,report,meta,verified,source_meta,profile,sources) if manifest is not None else None
    bound=manifest_data is not None
    engine_version=(manifest_data or {}).get('engine',{}).get('version')
    local_generated=generated.astimezone(AUDIT_TIMEZONE)
    records=[];seen=set();date=local_generated.date().isoformat();warnings=[]
    checked_at=datetime.now(timezone.utc).isoformat()
    for group,roles in dependencies.items():
        section=report.get(group,{});rows=section.get('rows')
        if not isinstance(rows,list) or len(rows)>10000 or section.get('rowCount')!=len(rows):raise ValueError('Audit row count does not match its records.')
        expected=meta.get(group,{}).get({'collar':'finalPickupBores','gas':'registerBores','tails':'rowCount'}[group])
        if expected!=len(rows):raise ValueError('Audit and completion metadata have different row counts.')
        fresh=worst_freshness(source_checks[k] for k in roles)
        for index,row in enumerate(rows,1):
            if not isinstance(row,dict):raise ValueError('Audit record is invalid.')
            hole=str(row.get('bore','')).strip().upper()
            if not hole or len(hole)>200 or (group,hole) in seen or row.get('status') not in (('PASS','FAIL','REVIEW') if group=='tails' else ('PASS','FAIL')):
                raise ValueError('Audit contains a missing/duplicate borehole or invalid status.')
            if group=='tails' and not re.fullmatch(r'IB[- ]?\d[A-Z0-9 -]*',hole):
                raise ValueError('Ironbark tail evidence contains a borehole from another site or an invalid identity.')
            seen.add((group,hole));issues=row.get('issues',[])
            if not isinstance(issues,list) or any(not isinstance(i,dict) for i in issues):raise ValueError('Invalid audit findings.')
            evidence_result,reason=evidence_state(group,{**row,'issues':issues})
            if group=='tails' and not tail_layer_coverage(engine_version):
                evidence_result='unknown';reason='; '.join(v for v in (reason,TAIL_LAYER_RERUN) if v)
            if group=='gas' and row.get('expectedMetricLabel') is not None and row['expectedMetricLabel']!=profile['gas_metric']:
                evidence_result,reason='unknown','Gas comparison basis does not match the site profile.'
            state,status=outcome(evidence_result,fresh,bound)
            detail='; '.join([str(i.get('issue','')) for i in issues]+([reason] if reason else [])) or 'Checks passed in the recorded audit.'
            metrics=dict(group=group,site=profile['site'],profile=profile['key'],gas_metric=profile['gas_metric'],state=state,audit_at=generated.isoformat(),run_id=meta.get('runId'),
                         source_check=fresh if bound else 'Unbound legacy audit',checked_at=checked_at,detail=detail,
                         audit_status=row['status'],manifest_bound=bound,run_groups=list(dependencies),source_checks={k:source_checks[k] for k in roles},
                         source_hashes={k:source_hashes[k] for k in roles},evidence=row)
            if group=='tails':metrics.update(engine_version=engine_version,tail_layer_coverage_verified=tail_layer_coverage(engine_version))
            fields={'Borehole':hole,'Audit date':date,'Check':group,'Outcome':status,'Findings':detail,
                    'Drawing':sources['gasDwg' if group=='gas' else 'baseDwg'].rsplit('/',1)[-1]}
            cad=row.get('plot' if group=='gas' else 'cad') or {}
            fields['CAD handle']=cad.get('handle') if isinstance(cad,dict) else None
            if group=='collar':
                for label,key in [('Final survey','survey'),('Master','master'),('CAD','cad')]:
                    values=row.get(key) or {}
                    for axis in 'xyz':fields[label+' '+axis.upper()]=values.get(axis) if isinstance(values,dict) else None
            elif group=='gas':fields.update({'Gas metric':profile['gas_metric'],'Expected gas value':row.get('expectedRegisterValue'),'CAD gas value':cad.get('value') if isinstance(cad,dict) else None})
            else:
                fields.update({'Seam':row.get('seam'),'Tail workbook':row.get('sourceFile')})
                for key,label in TAIL_LABELS.items():
                    field_label=label[0].lower()+label[1:]
                    fields['Expected '+field_label]=row['expected'].get(key) if isinstance(row.get('expected'),dict) else None
                    fields['CAD '+field_label]=cad.get(key) if isinstance(cad,dict) else None
            records.append(dict(kind='cad_audit',sheet='CAD '+group,source_key=group+':'+hole,identifier=hole,hole_id=hole,
                site_id='',year=str(local_generated.year),record_date=date,status=status,fields=fields,metrics=metrics,source_row=index))
    if not records:raise ValueError('No CAD audit records were found.')
    if not bound:warnings.append(LEGACY+'. Original three-file imports cannot establish drawing provenance.')
    if has_tails:
        if not tail_layer_coverage(engine_version):warnings.append(TAIL_LAYER_RERUN)
        warnings.extend('Tail input review — '+(ntpath.basename(item['sourceFile']) if item.get('sourceFile') else 'workbook folder')+': '+str(item['error']) for item in report['tails']['workbookErrors'])
    if any(v!='Unchanged' for v in source_checks.values()):warnings.append('Changed or unchecked sources require a fresh audit before showing a current pass.')
    # A structured digest preserves the boundaries of the original files.
    parts=[hashlib.sha256(v).hexdigest() for v in (content,metadata,verification)]
    parts.extend([hashlib.sha256(manifest).hexdigest() if manifest is not None else None,fingerprints])
    digest=hashlib.sha256(json.dumps(parts,sort_keys=True).encode()).hexdigest()
    return dict(kind='cad_audit',label='CAD audit',filename=profile['label']+' CAD audit '+str(meta.get('runId','')),sha256=digest,
                records=records,sheets=['CAD '+group for group in dependencies],ignored_sheets=[],warnings=warnings,replace_all=True,
                generated_at=generated.isoformat(),source_checks=source_checks,source_metadata=meta,manifest=manifest_data,
                manifest_bound=bound,source_hashes=source_hashes,checked_at=checked_at,profile=profile['key'],site=profile['site'])


def site_key(record):
    value=str((record.get('metrics') or {}).get('site') or record.get('site_name') or record.get('project') or 'Ironbark No.1').strip()
    if value.casefold()=='ib':return 'ironbark' # Existing saved legacy site key.
    try:return profile_for_site(value)['key']
    except ValueError:return value.casefold()


def scope_key(record):
    return str(record.get('workspace_id') or ''),site_key(record)


def date_key(value):
    try:return timestamp(value).isoformat()
    except ValueError:return ''


def select_latest_cad_records(registers):
    """CAD rows only: call before date/category/hole cohort filtering.

    A run replaces its whole site/check population, including omitted holes.
    Later freshness checks replace duplicate runs in logistical destinations.
    """
    records=[r for r in registers if r.get('kind')=='cad_audit' and (r.get('metrics') or {}).get('group') in DEPENDENCIES]
    newest={}
    for r in records:
        m=r['metrics']
        run=(date_key(m.get('audit_at')),str(m.get('run_id') or ''))
        # A completed combined run can legitimately contain zero gas rows.
        # Its collar rows still carry the empty gas snapshot's run watermark.
        for group in m.get('run_groups',[m['group']]):
            if group not in DEPENDENCIES:continue
            key=(*scope_key(r),group)
            newest[key]=max(newest.get(key,('','')),run)
    selected={}
    for r in records:
        m=r['metrics'];key=(*scope_key(r),m['group'])
        if (date_key(m.get('audit_at')),str(m.get('run_id') or ''))!=newest[key]:continue
        hole=str(r.get('hole_id') or '').strip().upper();row_key=(*key,hole)
        # Ties must never let an unchanged duplicate hide a stale result.
        rank=(date_key(m.get('checked_at')),FRESHNESS_ORDER.get(m.get('source_check'),1),str(r.get('id') or ''))
        if not m.get('manifest_bound'):
            r=deepcopy(r);r['status']=LEGACY
            r['metrics'].update(state='unknown',source_check='Unbound legacy audit')
            r.setdefault('fields',{})['Outcome']=LEGACY
        elif m['group']=='tails' and not (m.get('tail_layer_coverage_verified') is True and tail_layer_coverage(m.get('engine_version'))):
            # v1.2.0 missed two real drawing-layer spellings. Do not keep its
            # false missing-POINT results current while waiting for a rerun.
            r=deepcopy(r);r['status']='Review matching';m=r['metrics']
            detail=str(m.get('detail') or '')
            if TAIL_LAYER_RERUN not in detail:detail='; '.join(v for v in (detail,TAIL_LAYER_RERUN) if v)
            m.update(state='unknown',detail=detail,tail_layer_coverage_verified=False)
            r.setdefault('fields',{}).update(Outcome=r['status'],Findings=detail)
        if row_key not in selected or rank>selected[row_key][0]:selected[row_key]=(rank,r)
    return [value[1] for _,value in sorted(selected.items())]


def cad_collar_fields(registers):
    """One derived source per company/site/hole, preventing fake conflicts."""
    groups=defaultdict(list)
    for r in select_latest_cad_records(registers):groups[(*scope_key(r),str(r['hole_id']).strip().upper())].append(r)
    result=[]
    for (_,site,hole),rows in sorted(groups.items()):
        fields={'CAD '+r['metrics']['group']+' QAQC':r['status'] for r in rows}
        for row in rows:
            if row['metrics']['group']=='tails':
                fields['CAD tails audit date']=row['record_date']
                fields['CAD tails findings']=row['metrics'].get('detail','')
        latest=max(rows,key=lambda r:date_key(r['metrics'].get('audit_at')))
        fields['CAD audit date']=latest['record_date']
        fields['CAD source check']=worst_freshness(r['metrics'].get('source_check','Not rechecked') for r in rows)
        result.append(dict(row=latest,hole_id=hole,site=latest['metrics'].get('site') or latest.get('site_name') or latest.get('project') or site,fields=fields,records=rows))
    return result


def invalidate_cad_freshness(registers,role,sha256,checked_at=None,site='ironbark'):
    """Changed CAD rows only; caller persists them in its transaction.

    Pass all active CAD rows in the SAME company/site, not just the workbook's
    logistical destination. Matching hashes never restore a stale check:
    only a complete source recheck/run may do that.
    """
    if role not in ('master','survey','gasRegister'):raise ValueError('Unsupported workbook dependency.')
    profile=profile_for_site(site)
    current=checksum(sha256);when=timestamp(checked_at).isoformat() if checked_at else datetime.now(timezone.utc).isoformat()
    changed=[]
    for original in registers:
        if original.get('kind')!='cad_audit' or site_key(original)!=profile['key']:continue
        old=original.get('metrics') or {}
        if role not in DEPENDENCIES.get(old.get('group'),()):continue
        previous=(old.get('source_hashes') or {}).get(role)
        if previous and checksum(previous)==current:continue
        r=deepcopy(original);m=r['metrics'];checks=m.setdefault('source_checks',{})
        checks[role]='Source changed' if previous else 'Not rechecked'
        m['checked_at']=when
        m['source_check']=worst_freshness(checks.values()) if m.get('manifest_bound') else 'Unbound legacy audit'
        m['state'],r['status']=outcome('unknown',m['source_check'],m.get('manifest_bound',False))
        r.setdefault('fields',{})['Outcome']=r['status']
        m.setdefault('invalidated_by',{})[role]={'sha256':current,'checked_at':when}
        changed.append(r)
    return changed


def refresh_visible_cad(cur,registers,workspace_id):
    """Read-only freshness overlay for CAD destinations the user cannot update.

    Source imports and CAD rows remain protected by their ordinary SELECT RLS.
    No writes, lock escalation or new wall-clock check claims are made here.
    Only a source imported after the audit can invalidate its recorded result.
    """
    rows=list(registers)
    eligible=[i for i,r in enumerate(rows) if r.get('kind')=='cad_audit' and site_key(r) in PROFILES
              and str(r.get('workspace_id') or workspace_id)==str(workspace_id)]
    if not eligible:return rows
    if not workspace_id:raise ValueError('Company scope is required for CAD freshness.')
    aliases=[alias for profile in PROFILES.values() for alias in profile['project_aliases']]
    cur.execute("""SELECT DISTINCT ON (p.name,i.kind) i.kind,i.sha256,i.created_at,i.id,p.name AS site
        FROM project_register_imports i JOIN projects p
          ON p.id=i.project_id AND p.workspace_id=i.workspace_id
        WHERE i.workspace_id=%s AND i.kind IN ('boreholes','survey','gas')
          AND regexp_replace(lower(p.name),'[^a-z0-9]','','g')=ANY(%s::text[]) AND p.program='Exploration'
        ORDER BY p.name,i.kind,i.created_at DESC,i.id DESC""",(workspace_id,aliases))
    latest={}
    for source in cur.fetchall():
        try:profile=profile_for_site(source.get('site'))
        except ValueError:continue
        key=(profile['key'],source.get('kind'))
        rank=(date_key(source.get('created_at')),int(source.get('id') or 0))
        if key not in latest or rank>latest[key][0]:latest[key]=(rank,source)
    for (profile_key,_),(_,source) in latest.items():
        role={'boreholes':'master','survey':'survey','gas':'gasRegister'}.get(source.get('kind'))
        imported_at=date_key(source.get('created_at'))
        if not role or not imported_at:continue
        for index in eligible:
            record=rows[index];audit_at=date_key((record.get('metrics') or {}).get('audit_at'))
            if site_key(record)!=profile_key or not audit_at or imported_at<=audit_at:continue
            changed=invalidate_cad_freshness([record],role,source['sha256'],imported_at,site=profile_key)
            if not changed:continue
            overlaid=changed[0]
            # Preserve a later actual source check; invalidated_by records the
            # dependency import time rather than pretending this read ran CAD.
            overlaid['metrics']['checked_at']=max(imported_at,date_key(record['metrics'].get('checked_at')))
            overlaid['metrics']['freshness_overlay']=True
            rows[index]=overlaid
    return rows


def cad_metrics(registers):
    """Input must use the current site snapshot before cohort filtering."""
    from qaqc_trackers import metric
    selected=select_latest_cad_records(registers);result=[]
    for group,title in [('collar','CAD collar agreement'),('gas','CAD gas annotation agreement'),('tails','Coal seam tail and intersection agreement')]:
        rows=[r for r in selected if r['metrics']['group']==group]
        if not rows:continue
        dates=sorted({r['record_date'].isoformat() if hasattr(r['record_date'],'isoformat') else str(r['record_date']) for r in rows})
        m=metric('cad-'+group,4,title,[(r['hole_id'],r['metrics']['state']) for r in rows], 'audited holes')
        m['labels']={'complete':'Passed','incomplete':'Exceptions','unknown':'Review / rerun'}
        m['center']='passed';m['audit_date']='Audit '+(' – '.join(dates) if len(dates)>1 else dates[0])
        m['holes']=[dict(hole=r['hole_id'],state=r['metrics']['state'],category='CAD '+group,detail=r['status']+' · '+r['metrics']['detail']) for r in rows]
        result.append(m)
    return result

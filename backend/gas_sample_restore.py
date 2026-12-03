"""Add only unambiguous missing Sample Dispatch rows supported by gas results."""
from collections import defaultdict
from psycopg2.extras import Json
from borehole_library import library_scope
from borehole_grid import load_edits, overlay_edits
from project_register_parser import number
from audit import record_audit_event


def key(value): return str(value or '').strip().upper()


def propose_samples(gas_rows, headers, existing, columns):
    holes=defaultdict(list); samples=defaultdict(list); batches=defaultdict(list)
    for h in headers:
        if h.get('fields'): holes[key(h['borehole'])].append(h)
    for r in existing:
        if r['fields'].get('SampleNo'): samples[(key(r['borehole']),key(r['fields']['SampleNo']))].append(r)
    for r in gas_rows: batches[(key(r.get('hole_id')),key(r.get('metrics',{}).get('client_sample_id')))].append(r)
    proposed=[]; findings=[]; present=0
    for (hole,sample),group in batches.items():
        r=group[0];m=r.get('metrics',{});ref=r.get('filename','')+' · '+r['sheet']+' row '+str(r['source_row'])
        def issue(message): findings.append(dict(hole=hole,sample=sample,detail=message,source=ref))
        if not hole or not sample: issue('Borehole or client sample number missing; no sample added.');continue
        if len({(x['metrics'].get('sample_id'),x['metrics'].get('from_m'),x['metrics'].get('to_m'),x['metrics'].get('gas_content_sample_ash')) for x in group})!=1:
            issue('Client sample ID has multiple gas results or intervals; no sample added.');continue
        if m.get('gas_content_sample_ash') is None: issue('No numeric gas test result; sample evidence needs review.');continue
        matches=samples.get((hole,sample),[])
        dispatch=[x for x in matches if x['sheet']=='Sample Dispatch']
        if dispatch: present+=1;continue
        choices=holes.get(hole,[])
        if len(choices)>1 and matches:
            identities={(x['source_project'],x['version']) for x in matches}
            choices=[h for h in choices if (h['source_project'],h['version']) in identities]
        if len(choices)!=1: issue('No unique borehole/version match; no sample added.');continue
        h=choices[0];a,b=m.get('from_m'),m.get('to_m')
        if a is None or b is None or a<0 or b<a: issue('Sample depths are missing or invalid; no sample added.');continue
        # A matching lithology sample can carry corrected depths. Do not replace them with lab depths.
        intervals={(number(x['fields'].get('FromDepth')),number(x['fields'].get('ToDepth'))) for x in matches if x['sheet']=='Lithology' and x['source_project']==h['source_project'] and x['version']==h['version']}
        if intervals and (len(intervals)!=1 or any(x is None or y is None or abs(x-a)>0.01 or abs(y-b)>0.01 for x,y in intervals)):
            issue('Gas-result depths disagree with the existing sample interval; review corrected depths before adding.');continue
        fields={'Project':h['source_project'],'Borehole':h['borehole'],'Borehole Version':h['version'],'SampleNo':m['client_sample_id'],'SampFromDepth':a,'SampToDepth':b,
                'LabName':'GeoGAS','Comments':'Added from gas test result: GeoGAS '+str(m.get('sample_id') or r['identifier'])+'; '+ref+'. Dispatch date not provided.'}
        purposes={x['fields']['SamplePurpose'] for x in matches if x['fields'].get('SamplePurpose')}
        if len(purposes)==1: fields['SamplePurpose']=next(iter(purposes))
        if not set(fields)<=set(columns): issue('Export columns cannot retain the sample details and source reference; no sample added.');continue
        proposed.append(dict(source_project=h['source_project'],borehole=h['borehole'],version=h['version'],fields=fields,from_depth=a,to_depth=b,source=ref))
    return dict(rows=proposed,findings=findings,already_present=present)


def restore_gas_samples(cur,request,gas_rows):
    workspace,_,_=library_scope(cur,request)
    cur.execute("SELECT * FROM borehole_library_imports WHERE workspace_id=%s AND site_name='Ironbark No.1' AND active AND status='published' FOR UPDATE",(workspace,))
    job=cur.fetchone()
    if not job: return dict(added=0,already_present=0,findings=[dict(detail='No active Ironbark site library. Gas results were retained in the register.')])
    library_scope(cur,request,True,job['business_project_id'])
    iid=str(job['id']);edits=load_edits(cur,iid)
    cur.execute('SELECT source_project,borehole,version,source_row,fields FROM borehole_library_headers WHERE import_id=%s',(iid,))
    headers=list(overlay_edits(cur.fetchall(),edits,'Borehole Header'))
    cur.execute("SELECT source_project,borehole,version,sheet,source_row,fields FROM borehole_library_records WHERE import_id=%s AND sheet IN ('Lithology','Sample Dispatch')",(iid,))
    existing=list(overlay_edits(cur.fetchall(),edits))
    result=propose_samples(gas_rows,headers,existing,job['summary'].get('columns',{}).get('Sample Dispatch',[]))
    cur.execute("SELECT coalesce(max(source_row),1) n FROM borehole_library_records WHERE import_id=%s AND sheet='Sample Dispatch'",(iid,));nextrow=cur.fetchone()['n']
    for row in result['rows']:
        nextrow+=1
        cur.execute("""INSERT INTO borehole_library_records(import_id,workspace_id,business_project_id,campaign_id,source_project,borehole,version,sheet,source_row,from_depth,to_depth,fields)
            VALUES(%s,%s,%s,%s,%s,%s,%s,'Sample Dispatch',%s,%s,%s,%s)""",
            (iid,job['workspace_id'],job['business_project_id'],job.get('campaign_id'),row['source_project'],row['borehole'],row['version'],nextrow,row['from_depth'],row['to_depth'],Json(row['fields'])))
    added=len(result['rows'])
    if added:
        summary=dict(job['summary']);summary.setdefault('original_counts',dict(summary.get('counts',{})))
        summary['counts']=dict(summary.get('counts',{}));summary['counts']['Sample Dispatch']=summary['counts'].get('Sample Dispatch',0)+added
        summary['gas_sample_additions']=summary.get('gas_sample_additions',0)+added
        cur.execute('UPDATE borehole_library_imports SET summary=%s,updated_at=now() WHERE id=%s',(Json(summary),iid))
        record_audit_event(cur,action='import',entity_type='borehole_library_gas_samples',entity_key=iid,details={'added':added,'samples':result['rows']})
    return dict(added=added,already_present=result['already_present'],findings=result['findings'])

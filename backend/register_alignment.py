"""Evidence-backed reconciliation; never treat every workbook as the same population."""
from collections import defaultdict
from project_register_parser import norm, number
from ironbark_sources import SOURCES
from project_sites import normalise_site_id, is_ironbark_site_id, source_site


def key(v): return str(v or '').strip().upper()


def alignment(records, exclude_historical=False, allowed_holes=None, site=''):
    from qaqc_site_audit import historical_hole
    records=list(records)
    sites=defaultdict(set)
    ironbark=source_site(site)=='Ironbark No.1'
    for r in records:
        if r['kind']!='boreholes' or r['sheet'] in ('Sheet2','Service Hole delay tracker'): continue
        hole=key(r.get('hole_id'))
        if hole and r.get('site_id') and not (ironbark and is_ironbark_site_id(hole,site)):
            sites[normalise_site_id(r['site_id'],site)].add(hole)
    def resolved(value):
        hole=key(value)
        if ironbark and is_ironbark_site_id(hole,site):
            hole=normalise_site_id(hole,site)
            candidates=sites.get(hole,set())
            if len(candidates)==1:return next(iter(candidates))
        return hole
    rows = [r for r in records if not (exclude_historical and historical_hole(resolved(r.get('hole_id'))))]
    allowed_keys={resolved(hole) for hole in allowed_holes} if allowed_holes is not None else None
    bykind = defaultdict(list)
    for r in rows: bykind[r['kind']].append(r)
    findings = []
    def ref(r):
        return dict(filename=r.get('filename',''), sheet=r['sheet'], row=r['source_row'], identifier=r['identifier'])
    def add(code, hole, detail, sources, values=None):
        if allowed_keys is not None and resolved(hole) not in allowed_keys: return
        findings.append(dict(code=code,hole=hole,detail=detail,sources=[ref(r) for r in sources],values=values or []))
    masters = defaultdict(list)
    for r in bykind['boreholes']:
        if r['sheet'] in ('Sheet2','Service Hole delay tracker'): continue
        masters[resolved(r.get('hole_id'))].append(r)
    # Missing master links are tested only for records that explicitly identify a hole.
    for kind in ('samples','gas','gas_results'):
        for r in bykind[kind]:
            hole = resolved(r.get('hole_id'))
            if ironbark and is_ironbark_site_id(hole,site) and len(sites.get(hole,set()))>1:
                add('ambiguous_site',hole,'Site ID links to multiple master holes; the borehole link needs review.',[r]);continue
            if hole and masters and hole not in masters:
                add('missing_master',hole,'Recorded in '+kind.replace('_',' ')+' but no matching master borehole.',[r])
    for r in bykind['samples']:
        hole = resolved(r.get('hole_id')); matched = masters.get(hole, [])
        master_sites = {normalise_site_id(m['site_id'],site) for m in matched if m.get('site_id')}
        if r.get('site_id') and master_sites and normalise_site_id(r['site_id'],site) not in master_sites:
            add('site_conflict',hole,'Sample tracking and master borehole site IDs disagree.',[r]+matched,[r['site_id'],sorted(master_sites)])
        for batch in r.get('metrics',{}).get('batches',[]):
            field = {'Geotech':'geotech','FI':'frictional ignition','Spon Comb':'spon comb','CQ':'quality'}.get(batch['category'])
            for m in matched:
                values = {norm(k):v for k,v in m['fields'].items()}
                if norm(values.get(field)) in ('no','n','false','0'):
                    add('sample_conflict',hole,batch['category']+' samples are tracked, but master explicitly says No.',[r,m],[batch['status'],values[field]])
    # Final pickups are actual survey evidence. Pegging/requested positions are deliberately not compared to final collar coordinates.
    for r in bykind['survey']:
        if r['metrics'].get('survey_type') != 'final' or not r['metrics'].get('survey_date'): continue
        hole = resolved(r.get('hole_id'))
        if ironbark and is_ironbark_site_id(hole,site) and len(sites.get(hole,set()))>1:
            add('ambiguous_site',hole,'Final survey site links to multiple master holes; match needs review.',[r]);continue
        if not hole:
            candidates = sites.get(normalise_site_id(r.get('site_id'),site),set())
            if len(candidates) == 1: hole = next(iter(candidates))
            elif len(candidates) > 1:
                add('ambiguous_site',r.get('site_id'),'Final survey site links to multiple master holes; match needs review.',[r]); continue
        if exclude_historical and historical_hole(hole): continue
        if hole and masters and hole not in masters:
            add('missing_master',hole,'Final survey has no matching master borehole.',[r])
        for m in masters.get(hole,[]):
            for field in ('easting','northing','rl'):
                a,b = number(r['metrics'].get(field)),number(m['metrics'].get(field))
                if a is not None and b is not None and abs(a-b)>0.1+1e-9:
                    add('survey_conflict',hole,'Final pickup '+field+' differs from master by more than 0.10 m.',[r,m],[a,b])
    # GeoGAS sample IDs are compared only with GeoGAS IDs (never client sample/canister IDs).
    gasids = defaultdict(list)
    for r in bykind['gas_results']: gasids[key(r['identifier'])].append(r)
    for sample, group in gasids.items():
        distinct = {(resolved(r.get('hole_id')),r['metrics'].get('from_m'),r['metrics'].get('to_m'),r['metrics'].get('gas_content_sample_ash')) for r in group}
        if len(distinct)>1: add('sample_id_conflict',group[0].get('hole_id'),'GeoGAS sample '+sample+' has conflicting identities, depths or results.',group)
        for r in group:
            a,b=r['metrics'].get('from_m'),r['metrics'].get('to_m')
            if a is not None and b is not None and b<a: add('depth_order',r.get('hole_id'),'Gas sample depth to is less than depth from.',[r],[a,b])
    for r in bykind['gas']:
        if r['sheet'] != 'Inseam': continue
        sample = key(r['identifier'])
        if gasids and sample not in gasids:
            add('sample_not_linked','', 'Compliance GeoGAS sample '+sample+' is absent from master gas results; check whether the master covers this sample.',[r])
    for r in bykind['inventory']:
        stock = r['metrics'].get('stock')
        if stock is not None and stock < 0: add('negative_stock','', 'Consumable stock is negative.',[r],[stock])
    present = set(r['kind'] for r in records)
    missing = [path.split('/')[-1] for kind,path in SOURCES if kind not in present]
    return dict(findings=findings, count=len(findings), missing_sources=missing,
        note='Exact borehole and GeoGAS sample IDs; Ironbark short site IDs use the IB- prefix and unique explicit borehole links. Suffixes remain distinct. Final survey tolerance 0.10 m. Planned coordinates, different seams/gas bases and unrelated consumables are not compared. Missing source files mean the check is incomplete.')

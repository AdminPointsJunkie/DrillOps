"""Locations for authorised EOS work, without exposing the collar library."""
from collections import defaultdict
from functools import lru_cache
import re

from borehole_collars import assemble_collars, apply_collar_cells, identity
from project_sites import source_site, normalise_site_id, is_ironbark_site_id


@lru_cache(maxsize=4)
def _transformer(epsg):
    from pyproj import Transformer
    return Transformer.from_crs(epsg, 4326, always_xy=True)


def position(row):
    fields = row['fields']
    # The original mine plans and DrillOps planner use AGD84 / AMG zone 55.
    # Respect an explicit survey datum. Never project an unknown grid as AMG.
    sources = {row['provenance'].get(axis) for axis in ('Easting','Northing')}
    if None in sources or (len(sources)>1 and 'DrillOps edit' not in sources):
        return None
    source = 'DrillOps edit' if 'DrillOps edit' in sources else sources.pop()
    datum = re.sub('[^A-Z0-9]', '', identity(fields.get('Datum')))
    if source == 'Plan' and row['provenance'].get('Datum') != 'DrillOps edit':
        datum = ''
    elif fields.get('Zone') not in (None, '', 55):
        return None
    epsg = {'':20355, 'AGD84':20355, 'AMG':20355, 'AMG84':20355, 'AGD1984':20355,
            'GDA94':28355, 'GDA1994':28355, 'MGA94':28355,
            'GDA2020':7855, 'MGA2020':7855, 'WGS84':32755}.get(datum)
    if not epsg or not fields.get('Easting') or not fields.get('Northing'):
        return None
    try:
        lng, lat = _transformer(epsg).transform(float(fields['Easting']), float(fields['Northing']))
    except (TypeError, ValueError, OverflowError):
        return None
    if 110 <= lng <= 155 and -45 <= lat <= -10:
        return dict(lat=lat, lng=lng, source=source)


def match_locations(activities, collars, workspace_id, contractor, plans=()):
    """Return only unambiguous matches to visible contractor activities."""
    by_hole, by_pad = {}, defaultdict(set)
    plan_sites, saved_positions = defaultdict(set), defaultdict(set)
    for plan in plans:
        site = source_site(plan.get('site_name')) or source_site(plan.get('project'))
        if not site:
            continue
        hole = normalise_site_id(plan['hole_id'], site)
        plan_sites[identity(plan['project']), identity(plan['program']), hole].add(site)
        lat, lng = plan.get('lat'), plan.get('lng')
        if lat and lng and -45 <= lat <= -10 and 110 <= lng <= 155:
            saved_positions[site, hole].add((lat, lng))
    for row in collars:
        fields = row['fields']
        site, hole = fields['Site'], fields['Borehole']
        if site == 'Unassigned':
            continue
        by_hole[site, hole] = row
        if site == 'Ironbark No.1' and not is_ironbark_site_id(hole, site):
            for value in row['conflicts'].get('Site ID', [{'value':fields.get('Site ID')}]):
                if is_ironbark_site_id(value['value'], site):
                    by_pad[normalise_site_id(value['value'], site)].add(hole)

    sites, pads = defaultdict(set), defaultdict(set)
    for a in activities:
        key = (identity(a['project']), identity(a['program']), identity(a['hole_num']))
        site = source_site(a['project']) or source_site(a['site_name'])
        if not site and len(plan_sites[key]) == 1:
            site = next(iter(plan_sites[key]))
        if not site:
            continue
        sites[key].add(site)
        if site == 'Ironbark No.1' and is_ironbark_site_id(a['site_name'], site) and not is_ironbark_site_id(key[2], site):
            pad = normalise_site_id(a['site_name'], site)
            pads[key].add(pad)
            by_pad[pad].add(key[2])

    result = []
    for key, choices in sites.items():
        if len(choices) != 1:
            continue
        site = next(iter(choices))
        project, program, hole = key
        target = normalise_site_id(hole, site)
        if site == 'Ironbark No.1' and is_ironbark_site_id(target, site):
            if len(by_pad[target]) > 1:
                continue
            target = next(iter(by_pad[target]), target)
        row = by_hole.get((site, target))
        # A planner placeholder can locate a named EOS hole only with an
        # explicit, one-to-one pad link. Never conflate suffixes on shared pads.
        if not row and len(pads[key]) == 1:
            pad = next(iter(pads[key]))
            if by_pad[pad] == {hole}:
                row = by_hole.get((site, pad))
        if not row or row['removed']:
            continue
        point = position(row)
        stored = saved_positions[site, row['fields']['Borehole']]
        if not point and len(stored)==1 and not any(axis in row['provenance'] for axis in ('Easting','Northing')):
            lat, lng = next(iter(stored))
            point = dict(lat=lat, lng=lng, source='Plan')
        if point:
            result.append(dict(workspace_id=workspace_id, contractor=contractor, project=project,
                               program=program, hole_num=hole, site=site, **point))
    return result


def report_locations(cur, workspace_id, contractor):
    # Keep the request's RLS project/campaign settings throughout. No change
    # to selectors, no historical runs, document contents or costs returned.
    cur.execute("""SELECT DISTINCT project, program, hole_num, site_name FROM activities
        WHERE workspace_id=%s AND contractor=%s AND nullif(trim(hole_num),'') IS NOT NULL""",
        (workspace_id, contractor))
    activities = cur.fetchall()
    if not activities:
        return []
    names = sorted({identity(a['hole_num']) for a in activities})
    # Keep explicit pad links even outside the selection to detect shared pads.
    cur.execute("""SELECT h.import_id,h.source_row,h.source_project,h.borehole,h.version,i.site_name,
            h.fields || coalesce(e.edits,'{}'::jsonb) fields, e.columns
        FROM borehole_library_headers h JOIN borehole_library_imports i
          ON i.id=h.import_id AND i.workspace_id=h.workspace_id
        LEFT JOIN LATERAL (
            SELECT jsonb_object_agg(column_name,value) edits, array_agg(column_name) columns
            FROM borehole_library_cells WHERE workspace_id=h.workspace_id AND import_id=h.import_id
              AND sheet='Borehole Header' AND source_row=h.source_row
        ) e ON true
        WHERE h.workspace_id=%s AND i.active AND i.status='published'
          AND (upper(trim(h.borehole))=ANY(%s) OR
               upper(trim(coalesce(e.edits->>'SiteId',h.fields->>'SiteId'))) ~ '^(IB-)?[0-9]{2}-[0-9]{3}[A-Z]*$')""",
        (workspace_id, names))
    headers = [dict(h, corrected_columns=h['columns'] or []) for h in cur.fetchall()]
    cur.execute("""SELECT id,project,program,site_name,hole_id,site_id,easting,northing,lat,lng FROM boreholes
        WHERE workspace_id=%s AND contractor IN ('Company',%s)""", (workspace_id, contractor))
    plans = cur.fetchall()
    cur.execute("""SELECT r.id,r.kind,r.hole_id,r.site_id,r.fields,p.name project
        FROM project_register_records r JOIN projects p ON p.id=r.project_id AND p.workspace_id=r.workspace_id
        WHERE r.workspace_id=%s AND r.active AND r.kind='boreholes'
          AND (upper(trim(r.hole_id))=ANY(%s) OR upper(trim(r.site_id)) ~ '^(IB-)?[0-9]{2}-[0-9]{3}[A-Z]*$')""",
        (workspace_id, names))
    # Exclude unassigned sources: a report subset cannot establish that a
    # matching identifier is globally unique across mines.
    plans = [p for p in plans if source_site(p['site_name']) or source_site(p['project'])]
    registers = [r for r in cur.fetchall() if source_site(r['project'])]
    rows = assemble_collars([h for h in headers if source_site(h['site_name'])], plans, registers, [])
    cur.execute("""SELECT * FROM borehole_collar_cells WHERE workspace_id=%s
        AND column_name IN ('Easting','Northing','Datum','Zone','Site ID','__removed__')""", (workspace_id,))
    return match_locations(activities, apply_collar_cells(rows, cur.fetchall()), workspace_id, contractor, plans)

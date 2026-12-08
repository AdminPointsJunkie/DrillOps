"""Read-only review of current DrillOps data against its loaded 1Point snapshot.

This is not a connection to the live 1Point database. Import identities and
worksheet positions are retained so a review links to the existing export.
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode

from fastapi import APIRouter, Query, Request, Response
from borehole_collars import identity, read_collars
from borehole_dates import normalise_date_fields
from borehole_grid import NUMERIC
from borehole_library import library_scope
from borehole_library_parser import SHEETS
from project_sites import validate_site


ACTIVE_IMPORTS = """SELECT id,site_name,filename,sha256,summary,created_at,updated_at
    FROM borehole_library_imports WHERE workspace_id=%s AND active AND status='published'
    AND (%s='' OR site_name=%s) ORDER BY site_name,created_at DESC,id"""
LATEST_IMPORTS = """SELECT DISTINCT ON (site_name) id,site_name,filename,status,active,created_at
    FROM borehole_library_imports WHERE workspace_id=%s AND (%s='' OR site_name=%s)
    ORDER BY site_name,created_at DESC,id DESC"""
CELL_CHANGES = """WITH source AS (
    SELECT import_id,workspace_id,'Borehole Header'::text sheet,source_row,source_project,borehole,version,fields
    FROM borehole_library_headers WHERE workspace_id=%s AND source_row>0
    UNION ALL SELECT import_id,workspace_id,sheet,source_row,source_project,borehole,version,fields
    FROM borehole_library_records WHERE workspace_id=%s
    ) SELECT i.site_name,c.import_id,s.source_project,s.borehole,s.version,c.sheet,c.source_row,
        c.column_name,s.fields->c.column_name imported_value,c.value current_value,c.revision,c.updated_at
    FROM borehole_library_cells c JOIN borehole_library_imports i
      ON i.id=c.import_id AND i.workspace_id=c.workspace_id
    JOIN source s ON s.import_id=c.import_id AND s.workspace_id=c.workspace_id
      AND s.sheet=c.sheet AND s.source_row=c.source_row
    WHERE c.workspace_id=%s AND i.active AND i.status='published' AND (%s='' OR i.site_name=%s)
    ORDER BY i.site_name,c.import_id,c.sheet,c.source_row,c.column_name"""
DISPATCH_ADDITIONS = """WITH ranked AS (
    SELECT r.import_id,r.source_project,r.borehole,r.version,r.source_row,r.fields,
        row_number() OVER (PARTITION BY r.import_id ORDER BY r.source_row DESC) appended_rank,
        count(*) OVER (PARTITION BY r.import_id) dispatch_count
    FROM borehole_library_records r JOIN borehole_library_imports i
      ON i.id=r.import_id AND i.workspace_id=r.workspace_id
    WHERE r.workspace_id=%s AND i.active AND i.status='published' AND r.sheet='Sample Dispatch'
      AND (%s='' OR i.site_name=%s)
    ) SELECT r.*,i.site_name,coalesce(e.patch,'{}'::jsonb) patch FROM ranked r
    JOIN borehole_library_imports i ON i.id=r.import_id AND i.workspace_id=%s
    LEFT JOIN LATERAL (SELECT jsonb_object_agg(column_name,value) patch FROM borehole_library_cells
      WHERE import_id=r.import_id AND workspace_id=%s AND sheet='Sample Dispatch' AND source_row=r.source_row) e ON true
    WHERE r.appended_rank<=coalesce((i.summary->>'gas_sample_additions')::integer,0)
    ORDER BY i.site_name,r.import_id,r.source_row"""
DETAIL_ONLY_HEADERS = """SELECT i.site_name,h.import_id,h.source_project,h.borehole,h.version
    FROM borehole_library_headers h JOIN borehole_library_imports i
      ON i.id=h.import_id AND i.workspace_id=h.workspace_id
    WHERE h.workspace_id=%s AND i.active AND i.status='published' AND h.source_row=0
      AND (%s='' OR i.site_name=%s) AND EXISTS (
        SELECT 1 FROM borehole_library_records r WHERE r.import_id=h.import_id AND r.workspace_id=h.workspace_id
          AND r.source_project=h.source_project AND r.borehole=h.borehole AND r.version=h.version AND r.sheet='Drilling')
    ORDER BY i.site_name,h.import_id,h.source_project,h.borehole,h.version"""
EXPORT_RECEIPTS = """SELECT DISTINCT ON (e.site_name) e.site_name,e.import_id,e.prepared_at,e.snapshot_sha256
    FROM borehole_library_export_receipts e JOIN borehole_library_imports i
      ON i.id=e.import_id AND i.workspace_id=e.workspace_id AND i.business_project_id=e.business_project_id
    WHERE e.workspace_id=%s AND (%s='' OR e.site_name=%s)
    ORDER BY e.site_name,e.prepared_at DESC,e.id DESC"""


def same_export_value(column, original, current):
    """Ignore representation-only date/numeric changes, not real cell changes."""
    left = normalise_date_fields({column: original})[column]
    right = normalise_date_fields({column: current})[column]
    if left in (None, '') and right in (None, ''):
        return True
    if isinstance(left, bool) or isinstance(right, bool):
        return type(left) is type(right) and left == right
    if column in NUMERIC or isinstance(left, (int, float, Decimal)):
        try:
            a, b = Decimal(str(left)), Decimal(str(right))
            return a.is_finite() and b.is_finite() and a == b
        except (InvalidOperation, ValueError):
            pass
    return left == right


def import_info(job):
    return dict(site=job['site_name'], import_id=str(job['id']), filename=job['filename'],
                imported_at=job.get('created_at'), updated_at=job.get('updated_at'), sha256=job.get('sha256'))


def library_export_status(job, site_count=1, receipt=None, now=None):
    """Cheap cadence state, independent of full reconciliation and row reads."""
    now = now or datetime.now(timezone.utc)
    columns = (job.get('summary') or {}).get('columns', {})
    has_columns = any(name in SHEETS and value for name, value in columns.items())
    prepared = receipt.get('prepared_at') if receipt else None
    if isinstance(prepared,str):
        prepared = datetime.fromisoformat(prepared.replace('Z','+00:00'))
    if prepared and prepared.tzinfo is None:
        prepared = prepared.replace(tzinfo=timezone.utc)
    next_due = prepared+timedelta(days=7) if prepared else None
    new_import = bool(receipt and str(receipt['import_id']) != str(job['id']))
    return dict(**import_info(job), export_url='/borehole-library/export-workbook?' + urlencode({'site':job['site_name']}),
        can_download=has_columns and site_count == 1, last_export_prepared_at=prepared,
        next_export_due_at=next_due, export_cadence_tracked=True,
        last_export_import_id=str(receipt['import_id']) if receipt else None,
        last_export_snapshot_sha256=receipt.get('snapshot_sha256') if receipt else None,
        new_import_since_export=new_import, due=not prepared or new_import or now >= next_due)


def drilling_evidence(row):
    fields = row['fields']
    if fields.get('Start date') or fields.get('Completion date'):
        return True
    if str(fields.get('Status') or '').strip().casefold() in {'started', 'drilling', 'in progress', 'completed', 'complete', 'drilled'}:
        return True
    # Planned depth is intentionally excluded. A master-register actual depth is
    # evidence even when its status column was left blank.
    try:
        return Decimal(str(fields.get('Depth (m)'))) > 0
    except (InvalidOperation, ValueError):
        return False


def reconcile(imports, changes, dispatch_rows, detail_headers, collars, latest_imports=(), site='', limit=100, export_receipts=()):
    selected = [r for r in collars if not r.get('removed') and (not site or r['fields']['Site'] == site)]
    excluded = {(r['fields']['Site'], identity(r['fields']['Borehole'])) for r in collars if r.get('removed')}
    issues = dict(changed_cells=[], collar_conflicts=[], missing_headers=[], new_samples=[])
    source_problems = []
    jobs = {str(job['id']): job for job in imports}
    site_counts = Counter(job['site_name'] for job in imports)
    appended_samples = {(str(r['import_id']),r['source_row']) for r in dispatch_rows}
    for cell in changes:
        # New rows have no imported 1Point value. Their corrected fields are
        # shown in new_samples, rather than mislabelling restoration as import.
        if cell['sheet'] == 'Sample Dispatch' and (str(cell['import_id']),cell['source_row']) in appended_samples:
            continue
        if same_export_value(cell['column_name'], cell.get('imported_value'), cell.get('current_value')):
            continue
        issues['changed_cells'].append(dict(site=cell['site_name'], import_id=str(cell['import_id']),
            source_project=cell['source_project'], borehole=cell['borehole'], version=cell['version'],
            sheet=cell['sheet'], source_row=cell['source_row'], column=cell['column_name'],
            imported_value=cell.get('imported_value'), current_value=cell.get('current_value'),
            revision=cell.get('revision'), updated_at=cell.get('updated_at')))
    for row in selected:
        fields = row['fields']
        versions = [dict(import_id=s['import_id'],source_project=s['source_project'],version=s['version'])
                    for s in row.get('sources', ()) if s.get('source') == '1Point']
        for column, values in sorted(row.get('conflicts', {}).items()):
            issues['collar_conflicts'].append(dict(site=fields['Site'], borehole=fields['Borehole'],
                column=column, values=values, versions=versions))
        if not row.get('has_header') and drilling_evidence(row):
            issues['missing_headers'].append(dict(site=fields['Site'], borehole=fields['Borehole'],
                status=fields.get('Status'), versions=versions,
                reason='Started or drilled hole has no populated imported 1Point header.'))
    for header in detail_headers:
        key = (header['site_name'], identity(header['borehole']))
        if key in excluded:
            continue
        # Keep each source project/version distinct. Replace a broad collar
        # finding with version-specific evidence when that evidence is available.
        issues['missing_headers'] = [r for r in issues['missing_headers'] if
            (r['site'],identity(r['borehole'])) != key or r.get('import_id')]
        issues['missing_headers'].append(dict(site=header['site_name'], borehole=header['borehole'],
            import_id=str(header['import_id']), source_project=header['source_project'], version=header['version'],
            status='Drilling records loaded', reason='Drilling data exists for this exact version without a populated header.'))
    by_import = defaultdict(list)
    for row in dispatch_rows:
        by_import[str(row['import_id'])].append(row)
    for iid, job in jobs.items():
        summary = job.get('summary') or {}
        additions = summary.get('gas_sample_additions', 0)
        if not additions:
            continue
        rows = by_import[iid]
        original = summary.get('original_counts', {}).get('Sample Dispatch')
        expected = summary.get('counts', {}).get('Sample Dispatch')
        # Restoration always appends after the highest source row. Row counts
        # cannot be substituted for source row numbers because blank rows exist.
        coherent = (isinstance(additions, int) and additions > 0 and isinstance(original, int)
                    and expected == original + additions and len(rows) == additions
                    and all(r.get('dispatch_count') == expected for r in rows))
        if not coherent:
            source_problems.append(dict(site=job['site_name'], code='sample_addition_evidence', count=1,
                message='Restored Sample Dispatch row counts need review before export.'))
            continue
        for row in rows:
            issues['new_samples'].append(dict(site=job['site_name'], import_id=iid,
                source_project=row['source_project'], borehole=row['borehole'], version=row['version'],
                sheet='Sample Dispatch', source_row=row['source_row'],
                fields=normalise_date_fields({**row['fields'], **row.get('patch', {})}), origin='Restored from gas test results'))
    totals = {name: len(rows) for name, rows in issues.items()}
    totals['changed_holes'] = len({(r['site'],identity(r['borehole'])) for r in issues['changed_cells']})
    def reasons(for_site=''):
        result = []
        for name, message in [('collar_conflicts','Collar fields still have conflicting source values.'),
                              ('missing_headers','Started or drilled holes need populated 1Point headers.')]:
            count = sum(not for_site or row['site'] == for_site for row in issues[name])
            if count:
                result.append(dict(code=name, count=count, message=message))
        result += [r for r in source_problems if not for_site or r['site'] == for_site]
        return result
    libraries = []
    receipts = {r['site_name']: r for r in export_receipts}
    for job in imports:
        columns = (job.get('summary') or {}).get('columns', {})
        has_columns = any(name in SHEETS and value for name, value in columns.items())
        review = reasons(job['site_name'])
        if site_counts[job['site_name']] != 1:
            review.append(dict(code='ambiguous_library', count=site_counts[job['site_name']], message='More than one active library exists for this site.'))
        if not has_columns:
            review.append(dict(code='missing_export_columns', count=1, message='Original 1Point worksheet columns are unavailable.'))
        libraries.append(dict(**library_export_status(job,site_counts[job['site_name']],receipts.get(job['site_name'])),
            export_ready=not review,review_reasons=review))
    review = reasons()
    for library in libraries:
        review += [{**r,'site':library['site']} for r in library['review_reasons'] if r['code'] in {'ambiguous_library','missing_export_columns'}]
    if not imports:
        review.append(dict(code='no_published_library', count=1, message='Upload and publish a 1Point library before exporting.'))
    latest = [dict(site=job['site_name'], import_id=str(job['id']), filename=job['filename'],
        status=job['status'], active=job['active'], imported_at=job.get('created_at')) for job in latest_imports]
    return dict(site=site, generated_at=datetime.now(timezone.utc), totals=totals,
        issues={name:rows[:limit] for name,rows in issues.items()},
        truncated={name:len(rows)>limit for name,rows in issues.items()}, libraries=libraries,
        latest_imports=latest, export_ready=bool(libraries) and not review, review_reasons=review)


def read_reconciliation(cur, request, site='', limit=100):
    workspace, _, _ = library_scope(cur, request)
    if site:
        validate_site(site)
    # The Data section is company-wide. Clear only logistical selectors; the
    # transaction's drillops_business role, workspace and read grants stay active.
    cur.execute("SELECT set_config('app.business_project_id','',true), set_config('app.campaign_id','',true)")
    cur.execute(ACTIVE_IMPORTS, (workspace,site,site)); imports = cur.fetchall()
    cur.execute(LATEST_IMPORTS, (workspace,site,site)); latest = cur.fetchall()
    cur.execute(CELL_CHANGES, (workspace,workspace,workspace,site,site)); changes = cur.fetchall()
    cur.execute(DISPATCH_ADDITIONS, (workspace,site,site,workspace,workspace)); dispatch = cur.fetchall()
    cur.execute(DETAIL_ONLY_HEADERS, (workspace,site,site)); detail = cur.fetchall()
    cur.execute(EXPORT_RECEIPTS, (workspace,site,site)); receipts = cur.fetchall()
    result = reconcile(imports,changes,dispatch,detail,read_collars(cur,workspace),latest,site,limit,receipts)
    result['workspace_id'] = str(workspace)
    return result


def create_borehole_reconciliation_router(get_conn):
    router = APIRouter(prefix='/borehole-library', tags=['Borehole spreadsheet'])

    @router.get('/export-status')
    def export_status(request: Request, response: Response, site: str = Query('',max_length=100)):
        response.headers['Cache-Control'] = 'no-store'
        with get_conn(read_only=True) as conn:
            with conn.cursor() as cur:
                workspace, _, _ = library_scope(cur,request)
                if site:
                    validate_site(site)
                cur.execute("SELECT set_config('app.business_project_id','',true), set_config('app.campaign_id','',true)")
                cur.execute(ACTIVE_IMPORTS,(workspace,site,site)); imports = cur.fetchall()
                cur.execute(EXPORT_RECEIPTS,(workspace,site,site)); receipts = {r['site_name']:r for r in cur.fetchall()}
                counts = Counter(job['site_name'] for job in imports)
                now = datetime.now(timezone.utc)
                return dict(workspace_id=str(workspace),site=site,generated_at=now,
                    libraries=[library_export_status(job,counts[job['site_name']],receipts.get(job['site_name']),now) for job in imports])

    @router.get('/reconciliation')
    def reconciliation(request: Request, response: Response, site: str = Query('',max_length=100), limit: int = Query(100,ge=1,le=500)):
        response.headers['Cache-Control'] = 'no-store'
        with get_conn(read_only=True) as conn:
            with conn.cursor() as cur:
                return read_reconciliation(cur,request,site,limit)
    return router

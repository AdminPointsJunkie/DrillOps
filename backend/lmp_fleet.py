"""Workspace fleet mappings; explicit rates, never inferred billable quantities."""
import copy
import json
import re
from fastapi import APIRouter, HTTPException, Request
from business_platform import current_business_scope
from earthworks_api import body
from security import current_auth_user
from lmp_model import validate
from lmp_rates import BY_ID


def fleet_scope(manage=False):
    scope = current_business_scope.get()
    if scope is None:
        raise HTTPException(409, 'Select a company workspace')
    if manage and not scope.admin:
        raise HTTPException(403, 'A workspace admin must configure fleet mappings')
    return scope


def call_sign(value):
    if not isinstance(value, str) or len(value) > 80:
        raise ValueError('Enter a valid equipment call sign')
    result = re.sub(r'[\s-]+', '', value).upper()
    if not re.fullmatch(r'[A-Z0-9]{2,40}', result):
        raise ValueError('Call signs must contain 2–40 letters or digits')
    return result


def mapping_values(payload):
    result = {}
    for key, limit in [('description', 240), ('equipment_rate_id', 40), ('labour_rate_id', 40), ('notes', 4000)]:
        value = payload.get(key, '')
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError(f'Invalid {key}')
        result[key] = value.strip()
    for key, labour in [('equipment_rate_id', False), ('labour_rate_id', True)]:
        rid = result[key]
        if rid and (rid not in BY_ID or (BY_ID[rid]['group'] == 'Labour') != labour):
            raise ValueError('Select a valid ' + key.replace('_id', '').replace('_', ' '))
    return result


def fleet_rows(cur, workspace_id):
    cur.execute('SELECT call_sign,description,equipment_rate_id,labour_rate_id,notes,revision FROM eos_lmp_fleet WHERE workspace_id=%s ORDER BY call_sign', (workspace_id,))
    return [{**dict(r), 'mapped': True} for r in cur.fetchall()]


def suggest_fleet(document, mappings):
    """Fill only empty fields on unreviewed rows; return a new validated document."""
    doc = copy.deepcopy(document)
    indexed = {r['call_sign']: r for r in mappings}
    changed = 0
    for row in doc['rows']:
        if row.get('reviewed') or not row.get('chargeable', True):
            continue
        try:
            mapping = indexed.get(call_sign(row.get('equipment_id', '')))
        except ValueError:
            continue
        if not mapping:
            continue
        fields = []
        for target, source in [('equipment_rate_id', 'equipment_rate_id'), ('labour_rate_id', 'labour_rate_id'), ('equipment_type', 'description')]:
            if not row.get(target) and mapping.get(source):
                row[target] = mapping[source]
                fields.append(target)
        if fields:
            note = f"Fleet mapping {mapping['call_sign']} revision {mapping['revision']} suggested {', '.join(fields)}; confirm against source."
            row['review_note'] = (row.get('review_note', '') + '\n' + note).strip()[:4000]
            changed += 1
    return validate(doc), changed


def create_fleet_router(get_conn):
    router = APIRouter(tags=['LMP fleet'])

    @router.get('/fleet')
    def listing():
        scope = fleet_scope()
        with get_conn() as conn, conn.cursor() as cur:
            mapped = fleet_rows(cur, scope.workspace_id)
            # Page RLS limits discoveries to the caller's selected, permitted scope.
            cur.execute("SELECT DISTINCT r->>'equipment_id' AS equipment_id FROM eos_lmp_pages p CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.document->'rows','[]'::jsonb)) r WHERE p.workspace_id=%s AND p.state='ready'", (scope.workspace_id,))
            found = [r['equipment_id'] for r in cur.fetchall()]
        items = {r['call_sign']: r for r in mapped}
        for original in found:
            try:
                key = call_sign(original)
            except ValueError:
                continue  # Ditto marks and unknown punctuation cannot identify fleet.
            items.setdefault(key, {'call_sign': key, 'description': '', 'equipment_rate_id': '', 'labour_rate_id': '', 'notes': '', 'revision': 0, 'mapped': False})
        return {'fleet': [items[k] for k in sorted(items)], 'can_manage': scope.admin}

    @router.get('/fleet/{equipment_id}')
    def detail(equipment_id: str):
        scope = fleet_scope()
        try:
            key = call_sign(equipment_id)
        except ValueError as e:
            raise HTTPException(400, str(e))
        with get_conn() as conn, conn.cursor() as cur:
            item = next((r for r in fleet_rows(cur, scope.workspace_id) if r['call_sign'] == key), None)
        if item is None:
            raise HTTPException(404, 'Fleet mapping not found')
        return {'item': item, 'can_manage': scope.admin}

    @router.put('/fleet/{equipment_id}')
    async def save(equipment_id: str, request: Request):
        scope = fleet_scope(True)
        payload = await body(request)
        auth = current_auth_user(request)
        try:
            key = call_sign(equipment_id)
            values = mapping_values(payload)
        except ValueError as e:
            raise HTTPException(400, str(e))
        revision = payload.get('revision')
        if type(revision) is not int or revision < 0:
            raise HTTPException(400, 'Supply the current fleet revision')
        actor = auth.canonical_id or auth.user_id
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute('SELECT * FROM eos_lmp_fleet WHERE workspace_id=%s AND call_sign=%s FOR UPDATE', (scope.workspace_id, key))
            old = cur.fetchone()
            if (old and old['revision'] != revision) or (not old and revision != 0):
                raise HTTPException(409, 'Fleet mapping changed. Reload before saving.')
            args = tuple(values[k] for k in ['description', 'equipment_rate_id', 'labour_rate_id', 'notes'])
            if old:
                history = old['history'] + [{'revision': revision, **{k: old[k] for k in values}, 'actor': str(actor)}]
                cur.execute('UPDATE eos_lmp_fleet SET description=%s,equipment_rate_id=%s,labour_rate_id=%s,notes=%s,revision=revision+1,history=%s,updated_by=%s,updated_at=now() WHERE workspace_id=%s AND call_sign=%s RETURNING call_sign,description,equipment_rate_id,labour_rate_id,notes,revision', (*args, json.dumps(history), actor, scope.workspace_id, key))
            else:
                cur.execute('INSERT INTO eos_lmp_fleet(workspace_id,call_sign,description,equipment_rate_id,labour_rate_id,notes,updated_by) VALUES(%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING call_sign,description,equipment_rate_id,labour_rate_id,notes,revision', (scope.workspace_id, key, *args, actor))
            result = cur.fetchone()
            if not result:
                raise HTTPException(409, 'Fleet mapping changed. Reload before saving.')
            conn.commit()
        return {'item': {**dict(result), 'mapped': True}}

    @router.post('/fleet/apply')
    def apply(request: Request):
        scope = fleet_scope(True)
        auth = current_auth_user(request)
        pages_updated = rows_updated = 0
        with get_conn() as conn, conn.cursor() as cur:
            mappings = fleet_rows(cur, scope.workspace_id)
            cur.execute("SELECT id,document,revision,history FROM eos_lmp_pages WHERE workspace_id=%s AND state='ready' ORDER BY id LIMIT 10001 FOR UPDATE", (scope.workspace_id,))
            pages = list(cur.fetchall())
            if len(pages) > 10000:
                raise HTTPException(413, 'Select a smaller campaign before applying fleet mappings')
            for page in pages:
                doc, count = suggest_fleet(page['document'], mappings)
                if not count:
                    continue
                history = page['history'] + [{'revision': page['revision'], 'document': page['document'], 'actor': str(auth.canonical_id or auth.user_id), 'action': 'fleet.apply'}]
                cur.execute('UPDATE eos_lmp_pages SET document=%s,revision=revision+1,history=%s,updated_at=now() WHERE id=%s', (json.dumps(doc), json.dumps(history), page['id']))
                pages_updated += 1
                rows_updated += count
            conn.commit()
        return {'pages_updated': pages_updated, 'rows_updated': rows_updated}

    return router

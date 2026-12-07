"""Atomic import checks: duplicate sources/DARs and repeated borehole intervals.

Comparison spans contractors, rigs and dates, but never company workspaces or
the caller's read grants. These checks do not rewrite historical evidence.
"""
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from hashlib import sha256
import re

from fastapi import HTTPException
from project_sites import source_site


VERSION = 'intervals-and-duplicate-dars-20261208'


def key(value):
    return re.sub(r'[^A-Z0-9]', '', str(value or '').upper())


def number(value):
    try:
        result = Decimal(str(value))
        return result if result.is_finite() else None
    except (InvalidOperation, ValueError, TypeError):
        return None


def site(row):
    for field in ('project', 'site_name', 'location'):
        text = re.sub(r'\s*[-/]?\s*Round\s+\d+\s*$', '', str(row.get(field) or ''), flags=re.I)
        found = source_site(text)
        if found:
            return found
    return ''  # Missing site cannot establish that two equal hole IDs differ.


def methods(text):
    text = re.sub(r'[_/]', ' ', str(text or '').upper())
    result = {m.replace('PDC', 'PCD') for m in re.findall(r'\b(?:PCD|PDC|BLADE|HAMMER|RC)\b', text)}
    if re.search(r'\b(?:CORING|CORE|[BNHP]Q3?)\b', text):
        result.add('CORE')
    return result


def diameter(text, bare=False):
    """Return a mm interval or a nominal core size; never use depth bands as sizes."""
    text = str(text or '').upper().replace('\\', '').replace('–', '-').replace('″', '"')
    gauges = {m.rstrip('3') for m in re.findall(r'\b[BNHP]Q3?\b', text.replace('_', ' '))}
    if len(gauges) == 1:
        return ('gauge', next(iter(gauges)))
    ranges = re.findall(r'(?<![\d.])(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*MM\b', text)
    if ranges:
        return ('mm', min(Decimal(a) for a, _ in ranges), max(Decimal(b) for _, b in ranges))
    values = [Decimal(m) for m in re.findall(r'(?<![\d.])(\d+(?:\.\d+)?)\s*MM\b', text)]
    inch = re.findall(r'(?<![\d./])(\d+\s+\d+/\d+|\d+/\d+|\d+(?:\.\d+)?)\s*(?:INCH(?:ES)?\b|IN\b|")', text)
    if bare and not inch and re.fullmatch(r'\s*\d+\s+\d+/\d+\s*', text):
        inch = [text.strip()]
    try:
        values += [sum((Decimal(Fraction(part).numerator) / Decimal(Fraction(part).denominator)
                        for part in value.split()), Decimal(0)) * Decimal('25.4') for value in inch]
    except (ValueError, ZeroDivisionError):
        return None
    if bare and not values and re.fullmatch(r'\s*\d+(?:\.\d+)?\s*', text):
        value = Decimal(text)
        if value >= 30:  # Small bare numbers are ambiguous (e.g. a 4-inch bit).
            values = [value]
    values = [v for v in values if v > 0]
    if values:
        return ('mm', min(values), max(values))
    return None


def configuration(row):
    bit, code, notes = (str(row.get(k) or '') for k in ('bit_type', 'code', 'notes'))
    method = methods(bit) or methods(code) or methods(notes)
    # CorePlan's price band may say "PCD or Blade" while the original bit is
    # retained in notes. A specific source method can narrow that broad band.
    original = methods(notes)
    if len(method) > 1 and len(original) == 1 and original <= method:
        method = original
    size = diameter(row.get('diameter'), bare=True)
    if size is None:
        # Prefer an explicitly measured source diameter to a pricing band.
        original_size = diameter(notes)
        size = original_size or diameter(bit)
    if size is None:
        # DEPCO codes encode diameter bands followed by a rate row number.
        match = re.search(r'_(?:PCD|BLADE|HAMMER)_(\d+)_(\d+)_', code.upper())
        size = ('mm', Decimal(match[1]), Decimal(match[2])) if match else diameter(code)
    return method, size


def different_configuration(a, b):
    am, az = configuration(a)
    bm, bz = configuration(b)
    if am and bm and am.isdisjoint(bm):
        return True
    if az and bz and az[0] == bz[0]:
        if az[0] == 'gauge':
            return az[1] != bz[1]
        # A rounded inch/mm conversion is not a new bit size (0.1 mm tolerance).
        return az[2] + Decimal('.1') < bz[1] or bz[2] + Decimal('.1') < az[1]
    return False


def drilling_row(row):
    if str(row.get('contractor') or '').lower() == 'weatherfords':
        return False
    code = str(row.get('code') or '').upper()
    if re.search(r'CASING|CEMENT|GROUT|STANDBY|TRIPPING|CIRCULATION|TRAVEL|LOGGING|LOGGER', code):
        return False
    total = number(row.get('total_metres'))
    text = ' '.join(str(row.get(k) or '') for k in ('code', 'bit_type', 'notes')).upper()
    text = text.replace('_', ' ')
    return bool((total is not None and total > 0) or re.search(r'\b(?:DRILL(?:ING)?|CORE|CORING|REAM(?:ING|ED)?|PCD|HAMMER|BLADE)\b', text))


def interval(row, incoming=False, index=0):
    if not drilling_row(row):
        return None
    start, end = number(row.get('metres_from')), number(row.get('metres_to'))
    total = number(row.get('total_metres'))
    if start is None or end is None or end <= start:
        if incoming and total is not None and total > 0:
            raise HTTPException(409, f'Import blocked: activity {index} has drilled metres without a valid start/end depth. Correct its interval before importing.')
        return None  # Hourly work without a depth interval is not new drilling.
    hole = str(row.get('hole_num') or '').strip()
    if incoming and (start < 0 or key(hole) in ('', 'NA', 'NONE', 'UNKNOWN') or re.search(r'[,;/&]|\s+(?:and|to)\s+', hole, re.I)):
        raise HTTPException(409, f'Import blocked: activity {index} needs one borehole and non-negative drilling depths.')
    if not key(hole) or start < 0:
        return None
    return start, end


def interval_conflicts(incoming, existing):
    history = {}
    for row in existing:
        bounds = interval(row)
        if bounds:
            history.setdefault(key(row.get('hole_num')), []).append((row, bounds, None))
    conflicts = []
    for index, row in enumerate(incoming, 1):
        bounds = interval(row, incoming=True, index=index)
        if not bounds:
            continue
        hole = key(row.get('hole_num'))
        for other, other_bounds, other_index in history.get(hole, []):
            if row.get('workspace_id') and other.get('workspace_id') and str(row['workspace_id']) != str(other['workspace_id']):
                continue
            if site(row) and site(other) and site(row) != site(other):
                continue
            overlap = min(bounds[1], other_bounds[1]) - max(bounds[0], other_bounds[0])
            if overlap <= Decimal('.000001') or different_configuration(row, other):
                continue
            conflicts.append({'row': index, 'incoming': row, 'existing': other,
                              'incoming_interval': bounds, 'existing_interval': other_bounds,
                              'existing_row': other_index, 'overlap': overlap})
        history.setdefault(hole, []).append((row, bounds, index))
    return conflicts


def conflict_message(conflicts):
    lines = ['Import blocked: overlapping drilling intervals on the same borehole.']
    for conflict in conflicts[:8]:
        row, other = conflict['incoming'], conflict['existing']
        bounds, old = conflict['incoming_interval'], conflict['existing_interval']
        reference = (f"this upload row {conflict['existing_row']}" if conflict['existing_row']
                     else f"{other.get('source_file') or 'saved report'} (activity {other.get('id', '?')})")
        lines.append(f"Row {conflict['row']}, {row.get('hole_num')}, {row.get('date') or 'date missing'}: "
                     f"{bounds[0]:g}-{bounds[1]:g} m overlaps {old[0]:g}-{old[1]:g} m "
                     f"on {other.get('date') or 'date missing'} in {reference} by {conflict['overlap']:g} m.")
    if len(conflicts) > 8:
        lines.append(f'{len(conflicts) - 8} more interval conflicts.')
    lines.append('Correct the depths or record the actual changed bit size/drilling method. Reaming is allowed with a documented different configuration; missing bit details do not establish a change. Nothing was imported.')
    return ' '.join(lines)


def rig_key(value):
    text = key(value)
    match = re.fullmatch(r'(?:RIG(?:NO)?|DR)?0*(\d+)([A-Z]?)', text)
    return str(int(match[1])) + match[2] if match else text


def report_identity(header=None, rows=()):
    """Printed DAR numbers, including continuation sheets; dates are not identity."""
    header = header or {}
    identities = set()
    rigs = {rig_key(r.get('drill_rig')) for r in rows} - {''}
    default_rig = header.get('rig_no') or header.get('drill_rig') or (next(iter(rigs)) if len(rigs) == 1 else '')
    def add(rig, report):
        rig, report = rig_key(rig), key(report)
        if report.isdigit():
            report = str(int(report))
        if rig and report and any(c.isdigit() for c in report) and report != '0':
            identities.add((rig, report))
    add(default_rig, header.get('log_number') or header.get('dar_number') or header.get('plod'))
    for page in header.get('source_pages') or []:
        add(default_rig or page.get('rig_no'), page.get('log_number'))
    for row in rows:
        for report in re.findall(r'\bDAR\s*(?:NUMBER|NO\.?)?\s*[#:]?\s*([A-Z0-9-]+)', str(row.get('notes') or ''), re.I):
            add(row.get('drill_rig') or default_rig, report)
    return [{'rig': rig, 'dar': report} for rig, report in sorted(identities)]


@contextmanager
def history_scope(cur):
    """Remove UI selection filters only; RLS and the actual sharing grants remain."""
    cur.execute("SELECT current_setting('app.workspace_id', true) AS workspace, "
                "current_setting('app.business_project_id', true) AS project, "
                "current_setting('app.campaign_id', true) AS campaign")
    scope = cur.fetchone()
    if not scope or not scope['workspace']:
        raise HTTPException(409, 'Select a company workspace before importing drilling reports.')
    cur.execute("SELECT set_config('app.business_project_id','',true), set_config('app.campaign_id','',true)")
    try:
        yield scope['workspace']
    finally:
        cur.execute("SELECT set_config('app.business_project_id',%s,true), set_config('app.campaign_id',%s,true)",
                    (scope['project'] or '', scope['campaign'] or ''))


def guard_import(cur, rows, filename, content=None, contractor='', header=None, preview=False, exclude_dar_id=None):
    """Run in the same transaction as inserts. Return metadata for the import audit."""
    identities = report_identity(header, rows)
    candidates = [row for index, row in enumerate(rows, 1) if interval(row, incoming=True, index=index)]
    with history_scope(cur) as workspace:
        if not preview:
            # One workspace lock covers renamed files, different rigs/drillers and
            # overlapping intervals imported concurrently. Released only at commit.
            cur.execute("SELECT pg_advisory_xact_lock(hashtext('drilling-import-checks'), hashtext(%s))", (workspace,))
        if content:
            cur.execute("""SELECT s.filename,s.contractor,
                    (SELECT min(a.date) FROM activities a WHERE a.workspace_id=s.workspace_id
                     AND a.source_file=s.filename AND a.contractor=s.contractor) AS date
                FROM source_files s WHERE s.workspace_id=%s AND octet_length(s.pdf_data)=%s
                  AND encode(sha256(s.pdf_data),'hex')=%s
                  AND EXISTS(SELECT 1 FROM activities a WHERE a.workspace_id=s.workspace_id
                             AND a.source_file=s.filename AND a.contractor=s.contractor
                             UNION ALL SELECT 1 FROM consumables c WHERE c.workspace_id=s.workspace_id
                             AND c.source_file=s.filename AND c.contractor=s.contractor)
                ORDER BY s.id LIMIT 1""", (workspace, len(content), sha256(content).hexdigest()))
            duplicate = cur.fetchone()
            if duplicate:
                raise HTTPException(409, f"Duplicate DAR blocked: the same file contents are already saved as {duplicate['filename']} "
                                    f"({duplicate['contractor']}, {duplicate['date'] or 'date unknown'}). "
                                    'A different filename or entered date does not make it a new report. Nothing was imported.')
        if identities:
            cur.execute("""SELECT b.filename,b.details FROM import_batches b
                WHERE b.workspace_id=%s AND b.contractor=%s
                  AND (b.details ? 'dar_identity' OR b.details ? 'source_pages')
                  AND EXISTS(SELECT 1 FROM activities a WHERE a.workspace_id=b.workspace_id
                             AND a.source_file=b.filename AND a.contractor=b.contractor
                             UNION ALL SELECT 1 FROM consumables c WHERE c.workspace_id=b.workspace_id
                             AND c.source_file=b.filename AND c.contractor=b.contractor)""", (workspace, contractor))
            requested = {(x['rig'], x['dar']) for x in identities}
            for previous in cur.fetchall():
                details = previous.get('details') or {}
                saved = details.get('dar_identity') or report_identity(details)
                repeated = requested & {(x['rig'], x['dar']) for x in saved}
                if repeated:
                    rig, dar = sorted(repeated)[0]
                    raise HTTPException(409, f"Duplicate DAR blocked: DAR {dar} for rig {rig} is already saved in {previous['filename']}. "
                                        'Review the existing report and the printed DAR number. Nothing was imported.')
            # Older claim imports retained their printed DAR number in notes,
            # before structured audit identities were recorded.
            cur.execute(r"""SELECT DISTINCT source_file,drill_rig,notes FROM activities
                WHERE workspace_id=%s AND contractor=%s AND notes ~* '\\mDAR[ #:]'
                """, (workspace, contractor))
            for previous in cur.fetchall():
                repeated = requested & {(x['rig'], x['dar']) for x in report_identity(rows=[previous])}
                if repeated:
                    rig, dar = sorted(repeated)[0]
                    raise HTTPException(409, f"Duplicate DAR blocked: DAR {dar} for rig {rig} is already saved in {previous['source_file']}. "
                                        'Review the existing report and the printed DAR number. Nothing was imported.')
        existing = []
        if candidates:
            cur.execute("""SELECT id,workspace_id,date,hole_num,project,site_name,location,contractor,drill_rig,
                     bit_type,diameter,metres_from,metres_to,total_metres,code,notes,source_file
                FROM activities WHERE workspace_id=%s
                  AND regexp_replace(upper(coalesce(hole_num,'')), '[^A-Z0-9]', '', 'g')=ANY(%s)
                  AND metres_to>metres_from
                  AND (%s::uuid IS NULL OR dar_id IS DISTINCT FROM %s::uuid)
                ORDER BY id""", (workspace, sorted({key(r.get('hole_num')) for r in candidates}), exclude_dar_id, exclude_dar_id))
            existing = [dict(row) for row in cur.fetchall()]
        conflicts = interval_conflicts(rows, existing)
        if conflicts:
            raise HTTPException(409, conflict_message(conflicts))
    return {'drilling_import_checks': VERSION, 'dar_identity': identities}

"""People and material evidence from DEPCO sheets, without inferred charges."""
from copy import deepcopy
from fractions import Fraction
import math
import re

from report_holes import single_hole


def text(value):
    return '' if value is None else str(value).strip()


def clock(value):
    value = re.sub(r'\s+', '', text(value).lower()).replace('.', ':')
    match = re.fullmatch(r'(\d{1,2}):?([0-5]\d)(am|pm)?', value)
    if not match:
        return None
    hour, minute = int(match[1]), int(match[2])
    if match[3]:
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if match[3] == 'pm' else 0)
    return hour * 60 + minute if hour < 24 else None


def number(value, label, hours=False):
    if value in (None, ''):
        return ''
    try:
        if isinstance(value, bool):
            raise ValueError()
        raw = text(value)
        if hours and re.fullmatch(r'\d+:[0-5]\d', raw):
            h, m = raw.split(':')
            parsed = int(h) + int(m) / 60
        else:
            parsed = float(Fraction(raw))
        if not math.isfinite(parsed) or parsed < 0 or (hours and parsed > 24):
            raise ValueError()
        return f'{parsed:g}'
    except (ValueError, TypeError, ZeroDivisionError, OverflowError):
        raise ValueError(f'{label}: enter a valid non-negative {"number of hours (up to 24)" if hours else "quantity"}, or leave it blank.') from None


def resource_list(data, key):
    rows = data.get(key, [])
    if not isinstance(rows, list) or len(rows) > 500 or any(not isinstance(row, dict) for row in rows):
        raise ValueError(f'{key}: provide up to 500 rows, each as an object.')
    return rows


def prepare_page_resources(page):
    """Only extraction fills header hours. Reviewed blank hours stay blank."""
    page = deepcopy(page)
    if 'crew' not in page:
        page['crew'] = [{'name': page[field], 'role': role, 'hours': None}
                        for field, role in (('driller', 'Driller'), ('offsider1', 'Offsider'),
                                            ('offsider2', 'Offsider'), ('offsider3', 'Offsider'),
                                            ('cementer', 'Cementer'), ('geo', 'Geo'), ('supervisor', 'Supervisor'))
                        if text(page.get(field))]
    start, end = clock(page.get('start_time')), clock(page.get('finish_time'))
    duration = (end - start) % 1440 if start is not None and end is not None else 0
    for row in resource_list(page, 'crew'):
        if row.get('hours') in (None, '') and duration:
            row['hours'] = f'{duration / 60:g}'
            row['hours_basis'] = 'Shift start/finish; travel is not added again'
        elif row.get('hours') not in (None, ''):
            row['hours_basis'] = 'Written person hours'
    page.setdefault('consumables', [])
    resource_list(page, 'consumables')
    return page


def merge_resources(pages):
    crew, consumables, warnings = [], [], []
    people = {}
    material_pages = {}
    for page_number, page in enumerate(pages, 1):
        for item in resource_list(page, 'crew'):
            row = deepcopy(item)
            row.update(source_page=page_number, source_log_number=page.get('log_number'))
            key = (text(row.get('name')).casefold(), text(row.get('role')).casefold())
            if not key[0]:
                continue
            if key in people:
                existing = people[key]
                existing['source_pages'].append(page_number)
                if text(existing.get('hours')) != text(row.get('hours')):
                    existing['hours'] = None
                    existing['hours_basis'] = 'Conflicting sheet hours; confirm before import'
                    warnings.append({'section': 'crew', 'issue': f'{row["name"]}: hours differ between source sheets. Confirm hours once for the combined shift.'})
            else:
                row['source_pages'] = [page_number]
                people[key] = row
                crew.append(row)
        for item in resource_list(page, 'consumables'):
            row = deepcopy(item)
            # Only inherit an unambiguous hole from this material's own sheet.
            if 'hole_num' not in row:
                row['hole_num'] = single_hole(page.get('hole_num')) or None
            row.update(source_page=page_number, source_log_number=page.get('log_number'))
            key = tuple(text(row.get(k)).casefold() for k in ('consumable', 'quantity', 'unit', 'hole_num', 'notes'))
            if key in material_pages and material_pages[key] != page_number:
                warnings.append({'section': 'consumables', 'source_page': page_number,
                                 'issue': f'Page {page_number}: a consumable repeats values from another sheet. Both entries are retained; remove any repeated evidence before importing.'})
            material_pages[key] = page_number
            consumables.append(row)
        if text(page.get('consumables_notes')) and not page.get('consumables'):
            warnings.append({'section': 'consumables', 'source_page': page_number,
                             'issue': f'Page {page_number}: consumables handwriting is present but no material rows were extracted. Add the listed materials before importing.'})
    return crew, consumables, warnings


def ocr_resource_rows(data, filename, contractor, site_name):
    """Validate all reviewed resources before opening the write transaction."""
    if 'crew' not in data:
        data = prepare_page_resources(data)  # Older, single-sheet reviewed payloads.
    common = dict(source_file=filename, contractor=contractor, date=data['date'], site_name=site_name)
    crew, consumables = [], []
    for index, row in enumerate(resource_list(data, 'crew'), 1):
        name = text(row.get('name'))
        if not name:
            raise ValueError(f'Person {index}: enter the source name or remove the empty row.')
        crew.append({**common, 'hole_num': single_hole(row.get('hole_num') or data.get('hole_num')) or '',
                     'role': text(row.get('role')), 'name': name,
                     'hours': number(row.get('hours'), f'Person {index}', hours=True)})
    for index, row in enumerate(resource_list(data, 'consumables'), 1):
        name = text(row.get('consumable'))
        if not name:
            raise ValueError(f'Consumable {index}: enter the material or remove the empty row.')
        hole = single_hole(row.get('hole_num')) or ''
        reference = f'PDF page {row["source_page"]}' if row.get('source_page') else ''
        if row.get('source_log_number'):
            reference += f', log {row["source_log_number"]}'
        notes = ' | '.join(filter(None, (text(row.get('notes')), reference)))
        consumables.append({**common, 'hole_num': hole, 'consumable': name, 'type': notes,
                            'quantity': number(row.get('quantity'), f'Consumable {index}'),
                            'unit': text(row.get('unit')), 'unit_price': None, 'line_cost': None})
    return crew, consumables

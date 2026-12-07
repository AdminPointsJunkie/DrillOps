"""Combine reviewed evidence from continuation sheets without guessing identity.

Page numbers always refer to the original PDF order, even when the activity
timeline starts on a later PDF page. Header totals are never added to rows.
"""
from copy import deepcopy
from datetime import datetime
from fractions import Fraction
import json
from io import BytesIO
import math
import re

from report_holes import single_hole
from depco_ocr_resources import prepare_page_resources, merge_resources


def validate_reviewed_pdf_pages(pdf_bytes, data):
    """Reject stale first-page-only previews of a real multi-sheet PDF.

Legacy endpoint unit fixtures use non-PDF bytes. They do not exercise this
file validation; real PDF uploads must be readable and cover every sheet.
Manual activity rows may omit provenance, and reviewed source rows may be
removed without making a page appear unreviewed.
"""
    if not pdf_bytes.lstrip().startswith(b'%PDF'):
        return
    from pypdf import PdfReader
    try:
        count = len(PdfReader(BytesIO(pdf_bytes)).pages)
        if not count:
            raise ValueError('The PDF contains no pages.')
    except Exception as exc:
        raise ValueError('The PDF could not be read. Upload a readable PDF and preview every sheet again before importing.') from exc
    if count > 1:
        pages = data.get('source_pages')
        numbers = [page.get('page') if isinstance(page, dict) else None for page in pages] if isinstance(pages, list) else []
        if (any(type(number) is not int for number in numbers)
                or sorted(numbers) != list(range(1, count + 1))):
            raise ValueError(f'This PDF has {count} sheets. Read and preview every sheet again before importing.')
    for section in ('activities', 'crew', 'consumables'):
        items = data.get(section, [])
        if not isinstance(items, list) or any(not isinstance(item, dict) for item in items):
            raise ValueError(f'{section}: expected a list of rows.')
        for index, item in enumerate(items, 1):
            if 'source_page' in item:
                number = item['source_page']
                if type(number) is not int or not 1 <= number <= count:
                    raise ValueError(f'{section.capitalize()} {index}: source page must be between 1 and {count}. Read and preview every sheet again before importing.')
    if count > 1:
        final_identity = _identity(data)
        if any(value is None for value in final_identity):
            raise ValueError('Confirm a valid report date, rig number and day/night shift before importing these sheets.')
        # OCR page values stay unchanged for audit. A human correction is a
        # separate identity and must be explicitly confirmed on every sheet.
        if not all(_identity(page) == final_identity for page in pages):
            for page in pages:
                if page.get('identity_confirmed') is not True:
                    raise ValueError(f'Page {page["page"]}: confirm the reviewed date, rig and shift for every source sheet before importing.')
                reviewed = page.get('reviewed_identity')
                if not isinstance(reviewed, dict) or _identity(reviewed) != final_identity:
                    raise ValueError(f'Page {page["page"]}: reviewed date, rig and shift must match the report. Different daily reports cannot be combined.')


def _text(value):
    return '' if value is None else str(value).strip()


def _date(value):
    # Python's documented %y pivot is explicit here: 00–68 means 2000–2068,
    # and 69–99 means 1969–1999. Never infer a year from the source filename.
    for fmt in ('%d/%m/%Y', '%Y-%m-%d', '%d/%m/%y'):
        try:
            return datetime.strptime(_text(value), fmt).strftime('%d/%m/%Y')
        except ValueError:
            pass
    return None


def _rig(value):
    # Compare source identities before the program-specific DEPCO rig mapping.
    compact = re.sub(r'[\s._-]+', '', _text(value).upper())
    match = re.fullmatch(r'(?:DR|RIG(?:NO)?)?0*(\d+)([A-Z]?)', compact)
    return str(int(match[1])) + match[2] if match else None


def _shift(value):
    return {'d': 'Day', 'day': 'Day', 'day shift': 'Day',
            'n': 'Night', 'night': 'Night', 'night shift': 'Night'}.get(
                ' '.join(_text(value).lower().split()))


def _identity(page):
    return (_date(page.get('date')), _rig(page.get('rig_no')), _shift(page.get('shift')))


def _clock(value):
    text = _text(value)
    match = re.fullmatch(r'(\d{1,2}):([0-5]\d)(?::00)?', text)
    if not match:
        match = re.fullmatch(r'(\d{1,2})([0-5]\d)', text)
    if not match:
        return None
    hour, minute = int(match[1]), int(match[2])
    if hour == 24 and minute == 0:
        return 1440
    return hour * 60 + minute if hour < 24 else None


def _duration(value):
    if value is None or isinstance(value, bool) or _text(value) == '':
        return None
    text = str(value).strip()
    clock = re.fullmatch(r'(\d+):([0-5]\d)', text)
    if clock:
        return int(clock[1]) * 60 + int(clock[2])
    try:
        if re.fullmatch(r'\d+\s+\d+/\d+', text):
            whole, fraction = text.split()
            hours = float(int(whole) + Fraction(fraction))
        else:
            hours = float(Fraction(text))
        return hours * 60 if math.isfinite(hours) and hours >= 0 else None
    except (ValueError, ZeroDivisionError, OverflowError):
        return None


def merge_ocr_pages(pages, allow_identity_review=False):
    """Return one same-shift OCR document with source pages and review warnings.

The one-page path remains editable even with unreadable header identity. For
multiple sheets, every date, raw rig and shift must be explicit and agree.
Preview callers may retain unresolved sheets for explicit identity review;
ambiguous report fields remain blank and saving requires separate validation.
All activity values are preserved; warnings never rewrite or remove evidence.
"""
    if not isinstance(pages, list) or not pages:
        raise ValueError('The PDF contains no readable report pages.')
    for number, page in enumerate(pages, 1):
        if (not isinstance(page, dict) or not isinstance(page.get('activities'), list)
                or any(not isinstance(row, dict) for row in page['activities'])):
            raise ValueError(f'Page {number}: the activity data could not be read. Read the complete PDF again before importing.')

    pages = [prepare_page_resources(page) for page in pages]
    identities = []
    identity_issues = []
    identity_fields = ('date', 'rig_no', 'shift')
    identity_labels = ('date', 'rig number', 'day/night shift')
    if len(pages) > 1:
        for number, page in enumerate(pages, 1):
            identity = _identity(page)
            for field, label, value in zip(identity_fields, identity_labels, identity):
                if value is None:
                    issue = f'Page {number}: the {label} is missing or unreadable. Confirm every sheet belongs to the same date, rig and shift before combining.'
                    if not allow_identity_review:
                        raise ValueError(issue)
                    identity_issues.append({'source_page': number, 'field': field, 'value': deepcopy(page.get(field)), 'issue': issue})
            if identities:
                for field, label, expected, actual in zip(identity_fields, identity_labels, identities[0], identity):
                    if expected != actual and actual is not None:
                        issue = f'Page {number}: {label} differs from page 1. These sheets cannot be combined into one daily report; review the source PDF.'
                        if not allow_identity_review:
                            raise ValueError(issue)
                        identity_issues.append({'source_page': number, 'field': field, 'value': deepcopy(page.get(field)),
                                                'page_1_value': deepcopy(pages[0].get(field)), 'issue': issue})
            identities.append(identity)

    metadata = []
    rows = []
    warnings = []
    def warn(issue, recommendation='Compare the written values with the source sheet before importing.', **context):
        warnings.append({'issue': issue, 'recommendation': recommendation, **context})

    for issue in identity_issues:
        warn(issue['issue'], 'Check and confirm the date, rig and shift on every sheet before importing.',
             source_page=issue['source_page'], field=issue['field'], identity_review=True)

    for number, page in enumerate(pages, 1):
        metadata.append({
            'page': number,
            **{field: deepcopy(page.get(field)) for field in (
                'log_number', 'date', 'rig_no', 'shift', 'start_time', 'finish_time',
                'hole_num', 'report_comments', 'consumables_notes', 'crew', 'consumables')},
            'activity_count': len(page['activities']),
        })
        for field in ('identity_original', 'identity_reread', 'identity_reread_error'):
            if field in page:
                metadata[-1][field] = deepcopy(page[field])
        original_identity = page.get('identity_original')
        reread_identity = page.get('identity_reread')
        if isinstance(original_identity, dict) and isinstance(reread_identity, dict):
            old_values, new_values = _identity(original_identity), _identity(reread_identity)
            for field, label, old, new in zip(identity_fields, identity_labels, old_values, new_values):
                if old != new:
                    old_text = _text(original_identity.get(field)) or 'unreadable'
                    new_text = _text(reread_identity.get(field)) or 'unreadable'
                    warn(f'Page {number}: the header reread changed the {label} from {old_text} to {new_text}. Both readings are retained.',
                         'Check the reread value against the original source sheet before importing.',
                         source_page=number, field=field, identity_reread=True)
        if page.get('identity_reread_error'):
            warn(f'Page {number}: the header could not be reread. The original reading and all activities are retained.',
                 'Check and confirm the date, rig and shift on the original source sheet before importing.',
                 source_page=number, identity_reread=True)
        if not page['activities']:
            warn(f'Page {number} contains no extracted activities.', source_page=number)
        for activity in page['activities']:
            row = deepcopy(activity)
            # An explicitly empty row hole remains unknown. Missing row fields
            # can inherit only their own page's unambiguous header hole.
            if 'hole_num' not in row:
                row['hole_num'] = single_hole(page.get('hole_num')) or None
            row['source_page'] = number
            row['source_log_number'] = deepcopy(page.get('log_number'))
            rows.append(row)

    anchor = None
    if len(pages) > 1 and rows and not identity_issues:
        starts = [_clock(page.get('start_time')) for page in pages]
        row_starts = [_clock(row.get('time_from')) for row in rows]
        if all(start is not None for start in starts) and len(set(starts)) == 1:
            anchor = starts[0] % 1440
        elif identities[0][2] == 'Day' and all(
                _clock(row.get('time_to')) is None or start is None
                or _clock(row.get('time_to')) >= start
                for row, start in zip(rows, row_starts)):
            anchor = 0
        if anchor is not None and all(start is not None for start in row_starts):
            rows.sort(key=lambda row: (_clock(row.get('time_from')) - anchor) % 1440)
        else:
            anchor = None
            warn('The complete activity order could not be confirmed from the times; source page order is retained.',
                 'Check missing times and the shift start before interpreting the combined timeline.')

    previous = None
    seen = {}
    fingerprint_fields = ('comments', 'hole_num', 'completion_note', 'time_from', 'time_to',
                          'total_time', 'metres_from', 'metres_to', 'total_metres', 'bit_type', 'diameter')
    for index, row in enumerate(rows, 1):
        page_number = row['source_page']
        context = {'source_page': page_number, 'row': index}
        start, end, duration = _clock(row.get('time_from')), _clock(row.get('time_to')), _duration(row.get('total_time'))
        if start is not None and end is not None:
            elapsed = end - start
            if elapsed < 0:
                elapsed += 1440
            if duration is not None and abs(elapsed - duration) > 0.01:
                warn(f'Page {page_number}, activity {index}: written duration {row.get("total_time")} differs from {row.get("time_from")}–{row.get("time_to")}. Both source values are retained.', **context)
            if anchor is not None:
                position = (start - anchor) % 1440
                if previous is not None and position < previous:
                    warn(f'Page {page_number}, activity {index}: its time interval overlaps an earlier activity. All rows are retained.', **context)
                previous = max(previous or 0, position + elapsed)
        fingerprint = json.dumps([row.get(field) for field in fingerprint_fields], sort_keys=True, default=str)
        if any(row.get(field) not in (None, '') for field in fingerprint_fields):
            if fingerprint in seen and seen[fingerprint] != page_number:
                warn(f'Page {page_number}, activity {index}: the same activity values appear on page {seen[fingerprint]}. Both rows are retained for review.',
                     'Check whether this is repeated source evidence or separate work before importing.', **context)
            else:
                seen[fingerprint] = page_number

    first_page = rows[0]['source_page'] - 1 if rows and anchor is not None else 0
    merged = deepcopy(pages[first_page])
    if identities:
        merged['date'], _, merged['shift'] = identities[0]
        for index, field in enumerate(identity_fields):
            values = [identity[index] for identity in identities]
            if any(value is None for value in values) or len(set(values)) != 1:
                merged[field] = None
    elif _date(merged.get('date')) is not None:
        merged['date'] = _date(merged['date'])
    holes = list(dict.fromkeys(_text(page.get('hole_num')) for page in pages if _text(page.get('hole_num'))))
    merged['hole_num'] = ', '.join(holes) or merged.get('hole_num')
    for field in ('report_comments', 'consumables_notes'):
        notes = list(dict.fromkeys(_text(page.get(field)) for page in pages if _text(page.get(field))))
        merged[field] = '\n\n'.join(notes) or None
    crew, consumables, resource_warnings = merge_resources(pages)
    merged.update(activities=rows, crew=crew, consumables=consumables,
                  source_pages=metadata, page_warnings=warnings + resource_warnings,
                  identity_review_required=bool(identity_issues), identity_issues=identity_issues)
    return merged

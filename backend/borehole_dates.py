"""Calendar dates in the borehole library always use day/month/four-digit-year."""
import re
from datetime import date, datetime


def normalise_date(value):
    if value is None or value == '':
        return value
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        return f'{value.day:02d}/{value.month:02d}/{value.year:04d}'
    raw = str(value).strip()
    if re.fullmatch(r'\d{1,2}/\d{1,2}/\d{4}', raw):
        day, month, year = map(int, raw.split('/'))
        parsed = date(year, month, day)
    elif re.match(r'^\d{4}-\d{2}-\d{2}(?:$|T| )', raw):
        parsed = datetime.fromisoformat(raw.replace('Z', '+00:00')).date()
    else:
        raise ValueError('Enter a valid date as dd/mm/yyyy (for example 02/12/2026).')
    return normalise_date(parsed)


def normalise_date_fields(fields):
    result = dict(fields)
    for column, value in fields.items():
        if 'date' in column.lower():
            try:
                result[column] = normalise_date(value)
            except (ValueError, TypeError):
                # Preserve malformed imported evidence so QA/QC can flag it.
                pass
    return result

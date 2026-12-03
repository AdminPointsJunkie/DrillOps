"""Stream drillhole export workbooks. Cell contents are data, never instructions."""
from datetime import date, datetime
from math import isfinite
from pathlib import Path
from zipfile import ZipFile
import csv
import io
import re
from types import SimpleNamespace
import openpyxl
from borehole_dates import normalise_date, normalise_date_fields

SHEETS = ('Borehole Header', 'Casing', 'Cementing', 'Drilling', 'Geologists',
          'Lithology', 'Point Loads', 'Sample Dispatch', 'RMU & Defects', 'Water Observation')
MAX_BYTES = 60 * 1024 * 1024
MAX_ROWS = 500000


class CsvWorkbook:
    """Read a bounded ZIP of 1Point CSVs without extracting files or coercing text."""
    def __init__(self, path):
        self.archive = ZipFile(path)
        self.entries = {}
        try:
            for entry in self.archive.infolist():
                if entry.is_dir():
                    continue
                name = Path(entry.filename).name
                matches = [s for s in SHEETS if name == s + '.csv' or
                           re.fullmatch(r'.+_' + re.escape(s) + r'_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.csv', name)]
                if len(matches) != 1:
                    raise ValueError('Unsupported CSV file: ' + name)
                sheet = matches[0]
                if sheet in self.entries:
                    raise ValueError('Duplicate CSV category: ' + sheet)
                self.entries[sheet] = entry
            self.sheetnames = list(self.entries)
        except Exception:
            self.close()
            raise

    def __getitem__(self, name):
        def rows():
            with self.archive.open(self.entries[name]) as raw:
                with io.TextIOWrapper(raw, encoding='utf-8-sig', newline='') as stream:
                    for row in csv.reader(stream, strict=True):
                        # CSV cells are literal data, including formula-looking text.
                        yield [SimpleNamespace(value=v, data_type='s') for v in row]
        return SimpleNamespace(iter_rows=rows)

    def close(self):
        self.archive.close()


def scalar(value):
    if isinstance(value, (date, datetime)):
        return normalise_date(value)
    if isinstance(value, float) and not isfinite(value):
        raise ValueError('Non-finite numeric cell.')
    return value


def identity(fields):
    key = tuple(str(fields.get(k, '')).strip() for k in ('Project', 'Borehole', 'Borehole Version'))
    if not all(key):
        raise ValueError('Project, Borehole and Borehole Version are required on every populated row.')
    return key


def numeric(value):
    if value in (None, ''):
        return None
    try:
        n = float(value)
    except (ValueError, TypeError):
        return None
    return n if isfinite(n) else None


def read_workbook(path, emit, progress=lambda *args: None):
    """Emit bounded batches; keep only header identities in memory."""
    if Path(path).stat().st_size > MAX_BYTES:
        raise ValueError('Workbook must be smaller than 60 MB.')
    with ZipFile(path) as archive:
        if sum(i.file_size for i in archive.infolist()) > 600 * 1024 * 1024:
            raise ValueError('Expanded workbook exceeds 600 MB.')
    wb = (CsvWorkbook(path) if Path(path).suffix.lower() == '.zip' else
          openpyxl.load_workbook(path, read_only=True, data_only=False, keep_links=False))
    counts, columns, keys, sources, warnings = {}, {}, set(), set(), []
    total = 0
    missing = set()
    header_count = 0
    try:
        if 'Borehole Header' not in wb.sheetnames:
            raise ValueError('A Borehole Header worksheet is required.')
        unknown = set(wb.sheetnames) - set(SHEETS)
        if unknown:
            raise ValueError('Unsupported worksheets: ' + ', '.join(sorted(unknown)) + '. Nothing will be published.')
        for name in SHEETS:
            if name not in wb.sheetnames:
                continue
            sheet = wb[name]
            rows = sheet.iter_rows()
            first = next(rows, ())
            labels = [str(c.value or '').strip() for c in first]
            while labels and not labels[-1]:
                labels.pop()
            if not labels or len(labels) > 200 or not all(labels) or len(set(labels)) != len(labels):
                raise ValueError(name + ': headers must be nonempty and unique.')
            if not {'Project', 'Borehole', 'Borehole Version'}.issubset(labels):
                raise ValueError(name + ': missing borehole identity columns.')
            columns[name] = labels
            counts[name] = 0
            batch = []
            for row_number, cells in enumerate(rows, 2):
                if not any(c.value not in (None, '') for c in cells):
                    continue
                if any(c.data_type in ('f', 'e') for c in cells):
                    raise ValueError(f'{name} row {row_number}: formulas or Excel errors must be replaced with values.')
                if any(c.value not in (None, '') for c in cells[len(labels):]):
                    raise ValueError(f'{name} row {row_number}: data has no column heading.')
                fields = normalise_date_fields({label: scalar(c.value) for label, c in zip(labels, cells) if c.value not in (None, '')})
                key = identity(fields)
                sources.add(key[0])
                if name == 'Borehole Header':
                    if key in keys:
                        raise ValueError(f'Duplicate borehole header: {key}.')
                    keys.add(key)
                    header_count += 1
                elif key not in keys:
                    # A detail-only identity remains searchable without inventing a collar.
                    missing.add(key)
                    keys.add(key)
                    emit('_missing_headers', [(key, 0, {}, None, None)])
                start = numeric(fields.get('FromDepth', fields.get('SampFromDepth')))
                end = numeric(fields.get('ToDepth', fields.get('SampToDepth')))
                if start is not None and end is not None and end < start and len(warnings) < 100:
                    warnings.append(f'{name} row {row_number}: depth interval is reversed; source retained.')
                batch.append((key, row_number, fields, start, end))
                counts[name] += 1
                total += 1
                if total > MAX_ROWS:
                    raise ValueError('Workbook exceeds 500,000 records.')
                if len(batch) == 1000:
                    emit(name, batch)
                    batch = []
                    progress(name, total)
            if batch:
                emit(name, batch)
            progress(name, total)
        if not keys:
            raise ValueError('No borehole headers found.')
        if missing:
            warnings.insert(0, f'{len(missing)} borehole versions have detail rows but no source header. They are retained and labelled Missing header.')
        return dict(counts=counts, columns=columns, sheet_order=wb.sheetnames, boreholes=len(keys), source_headers=header_count,
                    missing_headers=len(missing), records=total,
                    source_projects=sorted(sources), warnings=warnings)
    finally:
        wb.close()

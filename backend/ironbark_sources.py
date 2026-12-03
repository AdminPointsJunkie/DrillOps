"""The six user-selected source files. Paths are relative to 7. Tech Services."""
SOURCES = [
    ('samples', '12. Exploration/IB Geotech-FI-Spon Com-Quality Samples Tracking.xlsx'),
    ('boreholes', '12. Exploration/IB Master Borehole Spreadsheet.xlsx'),
    ('gas', '12. Exploration/Ironbark Gas Compliance Register.xlsx'),
    ('inventory', '12. Exploration/IB Exploration Consumable Inventory.xlsx'),
    ('survey', '12. Exploration/2. Survey Request/IB- Survey Requests.xlsx'),
    ('gas_results', '1. Gas Drainage/Gas Content Results/Ironbark 1 Master Gas Results.xlsx'),
]


def additional_layout(wb):
    if 'Gas Results IB1' in wb.sheetnames: return 'gas_results'
    if 'Pegged Sites' in wb.sheetnames and 'Final Pick Ups' in wb.sheetnames: return 'survey'
    if any(str(s.cell(1, 1).value).strip() == 'Item Name' and str(s.cell(1, 2).value).strip() == 'Quantity in Stock' for s in wb): return 'inventory'


def parse_additional(wb, kind):
    from project_register_parser import text, norm, value, number, day
    from openpyxl.utils.datetime import from_excel
    from openpyxl.utils import get_column_letter
    from collections import Counter
    import hashlib, re
    records, sheets, ignored, warnings = [], [], [], []
    for s in wb:
        if s.max_row > 20000 or s.max_column > 500: raise ValueError('Worksheet exceeds the import limits.')
        raw = list(s.iter_rows(values_only=True))
        if not raw: continue
        if kind == 'gas_results' and s.title != 'Gas Results IB1':
            ignored.append(s.title); continue # Derived graph and corrected-location views are not additional samples.
        if kind == 'survey' and norm(raw[0][0]) != 'request date':
            ignored.append(s.title); continue
        if kind == 'inventory' and norm(raw[0][0]) != 'item name':
            ignored.append(s.title); continue
        start = 2 if kind == 'gas_results' else 1
        headers = {i: re.sub(r'\s+', ' ', text(v)) for i, v in enumerate(raw[0]) if text(v)}
        if kind == 'gas_results':
            for i, v in enumerate(raw[1]):
                if text(v) and i not in headers: headers[i] = re.sub(r'\s+', ' ', text(v))
        sheets.append(s.title); seen = Counter(); inherited_hole = ''
        for rownum, row in enumerate(raw[start:], start+1):
            get = lambda i: row[i] if i < len(row) else None
            if not any(text(v) for v in row): inherited_hole = ''; continue
            fields = {headers.get(i, get_column_letter(i+1)):value(v) for i,v in enumerate(row) if text(v)}
            hole = ''; site = ''; date = None; metrics = {}; status = ''
            if kind == 'gas_results':
                if text(get(0)): inherited_hole = text(get(0))
                ident = text(get(1)); hole = inherited_hole
                if not ident: continue
                metrics = {'sample_id':ident, 'client_sample_id':text(get(4)), 'from_m':number(get(6)), 'to_m':number(get(7)), 'gas_content_sample_ash':number(get(9))}
                fields['Borehole Number'] = hole
                status = 'Results recorded' if metrics['gas_content_sample_ash'] is not None else 'Result not recorded'
                if not hole: warnings.append(f'{s.title} row {rownum}: sample has no borehole link.')
            elif kind == 'survey':
                ident = text(get(2)); site = ident
                if re.fullmatch(r'(?:IB|EF)\d+[A-Za-z0-9-]*', ident, re.I): hole = ident
                pickup = s.title == 'Final Pick Ups'
                surveyed = get(7)
                date = day(surveyed)
                if isinstance(surveyed, (int,float)) and 1 < surveyed < 100000:
                    date = day(from_excel(surveyed, wb.epoch))
                metrics = {'survey_type':'final' if pickup else 'pegged', 'survey_date':date, 'easting':number(get(10)), 'northing':number(get(11)), 'rl':number(get(12)), 'survey_id':text(get(9))}
                status = ('Picked up' if pickup else 'Pegged') if date else 'Requested'
                date = date or day(get(0))
            else:
                ident = text(get(0))
                metrics = {'stock':number(get(1)), 'reorder_level':number(get(2)), 'on_order':number(get(3))}
                date = day(get(4)); status = 'Stock recorded' if metrics['stock'] is not None else 'Stock not recorded'
                if metrics['stock'] is not None and metrics['reorder_level'] is not None and metrics['stock'] <= metrics['reorder_level']: status = 'At or below reorder level'
            if not ident: continue
            seen[ident.upper()] += 1
            key = hashlib.sha256((s.title+'\0'+ident.upper()+'\0'+str(seen[ident.upper()])).encode()).hexdigest()
            records.append(dict(kind=kind,sheet=s.title,source_key=key,identifier=ident,hole_id=hole,site_id=site,year=date[:4] if date else '',record_date=date,status=status,fields=fields,metrics=metrics,source_row=rownum))
    return records, sheets, ignored, warnings

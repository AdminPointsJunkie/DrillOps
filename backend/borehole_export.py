"""Full-tab CSV exports using the uploaded 1Point column contract."""
import csv
import io
import json
import re
from hashlib import sha256
from pathlib import Path
from tempfile import SpooledTemporaryFile
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from borehole_library import library_scope
from borehole_library_parser import SHEETS
from borehole_grid import grid_query
from borehole_dates import normalise_date_fields
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ERROR_CODES
from borehole_export_receipts import record_export_prepared


def write_csv(output, columns, records):
    writer = csv.writer(output, lineterminator='\r\n')
    writer.writerow(columns)
    count = 0
    for row in records:
        fields = normalise_date_fields(row['fields'])
        # No display labels, row numbers, audit columns or formula wrappers:
        # CSV consumers receive the actual source values and saved corrections.
        writer.writerow([fields.get(column) for column in columns])
        count += 1
    return count


def write_workbook(output, columns_by_sheet, records, sheet_order=None, snapshot=None):
    """Stream the original tabs and columns; source text never becomes a formula."""
    book = Workbook(write_only=True)
    order = [s for s in (sheet_order or SHEETS) if s in columns_by_sheet]
    sheets = {name: book.create_sheet(name) for name in order}
    counts = {name: 0 for name in order}
    def fingerprint(value):
        if snapshot is not None:
            snapshot.update((json.dumps(value,ensure_ascii=False,separators=(',',':'),default=str)+'\n').encode('utf-8'))

    def cells(sheet, values):
        for value in values:
            if isinstance(value, str) and (value.startswith('=') or value in ERROR_CODES):
                cell = WriteOnlyCell(sheet, value=value)
                cell.data_type = 's'
                yield cell
            else:
                yield value

    try:
        for name, sheet in sheets.items():
            sheet.append(list(cells(sheet, columns_by_sheet[name])))
            fingerprint([name,columns_by_sheet[name]])
        for row in records:
            name = row['sheet']
            fields = normalise_date_fields(row['fields'])
            values = [fields.get(c) for c in columns_by_sheet[name]]
            sheets[name].append(list(cells(sheets[name], values)))
            fingerprint([name,values])
            counts[name] += 1
        book.save(output)
    finally:
        book.close()
    return counts


def download(output, filename, media_type, count):
    output.seek(0)
    fallback = re.sub(r'[^A-Za-z0-9._ -]', '_', filename)

    def chunks():
        try:
            while data := output.read(65536):
                yield data
        finally:
            output.close()

    return StreamingResponse(chunks(), media_type=media_type, headers={
        'Content-Disposition': f'attachment; filename="{fallback}"; filename*=UTF-8\'\'{quote(filename, safe="")}',
        'Cache-Control': 'no-store', 'X-Export-Rows': str(count),
    })


def create_borehole_export_router(get_conn):
    router = APIRouter(prefix='/borehole-library', tags=['Borehole spreadsheet'])

    @router.get('/export-workbook', summary='Export all original 1Point worksheet tabs in one Excel workbook')
    def export_workbook(request: Request, site: str = ''):
        output = SpooledTemporaryFile(max_size=8 * 1024 * 1024, mode='w+b')
        try:
            with get_conn() as conn:
                with conn.cursor() as cur:
                    library_scope(cur, request)
                    cur.execute("SELECT id,filename,summary FROM borehole_library_imports WHERE active AND status='published' AND (%s='' OR site_name=%s)", (site, site))
                    jobs = cur.fetchall()
                if not jobs:
                    raise HTTPException(404, 'No published library to export.')
                if len(jobs) != 1:
                    raise HTTPException(409, 'Choose one site before exporting its 1Point workbook.')
                job = jobs[0]
                columns = job['summary'].get('columns', {})
                order = job['summary'].get('sheet_order') or list(SHEETS)
                order = [s for s in order if s in columns and s in SHEETS]
                if not order:
                    raise HTTPException(422, 'The library has no original worksheet columns.')
                # All sheets and corrections share one database-query snapshot.
                with conn.cursor(name='borehole_workbook_' + uuid4().hex) as cur:
                    cur.itersize = 2000
                    cur.execute('''WITH source AS (
                        SELECT import_id,'Borehole Header'::text sheet,source_row,fields
                        FROM borehole_library_headers WHERE import_id=%s AND source_row>0
                        UNION ALL SELECT import_id,sheet,source_row,fields
                        FROM borehole_library_records WHERE import_id=%s
                    ), edits AS (
                        SELECT sheet,source_row,jsonb_object_agg(column_name,value) patch
                        FROM borehole_library_cells WHERE import_id=%s GROUP BY sheet,source_row
                    ) SELECT r.sheet,r.source_row,r.fields||coalesce(e.patch,'{}'::jsonb) fields
                    FROM source r LEFT JOIN edits e USING(sheet,source_row)
                    WHERE r.sheet=ANY(%s::text[]) ORDER BY array_position(%s::text[],r.sheet),r.source_row''',
                    (str(job['id']), str(job['id']), str(job['id']), order, order))
                    snapshot = sha256()
                    counts = write_workbook(output, columns, cur, order, snapshot)
                expected = job['summary'].get('counts', {})
                if any(name in expected and counts[name] != expected[name] for name in order):
                    raise HTTPException(422, 'Export row counts do not match the original import. No workbook was downloaded.')
                with conn.cursor() as cur:
                    record_export_prepared(cur,job,output,counts,snapshot.hexdigest())
            return download(output, Path(job['filename']).stem + ' - DrillOps.xlsx',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', sum(counts.values()))
        except Exception:
            output.close()
            raise

    @router.get('/export', summary='Export a complete worksheet in uploaded 1Point column order')
    def export(request: Request, site: str = '', sheet: str = 'Borehole Header'):
        if sheet not in SHEETS:
            raise HTTPException(400, 'Unknown worksheet.')
        output = SpooledTemporaryFile(max_size=8 * 1024 * 1024, mode='w+b')
        text = io.TextIOWrapper(output, encoding='utf-8-sig', newline='')
        try:
            with get_conn() as conn:
                with conn.cursor() as cur:
                    library_scope(cur, request)
                    cur.execute("SELECT id,filename,summary FROM borehole_library_imports WHERE active AND status='published' AND (%s='' OR site_name=%s)", (site, site))
                    jobs = cur.fetchall()
                if not jobs:
                    raise HTTPException(404, 'No published library to export.')
                if len(jobs) != 1:
                    raise HTTPException(409, 'Choose one site before exporting its original worksheet format.')
                job = jobs[0]
                columns = job['summary'].get('columns', {}).get(sheet)
                if not columns:
                    raise HTTPException(404, 'This worksheet was not present in the uploaded workbook.')
                sql, _, args, _, _ = grid_query([str(job['id'])], sheet, columns, {}, '', '', 'asc')
                # One query snapshots originals and corrections together. No page limit.
                with conn.cursor(name='borehole_export_' + uuid4().hex) as cur:
                    cur.itersize = 2000
                    cur.execute(sql + 'SELECT fields FROM grid ORDER BY source_row', args)
                    count = write_csv(text, columns, cur)
            text.flush()
            text.detach()
            output.seek(0)
        except Exception:
            text.close()
            output.close()
            raise

        filename = Path(job['filename']).stem + ' - ' + sheet + '.csv'
        fallback = re.sub(r'[^A-Za-z0-9._ -]', '_', filename)

        def chunks():
            try:
                while data := output.read(65536):
                    yield data
            finally:
                output.close()

        return StreamingResponse(chunks(), media_type='text/csv', headers={
            'Content-Disposition': f'attachment; filename="{fallback}"; filename*=UTF-8\'\'{quote(filename, safe="")}',
            'Cache-Control': 'no-store',
            'X-Export-Rows': str(count),
        })

    return router

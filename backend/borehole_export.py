"""Full-tab CSV exports using the uploaded 1Point column contract."""
import csv
import io
import re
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


def create_borehole_export_router(get_conn):
    router = APIRouter(prefix='/borehole-library', tags=['Borehole spreadsheet'])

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

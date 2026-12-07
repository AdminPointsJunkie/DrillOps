"""Exercise every-page OCR and reviewed persistence without network or database writes."""
import ast
import asyncio
import base64
from copy import deepcopy
from io import BytesIO
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Optional
import unittest
from unittest.mock import AsyncMock, MagicMock

from fastapi import HTTPException
from pypdf import PdfWriter
from depco_ocr_pages import merge_ocr_pages
from depco_ocr_resources import ocr_resource_rows
from depco_rates import normalise_ocr_date
from report_holes import ocr_activity_hole, ocr_activity_notes

SOURCE=Path(__file__).with_name('main.py')
TREE=ast.parse(SOURCE.read_text(encoding='utf-8'))

def function(name, env):
    node=deepcopy(next(n for n in TREE.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name==name))
    node.decorator_list=[]
    exec(compile(ast.Module(body=[node],type_ignores=[]),str(SOURCE),'exec'),env)
    return env[name]

def sheet(log, start, end, **changes):
    return {'date':'1/12/2026','rig_no':'17','shift':'Day','log_number':log,
            'start_time':'0530','finish_time':'1730','hole_num':'CD1839C',
            'activities':[{'comments':'Recorded work','time_from':start,'time_to':end,'total_time':'0:15'}],**changes}

def pdf_bytes(count=2):
    writer=PdfWriter()
    for _ in range(count):writer.add_blank_page(width=100,height=100)
    stream=BytesIO();writer.write(stream);return stream.getvalue()

class OcrPipelineTests(unittest.TestCase):
    def extractor(self, results, count=None):
        pages=[]
        for index in range(len(results) if count is None else count):
            image=MagicMock()
            image.original.width=1000;image.original.height=2000
            image.original.save.side_effect=lambda buffer,format,index=index:buffer.write(f'image-{index+1}'.encode())
            image.original.crop.return_value.save.side_effect=lambda buffer,format,index=index:buffer.write(f'header-{index+1}'.encode())
            page=MagicMock();page.to_image.return_value=image;pages.append(page)
        document=MagicMock();document.__enter__.return_value.pages=pages
        generate=AsyncMock(side_effect=results)
        env={'OPENAI_API_KEY':'test-key','pdfplumber':SimpleNamespace(open=lambda _:document),
             'BytesIO':BytesIO,'base64':base64,'json':json,'OPENAI_OCR_PROMPT':'Read source sheet.',
             'OPENAI_OCR_RESPONSE_SCHEMA':{},'openai_generate_json':generate,
             'HTTPException':HTTPException,'merge_ocr_pages':merge_ocr_pages}
        return function('ocr_with_openai',env),generate,pages

    def test_reads_every_page_in_original_order_then_merges_by_activity_time(self):
        continuation=sheet('101799','15:45','16:00')
        first=sheet('101798','05:30','06:00')
        ocr,generate,pages=self.extractor([(continuation,''),(first,'')])
        data=asyncio.run(ocr(b'pdf','Carborough Downs','scan.pdf'))
        self.assertEqual(generate.await_count,2)
        self.assertEqual([r['source_page'] for r in data['activities']],[2,1])
        for i,call in enumerate(generate.call_args_list,1):
            self.assertIn(f'PDF page {i} of 2',call.args[0])
            self.assertEqual(base64.b64decode(call.kwargs['image_data_url'].split(',')[1]),f'image-{i}'.encode())
            pages[i-1].to_image.assert_called_once_with(resolution=300)

    def test_second_page_failure_never_returns_partial_first_page(self):
        ocr,generate,_=self.extractor([(sheet('101798','05:30','06:00'),''),HTTPException(502,'Reading failed')])
        with self.assertRaises(HTTPException) as result:asyncio.run(ocr(b'pdf'))
        self.assertEqual(result.exception.status_code,502)
        self.assertIn('page 2 of 2',result.exception.detail)
        self.assertEqual(generate.await_count,2)

    def test_conflicting_sheet_identity_is_rejected_before_preview_or_import(self):
        first=sheet('101798','05:30','06:00');second=sheet('101799','15:45','16:00',date='2/12/2026')
        ocr,_,_=self.extractor([(first,''),(second,''),(first,''),(second,'')],count=2)
        with self.assertRaises(HTTPException) as result:asyncio.run(ocr(b'pdf'))
        self.assertEqual(result.exception.status_code,422)
        self.assertIn('date differs',result.exception.detail)

    def test_independent_header_reread_recovers_year_misread_and_keeps_original_evidence(self):
        first=sheet('101799','15:45','16:00',date='1/12/2016');second=sheet('101798','05:30','06:00')
        header={'date':'01/12/2026','rig_no':'17','shift':'Day'}
        ocr,generate,pages=self.extractor([(first,''),(second,''),(header,''),(header,'')],count=2)
        data=asyncio.run(ocr(b'pdf'))
        self.assertEqual(data['date'],'01/12/2026');self.assertEqual(len(data['activities']),2)
        self.assertEqual(data['source_pages'][0]['identity_original']['date'],'1/12/2016')
        self.assertEqual(data['source_pages'][0]['identity_reread']['date'],'01/12/2026')
        for i,call in enumerate(generate.call_args_list[2:],1):
            self.assertEqual(base64.b64decode(call.kwargs['image_data_url'].split(',')[1]),f'header-{i}'.encode())
            self.assertNotIn('2016',call.args[0]);self.assertNotIn('01/12/2026',call.args[0])
            pages[i-1].to_image.return_value.original.crop.assert_called_once_with((0,0,1000,800))

    def test_unresolved_date_reading_returns_all_rows_for_explicit_preview_review(self):
        first=sheet('101799','15:45','16:00',date='1/12/2016');second=sheet('101798','05:30','06:00')
        ocr,_,_=self.extractor([(first,''),(second,''),(first,''),(second,'')],count=2)
        data=asyncio.run(ocr(b'pdf',allow_identity_review=True))
        self.assertTrue(data['identity_review_required']);self.assertIsNone(data['date'])
        self.assertEqual(len(data['activities']),2)
        self.assertEqual([p['date'] for p in data['source_pages']],['1/12/2016','1/12/2026'])

    def test_failed_header_rereads_preserve_extracted_activities_in_blocked_preview(self):
        first=sheet('101799','15:45','16:00',date=None);second=sheet('101798','05:30','06:00')
        error=HTTPException(502,'provider unavailable')
        ocr,_,_=self.extractor([(first,''),(second,''),error,error],count=2)
        data=asyncio.run(ocr(b'pdf',allow_identity_review=True))
        self.assertTrue(data['identity_review_required']);self.assertEqual(len(data['activities']),2)
        self.assertTrue(all(p['identity_reread_error'] for p in data['source_pages']))

    def test_truncated_page_retries_that_page_without_duplicating_rows(self):
        ocr,generate,pages=self.extractor([(sheet('101798','05:30','06:00'),''),(sheet('101799','15:45','16:00'),'')])
        generate.side_effect=[HTTPException(422,'max_output_tokens'),(sheet('101798','05:30','06:00'),''),(sheet('101799','15:45','16:00'),'')]
        data=asyncio.run(ocr(b'pdf'))
        self.assertEqual(len(data['activities']),2)
        self.assertEqual([c.kwargs['max_output_tokens'] for c in generate.call_args_list],[16000,32000,16000])
        self.assertTrue(all(page.to_image.call_count==1 for page in pages))

    def test_supplied_shift_has_19_rows_82_15_metres_and_keeps_two_source_time_conflicts(self):
        # Transcribed activity values, PDF order: continuation sheet then main sheet.
        def rows(values):
            return [{'comments':label,'time_from':start,'time_to':end,'total_time':duration,'total_metres':metres}
                    for label,start,end,duration,metres in values]
        continuation=sheet('101799','15:45','16:00',activities=rows([
            ('Flush hole','15:45','16:00','0:15',None),('Trip out','16:00','16:15','0:15',None),
            ('Pack up site','16:15','16:30','0:15',None),('Travel camp','16:30','17:30','0:15',None)]))
        first=sheet('101798','05:30','06:00',activities=rows([
            ('Travel to site','05:30','06:00','0:30',None),('Toolbox','06:00','06:15','0:15',None),
            ('On-site travel','06:15','06:30','0:15',None),('Pre-starts','06:30','06:45','0:15',None),
            ('Site move','06:45','07:30','0:30',None),('Standby site prep/water','07:30','08:30','1:00',None),
            ('Breakdown','08:30','10:00','1:30',None),('Site move','10:00','10:30','0:30',None),
            ('Setup site','10:30','12:00','1:30',None),('Drill 5 5/8 PCD','12:00','13:15','1:15',32.8),
            ('Flush hole','13:15','13:30','0:15',None),('Trip out','13:30','13:45','0:15',None),
            ('Run 4 inch PVC casing','13:45','14:00','0:15',None),('Trip in','14:00','14:15','0:15',None),
            ('Drill 99mm PCD','14:15','15:45','1:30',49.35)]))
        ocr,_,_=self.extractor([(continuation,''),(first,'')]);data=asyncio.run(ocr(b'pdf'))
        self.assertEqual(len(data['activities']),19)
        self.assertEqual(sum(r['total_metres'] or 0 for r in data['activities']),82.15)
        self.assertEqual([p['activity_count'] for p in data['source_pages']],[4,15])
        self.assertEqual(data['activities'][0]['time_from'],'05:30');self.assertEqual(data['activities'][-1]['time_to'],'17:30')
        self.assertEqual(sum(int(r['total_time'].split(':')[0])*60+int(r['total_time'].split(':')[1]) for r in data['activities']),660)
        self.assertEqual([w['row'] for w in data['page_warnings']],[5,19])

class ReviewedImportTests(unittest.TestCase):
    def endpoint(self, duplicate=False):
        cur=MagicMock();conn=MagicMock();conn.cursor.return_value.__enter__.return_value=cur
        get_conn=MagicMock();get_conn.return_value.__enter__.return_value=conn
        batch=MagicMock();audit=MagicMock()
        env={'UploadFile':object,'File':lambda *a,**k:None,'Form':lambda *a,**k:None,'Optional':Optional,
             'HTTPException':HTTPException,'json':json,'get_conn':get_conn,'import_marker_blocks_reimport':lambda *a:duplicate,
             'import_destination':lambda conn,program,project,client:(program,project,client),'is_depco_report':lambda f:False,
             'format_gas_riser_ocr_holes':lambda *a:None,'ironbark_ocr_rules':lambda *a:[],
             'normalise_ocr_date':normalise_ocr_date,'canonical_site_name':lambda s:s,'activity_integrity_qa':lambda *a:[],
             'ocr_hole_warnings':lambda *a:[],'ocr_activity_hole':ocr_activity_hole,'ocr_activity_notes':ocr_activity_notes,
             'ocr_resource_rows':ocr_resource_rows,
             'apply_import_activity_scope':lambda rows,*a:[{**r,'project':'Carborough Downs','program':'Exploration'} for r in rows],
             'suggest_depco_rows':lambda cur,rows,contractor:rows,
             'psycopg2':SimpleNamespace(extras=SimpleNamespace(execute_batch=batch),Binary=lambda x:x),
             'record_import_batch':audit,'guard_import':lambda *a,**k:{}}
        return function('import_ocr_pdf',env),batch,audit,cur

    def test_one_import_keeps_both_pages_source_pdf_and_activity_provenance(self):
        endpoint,batch,audit,cur=self.endpoint()
        data=merge_ocr_pages([sheet('101799','15:45','16:00'),sheet('101798','05:30','06:00')])
        content=pdf_bytes();upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=content))
        result=asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo',json.dumps(data)))
        self.assertEqual(result['rows'],2);batch.assert_called_once();audit.assert_called_once()
        saved=batch.call_args.args[2]
        self.assertEqual({r['source_file'] for r in saved},{'two-sheets.pdf'})
        self.assertEqual({r['date'] for r in saved},{'01/12/2026'})
        self.assertIn('PDF page 2, log 101798',saved[0]['notes'])
        self.assertIn('PDF page 1, log 101799',saved[1]['notes'])
        self.assertEqual(len(audit.call_args.kwargs['details']['source_pages']),2)
        source=next(c for c in cur.execute.call_args_list if 'INSERT INTO source_files' in c.args[0])
        self.assertEqual(source.args[1][2],content)

    def test_old_first_page_only_review_is_rejected_without_activity_write(self):
        endpoint,batch,audit,_=self.endpoint()
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        with self.assertRaises(HTTPException) as result:
            asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo',json.dumps(sheet('101799','15:45','16:00'))))
        self.assertEqual(result.exception.status_code,400);self.assertIn('2 sheets',result.exception.detail)
        batch.assert_not_called();audit.assert_not_called()

    def test_same_filename_duplicate_is_still_skipped(self):
        endpoint,batch,audit,_=self.endpoint(duplicate=True)
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        result=asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo','{}'))
        self.assertEqual(result['status'],'skipped');batch.assert_not_called();audit.assert_not_called()

    def test_people_and_materials_saved_with_activities_and_audit(self):
        endpoint,batch,audit,cur=self.endpoint()
        data=merge_ocr_pages([sheet('101797','05:30','17:30', date='30/11/2026',
            driller='D. Neil',offsider1='B. Wilson',offsider2='M. Valler',
            consumables=[{'consumable':'Cement','quantity':2.5,'unit':'m3','hole_num':'IB676C','notes':'2.5 CUBE cement #C19053 docket'}])])
        upload=SimpleNamespace(filename='report.pdf',read=AsyncMock(return_value=pdf_bytes(1)))
        result=asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Ironbark','Argo',json.dumps(data)))
        self.assertEqual((result['rows'],result['crew'],result['consumables']),(1,3,1))
        calls={call.args[1].split('INSERT INTO ')[1].split()[0]:call.args[2] for call in batch.call_args_list}
        self.assertEqual([r['name'] for r in calls['crew']],['D. Neil','B. Wilson','M. Valler'])
        self.assertEqual([r['hours'] for r in calls['crew']],['12']*3)
        self.assertEqual(calls['consumables'][0]['quantity'],'2.5')
        self.assertIsNone(calls['consumables'][0]['line_cost'])
        self.assertIn('C19053',calls['consumables'][0]['type'])
        self.assertEqual(audit.call_args.kwargs['row_counts'],{'activities':1,'crew':3,'consumables':1})
        self.assertEqual(audit.call_args.kwargs['details']['crew'],data['crew'])
        self.assertEqual({r['source_file'] for rows in calls.values() for r in rows},{'report.pdf'})

    def test_invalid_resource_rejected_before_any_rows_are_saved(self):
        for invalid in ({'crew':[{'name':'D. Neil','hours':'NaN'}]},
                        {'consumables':[{'consumable':'Cement','quantity':-1}]},
                        {'crew':{}}, {'consumables':[None]}):
            endpoint,batch,audit,_=self.endpoint()
            data=sheet('101797','05:30','17:30',**invalid)
            upload=SimpleNamespace(filename='report.pdf',read=AsyncMock(return_value=pdf_bytes(1)))
            with self.assertRaises(HTTPException) as error:
                asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Ironbark','Argo',json.dumps(data)))
            self.assertEqual(error.exception.status_code,400)
            batch.assert_not_called();audit.assert_not_called()

    def test_unresolved_preview_cannot_be_saved_even_if_client_removes_warning_flag(self):
        endpoint,batch,audit,_=self.endpoint()
        data=merge_ocr_pages([sheet('101799','15:45','16:00',date='1/12/2016'),sheet('101798','05:30','06:00')],allow_identity_review=True)
        data.update(date='01/12/2026',identity_review_required=False)
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        with self.assertRaises(HTTPException) as result:
            asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo',json.dumps(data)))
        self.assertEqual(result.exception.status_code,400);batch.assert_not_called();audit.assert_not_called()

    def test_explicit_page_corrections_save_one_date_and_retain_original_readings_in_audit(self):
        endpoint,batch,audit,_=self.endpoint()
        data=merge_ocr_pages([sheet('101799','15:45','16:00',date='1/12/2016'),sheet('101798','05:30','06:00')],allow_identity_review=True)
        data['date']='1/12/26'
        for page in data['source_pages']:
            page.update(identity_confirmed=True,reviewed_identity={'date':'1/12/26','rig_no':'17','shift':'Day'})
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        result=asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo',json.dumps(data)))
        self.assertEqual(result['rows'],2)
        self.assertEqual({row['date'] for row in batch.call_args.args[2]},{'01/12/2026'})
        self.assertEqual(audit.call_args.kwargs['details']['source_pages'][0]['date'],'1/12/2016')

    def test_direct_import_does_not_opt_into_unresolved_preview(self):
        endpoint,batch,audit,_=self.endpoint()
        ocr=AsyncMock(side_effect=HTTPException(422,'date differs'))
        endpoint.__globals__['ocr_with_openai']=ocr
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        with self.assertRaises(HTTPException):
            asyncio.run(endpoint(upload,'DEPCO Drilling','Exploration','Carborough Downs','Argo',None))
        self.assertNotIn('allow_identity_review',ocr.call_args.kwargs)
        batch.assert_not_called();audit.assert_not_called()

    def test_preview_endpoint_allows_unresolved_page_review_without_saving(self):
        endpoint,batch,audit,_=self.endpoint()
        data=merge_ocr_pages([sheet('101799','15:45','16:00',date='1/12/2016'),sheet('101798','05:30','06:00')],allow_identity_review=True)
        ocr=AsyncMock(return_value=data)
        env={**endpoint.__globals__,'ocr_with_openai':ocr,'OPENAI_API_KEY':'',
             'preview_depco_ocr':lambda cur,data,*args:(data,[])}
        preview=function('preview_ocr_pdf',env)
        upload=SimpleNamespace(filename='two-sheets.pdf',read=AsyncMock(return_value=pdf_bytes()))
        result=asyncio.run(preview(upload,'DEPCO Drilling','Carborough Downs','Exploration'))
        self.assertEqual(result['activity_count'],2);self.assertTrue(result['ocr_data']['identity_review_required'])
        self.assertIsNone(result['ocr_data']['date']);self.assertTrue(ocr.call_args.kwargs['allow_identity_review'])
        batch.assert_not_called();audit.assert_not_called()

if __name__=='__main__':unittest.main()

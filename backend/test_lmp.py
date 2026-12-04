import copy
from io import BytesIO
from decimal import Decimal
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from business_platform import BusinessScope,current_business_scope
from lmp_model import draft,validate,summary,TEXT_FIELDS
from lmp_rates import RATES,charge
from lmp_api import create_lmp_router,pdf_count,read_scope,page_pdf
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject
from app_access import route_apps

def rate(name): return next(r['id'] for r in RATES if r['name']==name)
def raw():
    return {'document_type':'lmp_daily','date_raw':'3/12/26','date_iso':'2026-12-03','operator':'Example',
            'notes':'','warnings':[], 'rows':[{**{k:'' for k in TEXT_FIELDS},'task':'Excavate sump MG11-IV',
            'equipment_id':'ABI09','smu_start_raw':'2810.1','smu_finish_raw':'2820','start':'07:00','end':'10:30','warnings':['SMU scope uncertain']}]}
def priced():
    doc=draft(raw());doc['rows'][0].update(labour_rate_id=rate('Multiskilled operator DS'),labour_hours='3.5',
        equipment_rate_id=rate('Excavator 25T'),equipment_quantity='3.3',machine_hours='3.3',reviewed=True)
    return doc

def test_raw_preserved_no_inferred_meter_hours_or_money():
    source=raw();before=copy.deepcopy(source);doc=draft(source)
    assert source==before and doc['rows'][0]['machine_hours'] is None
    assert doc['rows'][0]['equipment_id']=='ABI09' and doc['cost']=='0.00'
    assert doc['unresolved_rows']==1 and doc['rows'][0]['cost'] is None

def test_separate_rates_and_exact_money_no_monthly_minimum_per_row():
    doc=validate(priced());row=doc['rows'][0]
    assert row['labour_cost']=='315.00' and row['equipment_cost']=='280.50'
    assert row['cost']=='595.50' and doc['cost']=='595.50'
    assert any('100 hours per month' in n for n in row['notices'])
    assert charge(rate('Labourer'),'.123')=='10.46'

@pytest.mark.parametrize('value',['NaN','Infinity',-1,True,25])
def test_reject_bad_quantities(value):
    doc=priced();doc['rows'][0]['labour_hours']=value
    with pytest.raises(ValueError):validate(doc)

def test_missing_time_not_invented_and_oversized_shift_smu_blocked():
    doc=priced();doc['rows'][0]['end']=''
    assert validate(doc)['rows'][0]['cost'] is None
    doc=priced();doc['rows'][0]['machine_hours']='9.9'
    assert validate(doc)['rows'][0]['cost'] is None

def test_overlap_blocks_both_rows_and_nonchargeable_still_requires_review():
    doc=priced();doc['rows'].append(copy.deepcopy(doc['rows'][0]));result=validate(doc)
    assert result['unresolved_rows']==2 and result['cost']=='0.00'
    doc=priced();doc['rows'][0].update(chargeable=False,reviewed=False)
    assert validate(doc)['rows'][0]['cost'] is None
    doc['rows'][0]['reviewed']=True
    assert Decimal(validate(doc)['rows'][0]['cost'])==0

def test_water_is_quantity_not_money_and_unknown_machine_not_free():
    doc=priced();doc['rows'][0].update(water_loads='5',litres_per_load='20000')
    row=validate(doc)['rows'][0];assert row['water_litres']=='100000' and row['cost']=='595.50'
    doc['rows'][0]['equipment_rate_id']=''
    assert validate(doc)['rows'][0]['cost'] is None

def test_missing_header_blocks_pricing_and_client_costs_ignored():
    doc=priced();doc['rows'][0]['cost']='0.01';assert validate(doc)['cost']=='595.50'
    doc['date']='';assert validate(doc)['cost']=='0.00'

def test_optional_allocation_and_ids_are_not_guessed():
    doc=priced();doc['rows'][0].update(hole_ids='IB-26-054A; IB-26-054B',site_ids='MG11-IV')
    result=validate(doc);assert result['unresolved_rows']==0
    assert result['rows'][0]['workstream']=='' and result['rows'][0]['hole_ids'].endswith('054B')

def test_schedule_reference_counts_and_special_cases():
    assert len(RATES)==52
    assert next(r for r in RATES if r['name']=='LV hire — built into rates')['rate']=='0'
    assert next(r for r in RATES if r['name']=='B Double Side Tipper')['demobilisation'] is None
    assert next(r for r in RATES if r['name']=='Truck & Dog')['minimum_basis']=='hire'

def test_period_report_uses_calendar_dates_and_preserves_unresolved():
    result=summary([{'id':'a','document':priced(),'page_number':1}], 'week')
    assert result['periods'][0]['period']=='2026-11-30' and result['cost']=='595.50'
    doc=priced();doc['date']='';result=summary([{'id':'b','document':doc}],'month')
    assert result['periods'][0]['period']=='Undated' and result['unresolved_rows']==1

def test_eos_routes_granted_only_to_eos():
    assert route_apps('/eos/lmp/imports','POST')==frozenset({'eos'})

def test_missing_scope_prevents_reads_and_ocr():
    app=FastAPI()
    def no_db(): raise AssertionError('Must not access DB')
    async def no_ocr(*a,**k): raise AssertionError('Must not call OCR')
    app.include_router(create_lmp_router(no_db,no_ocr));client=TestClient(app)
    assert client.get('/eos/lmp/report').status_code==409
    assert client.post('/eos/lmp/pages/00000000-0000-0000-0000-000000000000/extract').status_code==409
    assert client.get('/eos/lmp/pages/00000000-0000-0000-0000-000000000000/pdf').status_code==409
    assert client.get('/eos/lmp/pages/00000000-0000-0000-0000-000000000000/pdf?original=true').status_code==409

def test_viewer_cannot_upload_before_ocr_or_db():
    app=FastAPI()
    def no_db(): raise AssertionError('Must not access DB')
    app.include_router(create_lmp_router(no_db,None))
    @app.middleware('http')
    async def scope(request,call_next):
        token=current_business_scope.set(BusinessScope('w','p','c',read_campaigns=('c',)))
        try:return await call_next(request)
        finally:current_business_scope.reset(token)
    assert TestClient(app).post('/eos/lmp/imports',files={'file':('x.pdf',b'%PDF-x','application/pdf')}).status_code==403

def test_invalid_pdf_rejected():
    with pytest.raises(ValueError):pdf_count(b'not a pdf')

def test_multi_operator_form_and_cross_report_duplicates():
    doc=priced();doc['operator']='';doc['rows'][0]['operator']='Person A'
    second=copy.deepcopy(doc['rows'][0]);second.update(operator='Person B',equipment_id='EX02')
    doc['rows'].append(second)
    assert validate(doc)['unresolved_rows']==0
    result=summary([{'id':'a','document':doc},{'id':'b','document':copy.deepcopy(doc)}])
    assert result['unresolved_rows']==4 and Decimal(result['cost'])==0
    doc['rows'][1]['operator']='Person A'
    assert validate(doc)['unresolved_rows']==2


def source_pdf_fixture():
    writer=PdfWriter();writer.add_blank_page(width=500,height=700)
    page=writer.add_blank_page(width=800,height=600);page.rotate(90)
    stream=DecodedStreamObject();stream.set_data(b'q 1 0 0 rg 10 20 30 40 re f Q')
    page[NameObject('/Contents')]=writer._add_object(stream)
    buffer=BytesIO();writer.write(buffer);return buffer.getvalue()


def test_page_pdf_preserves_page_content_size_and_rotation():
    source=source_pdf_fixture();original=PdfReader(BytesIO(source))
    extracted=PdfReader(BytesIO(page_pdf(source,2)))
    assert len(extracted.pages)==1
    assert extracted.pages[0].mediabox==original.pages[1].mediabox
    assert extracted.pages[0].rotation==90
    assert extracted.pages[0].get_contents().get_data()==original.pages[1].get_contents().get_data()
    for invalid in [0,3]:
        with pytest.raises(ValueError):page_pdf(source,invalid)


@pytest.mark.parametrize('accessible',[True,False])
def test_source_pdf_download_uses_page_access_and_preserves_original(accessible):
    source=source_pdf_fixture();pid='11111111-1111-4111-8111-111111111111'
    class DB:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def cursor(self):return self
        def execute(self,query,params):
            if 'JOIN eos_lmp_imports' in query:
                assert 'p.workspace_id=%s AND p.id=%s' in query
                assert params==('w',pid)
                self.result={'id':pid,'import_id':'i','page_number':2,'filename':'Daily reports.pdf'} if accessible else None
            else:
                assert accessible,'Cannot retrieve source for an inaccessible page'
                assert params==('i',)
                self.result={'source_pdf':memoryview(source)}
        def fetchone(self):return self.result
    app=FastAPI();app.include_router(create_lmp_router(DB,None))
    @app.middleware('http')
    async def scope(request,call_next):
        token=current_business_scope.set(BusinessScope('w','p','c',read_campaigns=('c',)))
        try:return await call_next(request)
        finally:current_business_scope.reset(token)
    client=TestClient(app)
    for suffix in ['', '?original=true']:
        result=client.get('/eos/lmp/pages/'+pid+'/pdf'+suffix)
        if not accessible:
            assert result.status_code==404
            continue
        assert result.status_code==200 and result.headers['content-type']=='application/pdf'
        assert result.headers['cache-control']=='private, no-store'
        assert 'attachment;' in result.headers['content-disposition']
        if suffix:assert result.content==source
        else:assert len(PdfReader(BytesIO(result.content)).pages)==1

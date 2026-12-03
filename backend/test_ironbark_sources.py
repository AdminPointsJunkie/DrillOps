import io
import openpyxl
from project_register_parser import parse_workbook
from register_alignment import alignment
from qaqc_eos_audit import eos_audit, expectations


def parse(w):
    buf=io.BytesIO();w.save(buf);return parse_workbook(buf.getvalue(),'test.xlsx')


def test_gas_result_filldown_and_graph_not_double_counted():
    w=openpyxl.Workbook();s=w.active;s.title='Gas Results IB1'
    s.append(['Borehole Number','GeoGAS Sample Number']);s.append([])
    s.append(['IB458C','A1',None,None,'C1',None,10,11,None,0])
    s.append([None,'A2',None,None,'C2',None,11,12,None,3])
    s.append([]);s.append([None,'A3'])
    w.create_sheet('Graph Data - Lei only').append(['duplicate'])
    p=parse(w);a,b,c=p['records']
    assert len(p['records'])==3 and a['hole_id']==b['hole_id']=='IB458C'
    assert a['metrics']['gas_content_sample_ash']==0 and c['hole_id']==''
    assert p['ignored_sheets']==['Graph Data - Lei only'] and p['warnings']


def test_inventory_is_not_a_hole_and_preserves_zero():
    w=openpyxl.Workbook();w.active.append(['Item Name','Quantity in Stock','Reorder Level'])
    w.active.append(['Core boxes',0,20]);r=parse(w)['records'][0]
    assert r['kind']=='inventory' and r['hole_id']=='' and r['metrics']['stock']==0


def test_survey_excel_serial_and_final_distinction():
    w=openpyxl.Workbook();s=w.active;s.title='Pegged Sites';s.append(['Request Date',None,'SiteID'])
    s.append([None,None,'IB-26-001',None,None,None,None,46191,None,'IB-26-001',1,2,3])
    f=w.create_sheet('Final Pick Ups');f.append(['Request Date',None,'Site ID'])
    f.append([None,None,'IB458C',None,None,None,None,46191,None,'IB458C',1,2,3])
    a,b=parse(w)['records']
    assert a['metrics']['survey_date']=='2026-06-18' and not a['hole_id']
    assert b['hole_id']=='IB458C' and b['metrics']['survey_type']=='final'


def row(kind,hole,**extra):
    return dict(kind=kind,hole_id=hole,site_id='',identifier=hole,sheet='All Holes Final' if kind=='boreholes' else 'Sheet1',source_row=2,fields={},metrics={},**extra)


def test_alignment_scope_distinct_suffixes_final_only_and_tolerance():
    m=row('boreholes','IB458C');m['metrics']={'easting':100};m['site_id']='IB-26-001'
    p=row('survey','IB458C');p['metrics']={'survey_type':'pegged','survey_date':'2026-06-18','easting':900}
    f=row('survey','IB458C');f['metrics']={'survey_type':'final','survey_date':'2026-06-18','easting':100.1}
    assert not alignment([m,p,f])['findings']
    f['metrics']['easting']=100.11
    findings=alignment([m,p,f,row('samples','IB458CR'),row('samples','IB457C'),row('samples','EF001')],True)['findings']
    assert {v['code'] for v in findings}=={'missing_master','survey_conflict'}
    assert {v['hole'] for v in findings}=={'IB458C','IB458CR'}
    assert not alignment([m,f],allowed_holes={'IB999'})['findings']
    assert alignment([m])['missing_sources']


def activity(hole='IB458C',**kw):
    return dict(hole_num=hole,date='04/12/2026',code='Drill_Core',notes='',total_metres=5,metres_to=20,total_time=1,**kw)


def test_eos_no_false_completion_and_cement_standby():
    for note in ('not EOH','planned EOH flushing','will reach EOH','await approval for EOH','drill towards end of hole'):
        assert not expectations(dict(notes=note))[1]
    assert expectations(dict(notes='POOH EOH'))[1]
    assert expectations(dict(notes='End of hole flush with freshwater'))[1]
    assert not expectations(dict(code='H_Standby_Cement_Set',total_time=4))[2]
    assert expectations(dict(code='H_Rig_Cementing',total_time=4))[2]


def test_eos_missing_population_not_hidden_by_header_dates_and_historical():
    rows=[activity(),activity(),activity('IB457C'),activity('EF001'),activity('EF999C')]
    out=eos_audit([],[],rows,'period','2026-12-01','2026-12-04',True)
    assert out['count']==1 and out['findings'][0]['hole']=='IB458C'
    assert len(out['findings'][0]['evidence'])==1
    assert eos_audit([],[],rows,'period','2026-11-01','2026-11-30')['count']==0
    h=[dict(borehole='IB458C',fields={'TotalDepth':10})]
    out=eos_audit(h,[],[activity()])
    assert {f['code'] for f in out['findings']}=={'missing_start','missing_drilling','depth_behind'}


def test_refresh_validates_all_files_before_writes_and_skips_hashes(monkeypatch):
    from contextlib import contextmanager
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import project_registers as module
    from ironbark_sources import SOURCES
    calls=[]; saved=[]
    class Cursor:
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def execute(self,q,args=None): self.q=q;calls.append((q,args))
        def fetchone(self):
            if 'FROM projects WHERE' in self.q: return dict(id=4,name='Ironbark',program='Exploration',year=2026)
            return dict(sha256='same',summary={})
        def fetchall(self): return []
    @contextmanager
    def conn(): yield SimpleNamespace(cursor=Cursor)
    app=FastAPI()
    @app.middleware('http')
    async def auth(req,next):
        req.state.auth_user=SimpleNamespace(user_id='test',owner=True,apps=['project']);return await next(req)
    app.include_router(module.create_register_router(conn))
    kinds={path.split('/')[-1]:kind for kind,path in SOURCES}
    def parser(content,name):
        if content==b'bad': raise ValueError('Bad workbook')
        return dict(filename=name,kind=kinds[name],sha256='same',records=[])
    monkeypatch.setattr(module,'parse_workbook',parser)
    monkeypatch.setattr(module,'save_import',lambda *a:saved.append(a))
    monkeypatch.setattr(module,'restore_gas_samples',lambda *a:dict(added=0,findings=[]))
    files=[('files',(name,b'ok','application/octet-stream')) for name in kinds]
    with TestClient(app) as client:
        broken=files[:-1]+[('files',(list(kinds)[-1],b'bad','application/octet-stream'))]
        assert client.post('/project-registers/refresh-ironbark',data={'project_id':'4'},files=broken).status_code==400
        assert not saved
        response=client.post('/project-registers/refresh-ironbark',data={'project_id':'4'},files=files)
        assert response.status_code==200 and {f['state'] for f in response.json()['files']}=={'unchanged'}
        assert not saved
        assert client.post('/project-registers/refresh-ironbark',data={'project_id':'4'},files=files[:-1]).status_code==400

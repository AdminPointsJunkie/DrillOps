from pathlib import Path
import openpyxl
import pytest
from borehole_library_parser import read_workbook

def workbook(tmp_path, headers=None, details=None):
    w=openpyxl.Workbook();s=w.active;s.title='Borehole Header'
    s.append(['Project','Borehole','Borehole Version','Easting','TotalDepth','Comments'])
    for row in headers or [['CDOWNS','CD1',1,0,300,'Source text']]:s.append(row)
    s=w.create_sheet('Lithology');s.append(['Project','Borehole','Borehole Version','FromDepth','ToDepth','LithoType','Comments'])
    for row in details or [['CDOWNS','CD1',1,0,10,'SS','']]:s.append(row)
    path=tmp_path/'holes.xlsx';w.save(path);return path

def test_preserves_zero_types_source_rows_and_versions(tmp_path):
    path=workbook(tmp_path,headers=[['CDOWNS','CD1',1,0,300,'<script>not instructions</script>'],['CDOWNS','CD1',2,1,301,'']])
    batches=[];summary=read_workbook(path,lambda sheet,rows:batches.extend((sheet,r) for r in rows))
    assert summary['boreholes']==2 and summary['records']==3
    assert batches[0][1][2]['Easting']==0 and batches[0][1][1]==2
    assert batches[0][1][2]['Comments']=='<script>not instructions</script>'
    assert summary['columns']['Lithology'][-1]=='Comments'

def test_orphan_details_retained_without_fabricated_header(tmp_path):
    path=workbook(tmp_path,details=[['CDOWNS','CD2',3,2,1,'SS','retained'],['CDOWNS','CD2',3,1,4,'SS','']])
    batches=[];summary=read_workbook(path,lambda s,r:batches.append((s,r)))
    assert summary['missing_headers']==1 and summary['source_headers']==1
    assert summary['records']==3 and summary['boreholes']==2
    placeholder=next(r for s,r in batches if s=='_missing_headers')[0]
    assert placeholder[1]==0 and placeholder[2]=={}
    assert any('reversed' in w for w in summary['warnings'])

def test_duplicate_headers_fail(tmp_path):
    path=workbook(tmp_path,headers=[['P','H',1],['P','H',1]])
    with pytest.raises(ValueError,match='Duplicate'):read_workbook(path,lambda *a:None)

def test_formula_and_unknown_sheet_fail_without_execution(tmp_path):
    path=workbook(tmp_path,headers=[['P','H',1,0,0,'=1+1']])
    with pytest.raises(ValueError,match='formulas'):read_workbook(path,lambda *a:None)
    path=workbook(tmp_path);w=openpyxl.load_workbook(path);w.create_sheet('Unexpected');w.save(path)
    with pytest.raises(ValueError,match='Unsupported worksheets'):read_workbook(path,lambda *a:None)

def test_batches_are_bounded_and_duplicate_intervals_preserved(tmp_path):
    path=workbook(tmp_path,details=[['CDOWNS','CD1',1,0,1,'SS',''] for _ in range(2100)])
    batches=[];summary=read_workbook(path,lambda s,r:batches.append((s,len(r))))
    assert [n for s,n in batches if s=='Lithology']==[1000,1000,100]
    assert summary['counts']['Lithology']==2100

def test_empty_identity_and_unheaded_data_fail(tmp_path):
    path=workbook(tmp_path,details=[['CDOWNS','',1,0,1]])
    with pytest.raises(ValueError,match='required'):read_workbook(path,lambda *a:None)
    path=workbook(tmp_path);w=openpyxl.load_workbook(path);w['Lithology'].cell(2,8,'hidden extra');w.save(path)
    with pytest.raises(ValueError,match='no column heading'):read_workbook(path,lambda *a:None)

def test_library_route_requires_project_app():
    from app_access import route_apps
    assert route_apps('/borehole-library/imports','POST')==frozenset({'project'})

def test_scope_requires_write_permission(monkeypatch):
    import borehole_library as lib
    from business_platform import BusinessScope
    from fastapi import HTTPException
    token=lib.current_business_scope.set(BusinessScope('w','p','unrelated-campaign'))
    class Cur:
        def execute(self,q,p):self.q=q;self.p=p
        def fetchone(self):
            assert self.p == ('w','p',True)
            return {'allowed':False}
    try:
        with pytest.raises(HTTPException) as exc:lib.library_scope(Cur(),None,True)
        assert exc.value.status_code==403
    finally:lib.current_business_scope.reset(token)

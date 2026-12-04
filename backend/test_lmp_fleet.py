import copy
from contextlib import contextmanager
from types import SimpleNamespace
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from business_platform import BusinessScope, current_business_scope
from lmp_api import create_lmp_router
from lmp_fleet import call_sign, mapping_values, suggest_fleet
from lmp_model import draft, validate, summary
from test_lmp import raw, rate, priced


def mapping():
    return {'call_sign':'ABI09','description':'25T excavator','equipment_rate_id':rate('Excavator 25T'),
            'labour_rate_id':'','notes':'Confirmed fleet configuration','revision':2}


def test_exact_normalization_rejects_ditto_and_does_not_guess_identifiers():
    assert call_sign(' lmp- 140 ')=='LMP140'
    assert call_sign('ABI09')!='AB109'
    for value in ['', '"', '”', '″', 'unknown?',None, 'A'*81]:
        with pytest.raises(ValueError): call_sign(value)


def test_rate_categories_optional_labour_and_no_guessed_rates():
    assert mapping_values({})['labour_rate_id']==''
    assert mapping_values(mapping())['equipment_rate_id']==rate('Excavator 25T')
    with pytest.raises(ValueError): mapping_values({'equipment_rate_id':rate('Labourer')})
    with pytest.raises(ValueError): mapping_values({'labour_rate_id':rate('Excavator 25T')})
    with pytest.raises(ValueError): mapping_values({'equipment_rate_id':'fake'})


def test_mapping_fills_empty_fields_only_and_never_bills_imports_or_reviews():
    doc=draft(raw()); before=copy.deepcopy(doc)
    updated,count=suggest_fleet(doc,[mapping()])
    assert doc==before and count==1
    row=updated['rows'][0]
    assert row['equipment_rate_id']==mapping()['equipment_rate_id']
    assert row['equipment_type']=='25T excavator' and row['labour_rate_id']==''
    assert not row['imported'] and not row['reviewed']
    assert row['labour_hours'] is None and row['equipment_quantity'] is None
    assert row['cost'] is None and updated['cost']=='0.00'
    assert 'revision 2' in row['review_note']
    assert suggest_fleet(updated,[mapping()])[1]==0
    updated['rows'][0].update(reviewed=True,equipment_rate_id='',equipment_type='')
    assert suggest_fleet(updated,[mapping()])[1]==0


def test_mapping_preserves_existing_rates_quantities_and_imported_state():
    doc=draft(raw()); doc['rows'][0].update(equipment_rate_id=rate('Excavator 36T'),equipment_quantity='2',imported=True)
    updated,_=suggest_fleet(doc,[mapping()])
    row=updated['rows'][0]
    assert row['equipment_rate_id']==rate('Excavator 36T') and row['equipment_quantity']=='2'
    assert row['imported'] is True and row['reviewed'] is False
    old=copy.deepcopy(doc); old['rows'][0].pop('imported')
    assert validate(old)['rows'][0]['imported'] is False
    old['rows'][0]['imported']='true'
    with pytest.raises(ValueError): validate(old)


class Cursor:
    def __init__(self,responses): self.responses=iter(responses); self.statements=[]; self.current=None
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def execute(self,sql,args=()): self.statements.append((sql,args)); self.current=next(self.responses)
    def fetchall(self): return self.current
    def fetchone(self): return self.current


def client(scope,responses):
    cur=Cursor(responses)
    class Conn:
        def cursor(self): return cur
        def commit(self): pass
    @contextmanager
    def connection(): yield Conn()
    app=FastAPI();app.include_router(create_lmp_router(connection,None))
    @app.middleware('http')
    async def scoped(request,call_next):
        token=current_business_scope.set(scope)
        try:return await call_next(request)
        finally:current_business_scope.reset(token)
    return TestClient(app),cur


def test_fleet_routes_require_scope_and_admin_before_db():
    c,cur=client(None,[])
    assert c.get('/eos/lmp/fleet').status_code==409
    c,cur=client(BusinessScope('workspace',read_projects=('read',),write_projects=('write',)),[])
    assert c.put('/eos/lmp/fleet/LMP140',json={}).status_code==403
    assert c.post('/eos/lmp/fleet/apply',json={}).status_code==403
    assert cur.statements==[]


def test_discovered_fleet_preserves_unmapped_and_drops_ditto():
    c,cur=client(BusinessScope('workspace',read_projects=('read',)),[[mapping()],[{'equipment_id':'ABI-09'},{'equipment_id':'LMP 140'},{'equipment_id':'”'}]])
    result=c.get('/eos/lmp/fleet').json()
    assert result['can_manage'] is False
    assert [r['call_sign'] for r in result['fleet']]==['ABI09','LMP140']
    assert result['fleet'][1]['revision']==0 and result['fleet'][1]['equipment_rate_id']==''
    assert all(args==('workspace',) for _,args in cur.statements)


def test_report_excludes_staging_until_explicitly_imported():
    doc=draft(raw());doc['rows'].append(copy.deepcopy(doc['rows'][0]));doc['rows'][1]['imported']=True
    pages=[{'id':'p','page_number':1,'filename':'source.pdf','revision':1,'document':doc}]
    c,_=client(BusinessScope('workspace',admin=True),[pages,[]])
    result=c.get('/eos/lmp/report').json()
    assert len(result['rows'])==1 and result['rows'][0]['imported'] is True
    assert result['rows'][0]['row_number']==2


def test_mapping_stale_revision_cannot_overwrite(monkeypatch):
    import lmp_fleet
    monkeypatch.setattr(lmp_fleet,'current_auth_user',lambda r:SimpleNamespace(canonical_id='actor',user_id='actor'))
    c,cur=client(BusinessScope('workspace',admin=True),[{**mapping(),'history':[]}])
    result=c.put('/eos/lmp/fleet/ABI09',json={**mapping(),'revision':1})
    assert result.status_code==409 and len(cur.statements)==1


def test_staged_rows_do_not_block_imported_cost_or_change_source_row_number():
    doc=priced();doc['rows'].append(copy.deepcopy(doc['rows'][0]));doc['rows'][1]['imported']=True
    result=summary([{'id':'p','document':doc}],imported_only=True)
    assert result['cost']=='595.50' and result['rows'][0]['row_number']==2


def test_admin_mapping_create_normalizes_and_requires_current_revision(monkeypatch):
    import lmp_fleet
    monkeypatch.setattr(lmp_fleet,'current_auth_user',lambda r:SimpleNamespace(canonical_id='actor',user_id='actor'))
    expected={**mapping(),'revision':1}
    c,cur=client(BusinessScope('workspace',admin=True),[None,expected])
    result=c.put('/eos/lmp/fleet/abi-09',json={**mapping(),'revision':0})
    assert result.status_code==200 and result.json()['item']['call_sign']=='ABI09'
    assert cur.statements[1][1][:2]==('workspace','ABI09')
    assert 'ON CONFLICT DO NOTHING' in cur.statements[1][0]


def test_apply_has_audit_and_preserves_imported_review_quantities(monkeypatch):
    import json
    import lmp_fleet
    monkeypatch.setattr(lmp_fleet,'current_auth_user',lambda r:SimpleNamespace(canonical_id='actor',user_id='actor'))
    doc=draft(raw());doc['rows'][0]['imported']=True
    page={'id':'p','document':doc,'revision':3,'history':[]}
    c,cur=client(BusinessScope('workspace',admin=True),[[mapping()],[page],None])
    result=c.post('/eos/lmp/fleet/apply',json={})
    assert result.json()=={'pages_updated':1,'rows_updated':1}
    sql,args=cur.statements[2];saved=json.loads(args[0]);audit=json.loads(args[1])
    assert saved['rows'][0]['imported'] is True and saved['rows'][0]['reviewed'] is False
    assert saved['rows'][0]['equipment_quantity'] is None and saved['cost']=='0.00'
    assert audit[0]['document']==doc and audit[0]['revision']==3 and audit[0]['action']=='fleet.apply'


@pytest.mark.parametrize('stored_imported',[False,True])
def test_page_save_cannot_change_imported_state(monkeypatch,stored_imported):
    import json
    import lmp_api
    monkeypatch.setattr(lmp_api,'current_auth_user',lambda r:SimpleNamespace(canonical_id='actor',user_id='actor'))
    doc=draft(raw());doc['rows'][0]['imported']=stored_imported
    proposed=copy.deepcopy(doc);proposed['rows'][0]['imported']=not stored_imported
    pid='00000000-0000-0000-0000-000000000001'
    page={'id':pid,'document':doc,'revision':3,'history':[],'state':'ready'}
    c,cur=client(BusinessScope('workspace',admin=True),[page,None])
    result=c.put('/eos/lmp/pages/'+pid,json={'revision':3,'document':proposed})
    assert result.status_code==200
    assert result.json()['document']['rows'][0]['imported'] is stored_imported
    assert json.loads(cur.statements[-1][1][0])['rows'][0]['imported'] is stored_imported

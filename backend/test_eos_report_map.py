from types import SimpleNamespace

import pytest

from app_access import can_access
from eos_report_map import report_locations

WORKSPACE = 'current-workspace'
CONTRACTOR = 'DEPCO Drilling'
SITE = 'Ironbark No.1'


def activity(hole, project='Ironbark', pad=''):
    return dict(project=project, program='Exploration', hole_num=hole, site_name=pad)


def plan(hole, **extra):
    return dict(dict(id=1, project='Ironbark', program='Exploration', site_name=SITE, hole_id=hole,
                     easting=619580.914, northing=7594067.434), **extra)


def header(hole, **fields):
    return dict(import_id='i', source_project='IRONBARK', source_row=2, borehole=hole,
                version='1', site_name=SITE, columns=[], fields=fields)


def locations(activities, headers=(), plans=(), registers=(), edits=()):
    responses = iter([activities, headers, plans, registers, edits])

    class Cursor:
        def execute(self, sql, params):
            assert 'workspace_id=%s' in sql and params[0] == WORKSPACE
            assert 'set_config' not in sql and sql.lstrip().startswith('SELECT')
            if 'FROM activities' in sql or 'FROM boreholes' in sql:
                assert params[1] == CONTRACTOR and 'contractor' in sql

        def fetchall(self):
            return list(next(responses))

    return report_locations(Cursor(), WORKSPACE, CONTRACTOR)


def test_scoped_exact_holes_preserve_suffixes_and_use_original_plan_projection():
    rows = locations([activity(' ib672C '), activity('IB672'), activity('IB672C', 'Carborough Downs')],
                     plans=[plan('IB672C'), plan('IB673')])
    assert len(rows)==1
    assert rows[0] == dict(workspace_id=WORKSPACE, contractor=CONTRACTOR, project='IRONBARK',
        program='EXPLORATION', hole_num='IB672C', site=SITE, source='Plan',
        lat=pytest.approx(-21.751339,abs=0.0001), lng=pytest.approx(148.15754,abs=0.0001))


def test_unique_pad_only_and_named_holes_stay_distinct():
    plans = [plan('26-011', site_id='26-011')]
    used = [activity('IB672C', pad='IB-26-011')]
    assert locations(used, plans=plans)[0]['hole_num']=='IB672C'
    assert not locations(used+[activity('IB672',pad='26-011')], plans=plans)
    hs = [header('IB672C', SiteId='IB-26-011', Easting=619580, Northing=7594067)]
    assert locations([activity('26-011')], hs, plans)[0]['source']=='1Point'
    assert not locations([activity('26-011')], hs+[header('IB672', SiteId='26-011')], plans)


def test_coordinate_corrections_removal_and_invalid_grids():
    a = [activity('IB672C')]
    common = dict(site_name=SITE,borehole='IB672C',revision=1,basis=[])
    edit = dict(common,column_name='Easting',value=620000)
    assert locations(a,plans=[plan('IB672C')],edits=[edit])[0]['source']=='DrillOps edit'
    assert not locations(a,plans=[plan('IB672C')],edits=[dict(common,column_name='__removed__',value=True)])
    assert not locations(a,[header('IB672C', Easting=620000, Northing=7594067, GeodeticDatum='unknown')])
    assert not locations(a,[header('IB672C', Easting=620000, Northing=7594067, UtmZone=54)])
    assert not locations(a,plans=[plan('IB672C', northing=0)])
    assert not locations(a,[header('IB672C', Easting=620000)],plans=[plan('IB672C')])
    actual = header('IB672C', Easting=620000, Northing=7594067, GeodeticDatum='GDA94', UtmZone=55)
    assert locations(a,[actual],plans=[plan('IB672C')])[0]['source']=='1Point'


def test_explicit_site_and_saved_position_or_master_register():
    p=plan('X',site_name='Broadlea',project='Mixed',easting=None,northing=None,lat=-21.8,lng=148.2)
    assert locations([activity('X','Mixed')],plans=[p])[0]['site']=='Broadlea'
    assert not locations([activity('X','Elsewhere')],plans=[p])
    r=dict(id=1,kind='boreholes',hole_id='IB672C',project='Ironbark',fields=dict(Easting=620000,Northing=7594067))
    assert locations([activity('IB672C')],registers=[r])[0]['source']=='Master register'


def test_report_map_is_read_only_for_eos():
    user = SimpleNamespace(owner=False, apps=['eos'])
    assert can_access(user,'/eos/report-map','GET')
    assert not can_access(user,'/eos/report-map','POST')
    assert not can_access(SimpleNamespace(owner=False,apps=['account']),'/eos/report-map','GET')

import unittest
from datetime import date
from qaqc_dashboard import Report, day, library_report, campaign_report, cored_hole

SOURCE = {'kind':'library','name':'Test site','filename':'Test.xlsx'}
TODAY = date(2026,12,3)


class DashboardTests(unittest.TestCase):
    def test_core_evidence_and_zero_core_population(self):
        for fields,sheets in [({'BoreholeType':' pc '},{}),({'CorePhotos':'True'},{}),
                              ({},{'Drilling':[{'CoreSize':'61'}]}),({},{'Drilling':[{'RecovLength':0.1}]}),
                              ({},{'Drilling':[{'RunPhoto':'photo.jpg'}]}),({},{'RMU & Defects':[{}]})]:
            self.assertTrue(cored_hole(fields,sheets))
        for value in (None,'',0,'0',-1,'NaN','Infinity',True):
            self.assertFalse(cored_hole({'BoreholeType':'OC'},{'Drilling':[{'CoreSize':value,'RecovLength':value}]}))
        h=dict(source_project='A',borehole='H1C',version='1',fields={'BoreholeType':'OC'})
        data=library_report([h],[],SOURCE)
        for m in data['metrics']:
            if m['id'] in ('pointload','geotech','photos'):
                self.assertEqual(m['total'],0)
                self.assertIsNone(m['percent'])

    def test_dates_are_calendar_dates_and_unknown_is_not_zero(self):
        self.assertEqual(day('03/12/2026'), TODAY)
        self.assertIsNone(day('31/02/2026'))
        r = Report('period','2026-11-01','2026-12-03',TODAY)
        r.add('x',1,'X',[(True,None),(False,None),(None,None)],'holes')
        self.assertEqual(r.metrics[0]['counts']['unknown'],3)
        self.assertIsNone(r.metrics[0]['percent'])

    def test_boundaries_and_prior_completion(self):
        r = Report('period','2026-11-01','2026-11-30',TODAY)
        self.assertEqual(r.state((True,date(2026,11,1))),'complete')
        self.assertEqual(r.state((True,date(2026,11,30))),'complete')
        self.assertEqual(r.state((True,date(2026,10,31))),'earlier')
        self.assertEqual(r.state((True,date(2026,12,1))),'incomplete')
        self.assertEqual(r.state((True,date(2424,7,3))),'unknown')

    def test_latest_and_asof_do_not_conflate_undated_status(self):
        self.assertEqual(Report('latest',today=TODAY).state((False,None)),'incomplete')
        self.assertEqual(Report('latest',today=TODAY).state((True,None)),'complete')
        self.assertEqual(Report('asof',end='2026-12-03',today=TODAY).state((True,None)),'unknown')
        with self.assertRaises(ValueError): Report('period','2026-12-03','2026-11-01',TODAY)
        with self.assertRaises(ValueError): Report('asof',end='2424-01-01',today=TODAY)

    def test_no_records_is_not_a_zero_percent(self):
        r=Report();r.add('x',1,'X',[],'holes')
        self.assertEqual(r.metrics[0]['total'],0);self.assertIsNone(r.metrics[0]['percent'])

    def test_library_duplicates_blank_codes_and_missing_matches(self):
        h=dict(source_project='A',borehole='H1',version='1',fields={'CompleteDate':'01/11/2026','CorePhotos':True})
        def record(sheet,no,purpose='',**fields):
            return {**h,'sheet':sheet,'source_row':1,'fields':dict(SampleNo=no,SamplePurpose=purpose,**fields)}
        rows=[record('Lithology','S1','GT'),record('Lithology','S1','GT'),record('Sample Dispatch','S1','GT'),record('Lithology','S2','MD'),record('Sample Dispatch','S3','GT',DispatchDate='31/02/2026')]
        data=library_report([h],rows,SOURCE)
        self.assertEqual(len(data['metrics']),27)
        coverage={v['purpose']:v for v in data['coverage']}
        self.assertEqual(coverage['GT']['samples'],2)
        self.assertEqual(coverage['GT']['counts']['complete'],1)
        self.assertEqual(coverage['GT']['counts']['unknown'],1)
        self.assertEqual(coverage['MD']['counts']['unknown'],1)
        self.assertEqual(next(m for m in data['metrics'] if m['id']=='corrected')['counts']['unknown'],1)
        self.assertTrue(all(m['total']==0 for m in data['metrics'] if m['page']==3))
        for m in data['metrics']: self.assertEqual(sum(m['counts'].values()),m['total'])

    def test_campaign_year_na_and_duplicate_planner_holes(self):
        records=[dict(kind='samples',year='2026',fields={'Geotech Report Received date UCS':'03/11/2026','Geotech Report Received date Triaxial':'N/A'},metrics={'batches':[{'category':'Geotech','status':'Results received','sent_on':'02/11/2026'}]}),
          dict(kind='samples',year='2025',fields={},metrics={'batches':[{'category':'Geotech','status':'Collected'}]})]
        holes=[{'hole_id':'H1','status':'Complete'},{'hole_id':'H1','status':'Complete'},{'hole_id':'H2','status':'Cancelled'}]
        data=campaign_report(holes,records,{'year':2026},{'kind':'campaign'},'latest')
        m={r['id']:r for r in data['metrics']}
        self.assertEqual(m['drilled']['total'],1);self.assertEqual(m['drilled']['counts']['complete'],1)
        self.assertEqual(m['Geotech-1']['total'],1);self.assertEqual(m['Geotech-1']['counts']['complete'],1)
        self.assertEqual(m['Geotech-2']['total'],0)
        self.assertIn('1 historical',data['notes'][0])

    def test_partial_results_never_approved_and_undated_receipt_is_unknown_in_period(self):
        records=[dict(kind='samples',year='2026',fields={},metrics={'batches':[{'category':'FI','status':'Partial results','sent_on':'2026-11-01'}]})]
        data=campaign_report([],records,{'year':2026},{},'latest')
        m={r['id']:r for r in data['metrics']}
        self.assertEqual(m['FI-1']['counts']['incomplete'],1)
        self.assertEqual(m['FI-2']['counts']['unknown'],1)
        data=campaign_report([],records,{'year':2026},{},'period','2026-11-01','2026-12-03')
        self.assertEqual(next(m for m in data['metrics'] if m['id']=='FI-1')['counts']['unknown'],1)

    def test_exact_hole_year_matching_and_actual_register_fields(self):
        rows=[dict(kind='boreholes',hole_id='H1',year=2026,fields={'Cement Status':'Borehole cemented to surface','Rehab Date':'02/11/2026'}),
              dict(kind='boreholes',hole_id='H2',year=2025,fields={'Cemented':'Yes'}),
              dict(kind='samples',year=2026,fields={'Geotech Report Received date UCS (Uniaxial) & SLAKE':'03/11/2026'},metrics={'batches':[{'category':'Geotech','status':'Dispatched'}]}),
              dict(kind='gas',year=2026,metrics={'maximum':0,'weighted_average':0})]
        holes=[dict(hole_id='H1',status='Complete'),dict(hole_id='H2',status='Planned')]
        data=campaign_report(holes,rows,{'year':2026},{},'latest')
        m={r['id']:r for r in data['metrics']}
        self.assertEqual(m['cemented']['counts']['complete'],1)
        self.assertEqual(m['cemented']['counts']['unknown'],1)
        self.assertEqual(m['rehabbed']['counts']['complete'],1)
        self.assertEqual(m['Geotech-1']['counts']['complete'],1)
        self.assertEqual(m['Gas-2']['counts']['complete'],1)
        dated=campaign_report(holes,rows,{'year':2026},{},'period','2026-11-01','2026-12-03')
        dm={r['id']:r for r in dated['metrics']}
        self.assertEqual(dm['Gas-2']['counts']['unknown'],1)
        self.assertEqual(dm['cemented']['counts']['unknown'],2)
        self.assertEqual(dm['rehabbed']['counts']['complete'],1)


if __name__=='__main__': unittest.main()

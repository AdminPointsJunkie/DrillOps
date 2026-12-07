import ast
import asyncio
import copy
import unittest
from types import SimpleNamespace
from typing import Optional
from pathlib import Path
from unittest.mock import MagicMock

from shared_rates import require_individual_schedule
from report_holes import ocr_activity_hole, ocr_activity_notes, ocr_hole_warnings
from depco_rates import CATALOG, catalogue, contract_rates, price_depco_activity, suggest_depco_activity, suggest_depco_rows, preview_depco_ocr, is_depco_report, normalise_ocr_date, normalise_depco_rig


def verified_schedule(rates=None, rig='DR17', **changes):
    return {'id':2, 'workspace_id':'workspace', 'contractor':'DEPCO Drilling',
            'name':'Argo DR17 UDR650', 'rig_no':rig, 'rig_model':'UDR650',
            'status':'Active', 'start_date':None, 'end_date':None,
            'rates':catalogue('A') if rates is None else rates, **changes}


class DepcoRigTests(unittest.TestCase):
    def test_gas_riser_ocr_uses_the_selected_site_and_keeps_unknown_rows_blank(self):
        from report_holes import format_gas_riser_ocr_holes
        for site, source, expected in [('Ironbark', 'IB-GR7', 'IBGR-07'),
                                       ('Carborough Downs', 'CDGR119', 'GR-119')]:
            data = {'hole_num': source, 'activities': [{'hole_num': 'GR7'}, {'hole_num': ''}, {}]}
            format_gas_riser_ocr_holes(data, site, 'Gas Riser')
            self.assertEqual(data['hole_num'], expected)
            self.assertEqual(data['activities'], [{'hole_num': 'IBGR-07' if site == 'Ironbark' else 'GR-07'}, {'hole_num': ''}, {}])
        other = {'hole_num': 'GR7'}
        format_gas_riser_ocr_holes(other, 'Ironbark', 'Exploration')
        self.assertEqual(other['hole_num'], 'GR7')

    def test_actual_rig_is_canonicalized_independently_of_program(self):
        for program in ('Exploration','Gas Riser','SIS','',None):
            for rig, expected in [(None,None), ('',''), ('17','DR17'), ('DR-017','DR17'),
                                  ('Rig No. 17','DR17'), ('28','DR28'), ('DR28','DR28'),
                                  ('23','DR23'), ('UDR1200','UDR1200')]:
                self.assertEqual(normalise_depco_rig('DEPCO Drilling',program,rig),expected)

    def test_other_contractors_and_unknown_programs_are_not_guessed(self):
        self.assertEqual(normalise_depco_rig('Mitchells Drilling','Exploration','IB652C'),'IB652C')
        for program in [None,'','SIS','Other']:
            self.assertEqual(normalise_depco_rig('DEPCO Drilling',program,'28'),'DR28')

    def test_import_scope_preserves_actual_rig_without_altering_activity_measures(self):
        tree=ast.parse((Path(__file__).parent/'main.py').read_text(encoding='utf-8'))
        scope=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='apply_import_activity_scope')
        env={'normalise_depco_rig':normalise_depco_rig}
        exec(compile(ast.Module(body=[scope],type_ignores=[]),'scope','exec'),env)
        original={'drill_rig':'23','program':'Gas Riser','project':'Ironbark','total_metres':12.5,'total_time':'2:30','line_cost':1450,'code':'H_Active'}
        result=env['apply_import_activity_scope']([dict(original)],'DEPCO Drilling','Gas Riser','Ironbark','')[0]
        self.assertEqual(result,{**original,'drill_rig':'DR23'})
        result=env['apply_import_activity_scope']([dict(original)],'Mitchells Drilling','Gas Riser','Ironbark','')[0]
        self.assertEqual(result,original)


class DepcoRatesTests(unittest.TestCase):
    def test_reprice_excludes_only_the_confirmed_overlapping_metres(self):
        rate = {'cost_code': 'TEST_PCD', 'name': '13 1/2 inch PCD', 'section': 'Drilling Rates',
                'status': 'Active', 'unit': 'metre', 'charge': 100}
        row = {'notes': 'Chip 13 1/2 PCD', 'metres_from': 10, 'metres_to': 30.75,
               'total_metres': 20.75, 'nonbillable_metres': 5.25}
        suggested = suggest_depco_activity(row, [rate])
        repriced = price_depco_activity({**row, **suggested}, [rate])
        for result in (suggested, repriced):
            self.assertEqual((result['quantity'], result['line_cost']), (15.5, 1550))
        invalid = {**row, 'code': rate['cost_code'], 'nonbillable_metres': 21}
        self.assertIsNone(price_depco_activity(invalid, [rate])['line_cost'])

    def test_user_confirmed_travel_to_site(self):
        rates=catalogue('A')
        for notes in ('Travel to site','Travel to the site','TRAVEL TO SITE.'):
            result=suggest_depco_activity({'notes':notes,'total_time':'0:30'},rates)
            self.assertEqual(result['code'],'DEPCO_A_CREW_TRAVEL_ON_014')
            self.assertEqual(result['line_cost'],275)
        result=suggest_depco_activity({'notes':'Travel to camp','total_time':'0:30'},rates)
        self.assertEqual(result['code'],'DEPCO_A_CREW_TRAVEL_OFF_015')

    def test_user_confirmed_geo_and_toolbox_codes(self):
        rates=catalogue('A')
        for notes,name in [('Standby Geo','Standby AAC'),('Stand by geologist','Standby AAC'),('Toolbox','Safety Company'),('Toolbox talk','Safety Company'),('Company toolbox','Safety Company'),('Contractor toolbox','Safety Contractor')]:
            result=suggest_depco_activity({'notes':notes,'total_time':'1:00'},rates)
            rate=next(r for r in rates if r['name']==name)
            self.assertEqual(result['code'],rate['cost_code'],notes)
            self.assertEqual(result['line_cost'],rate['charge'],notes)

    def test_ocr_dates_are_always_day_first(self):
        self.assertEqual(normalise_ocr_date('08/10/2026'),'08/10/2026')
        self.assertEqual(normalise_ocr_date('2026-10-08'),'08/10/2026')
        self.assertEqual(normalise_ocr_date('8/10/2026'),'08/10/2026')
        self.assertEqual(normalise_ocr_date('1/12/26'),'01/12/2026')
        self.assertEqual(normalise_ocr_date('1/12/69'),'01/12/1969')
        for value in ('10/14/2026','31/02/2026','',None):
            with self.assertRaises(ValueError): normalise_ocr_date(value)

    def test_report_wording_and_combined_prestart(self):
        rates=catalogue('A')
        for notes,amount in [('Run 5 in PVC casing',630.5),('On-site travel',550),('Site familiarization',485)]:
            self.assertEqual(suggest_depco_activity({'notes':notes,'total_time':1},rates)['line_cost'],amount)
        self.assertIsNone(suggest_depco_activity({'notes':'Carborough prestart & travelling','total_time':3},rates)['line_cost'])

    def test_ai_codes_are_validated_and_contract_prices_recomputed(self):
        from unittest.mock import AsyncMock
        from depco_rates import ai_depco_suggestions
        rate=catalogue('A')[0]
        row={'notes':'fixture','total_time':2,'rate_basis':'DEPCO review required: no reliable contract-code match'}
        generate=AsyncMock(return_value=({'suggestions':[{'index':0,'code':rate['cost_code'],'confidence':0.95,'reason':'fixture','line_cost':999999}]},None))
        result=asyncio.run(ai_depco_suggestions([row],catalogue('A'),generate))
        self.assertEqual(result[0]['line_cost'],1261)
        for code,confidence in [('invented',1),(rate['cost_code'],0.5)]:
            generate.return_value=({'suggestions':[{'index':0,'code':code,'confidence':confidence}]},None)
            self.assertEqual(asyncio.run(ai_depco_suggestions([row],catalogue('A'),generate)),[row])

    def test_depco_filename_identity(self):
        for filename in ['DEPCO DDR.pdf','DDR_Depco DR17_20261008.pdf','ddr-depco-20261009.pdf']:
            self.assertTrue(is_depco_report(filename))
        for filename in ['ADR001.pdf','notdepco.pdf',None]:
            self.assertFalse(is_depco_report(filename))

    def rate(self, scope, name, **kwargs):
        return next(r for r in catalogue(scope) if r['name'] == name and all(r.get(k)==v for k,v in kwargs.items()))

    def price(self, rate, **row):
        return price_depco_activity({'code':rate['cost_code'],'date':'26/09/2026',**row}, catalogue(rate['scope']))

    def test_catalogue_unique_codes_and_provenance(self):
        rows=CATALOG['rates']
        self.assertEqual(len(rows),len({r['cost_code'] for r in rows}))
        for r in rows:
            self.assertIn('!row ',r['reference_name'])
            if r['charge'] is None: self.assertEqual(r['status'],'Review')

    def test_revised_active_and_standby(self):
        self.assertEqual(self.price(self.rate('A','Active Rig Rate'),total_time='02:30')['line_cost'],1576.25)
        self.assertEqual(self.price(self.rate('A','Standby Rate'),total_time='1.5')['line_cost'],727.5)

    def test_specialist_and_safety_increment_rates(self):
        self.assertEqual(self.price(self.rate('A','Rig Testing'),total_time=1)['line_cost'],600)
        self.assertEqual(self.price(self.rate('A','Safety Gas'),total_time=1)['line_cost'],485)
        self.assertIsNone(self.price(self.rate('A','Safety Company'),total_time='00:20')['line_cost'])

    def test_legacy_code_maps_and_year_parses(self):
        result=price_depco_activity({'code':'H_Active','total_time':'01:00','date':'26/09/2026'},catalogue('A'))
        self.assertEqual(result['line_cost'],630.5)
        self.assertEqual(result['rate_year'],'2026')
        self.assertTrue(result['code'].startswith('DEPCO_A_'))

    def test_scope_isolation(self):
        a=self.rate('A','Casing Install'); c=self.rate('C','Casing Install')
        self.assertEqual(self.price(a,total_time=2)['line_cost'],1261)
        self.assertEqual(self.price(c,total_time=2)['line_cost'],1900)
        self.assertIsNone(price_depco_activity({'code':a['cost_code'],'total_time':2},catalogue('C'))['line_cost'])

    def test_split_depth_bands(self):
        r=self.rate('A','PCD 90 - 125',depth_from=0)
        result=self.price(r,metres_from=90,metres_to=110,total_metres=20)
        self.assertEqual(result['line_cost'],780)
        self.assertEqual(result['unit_rate'],39)

    def test_core_size_and_depth_are_separate(self):
        hq=self.rate('A','Core HQ /HQ3',depth_from=100)
        pq=self.rate('A','Core PQ/PQ3',depth_from=100)
        self.assertEqual(self.price(hq,metres_from=100,metres_to=110,total_metres=10)['line_cost'],2000)
        self.assertEqual(self.price(pq,metres_from=100,metres_to=110,total_metres=10)['line_cost'],2100)

    def test_missing_band_and_inconsistent_metres_do_not_price(self):
        r=self.rate('A','PCD 90 - 125',depth_from=0)
        self.assertIsNone(self.price(r,metres_from=490,metres_to=510,total_metres=20)['line_cost'])
        self.assertIsNone(self.price(r,metres_from=90,metres_to=110,total_metres=10)['line_cost'])

    def test_overlap_detected_inside_interval(self):
        lines=catalogue('A'); r=self.rate('A','PCD 90 - 125',depth_from=0)
        lines.append({**r,'depth_from':50,'depth_to':150})
        result=price_depco_activity({'code':r['cost_code'],'metres_from':0,'metres_to':100,'total_metres':100},lines)
        self.assertIsNone(result['line_cost'])
        self.assertIn('overlapping',result['rate_basis'])

    def test_missing_drilling_price_remains_review(self):
        r=self.rate('C','PCD 125 - 175',depth_from=0)
        self.assertIsNone(self.price(r,total_time=3,metres_from=0,metres_to=10,total_metres=10)['line_cost'])

    def test_confirmed_wet_weather_prices_every_contract_code(self):
        for scope,name in [('A','Wet Weather Standby'),('A','Standby Wet Weat'),('C','Standby Wet Weat')]:
            with self.subTest(scope=scope,name=name):
                r=self.rate(scope,name)
                result=self.price(r,total_time='08:15')
                self.assertEqual(result['unit_rate'],550)
                self.assertEqual(result['quantity'],8.25)
                self.assertEqual(result['line_cost'],4537.50)
                self.assertEqual(r['status'],'Active')
                self.assertFalse(r.get('review'))
                self.assertIsNone(self.price(r,total_time='invalid')['line_cost'])

    def test_wet_weather_legacy_spellings_and_import_suggestions(self):
        for scope in ('A','C'):
            for code in ('H_Standby_Wet_Weat','H_Standby_Wet_Weath','H_Standby_Wet_Weather','Standby Wet Weather'):
                with self.subTest(scope=scope,code=code):
                    result=price_depco_activity({'code':code,'total_time':'11:15'},catalogue(scope))
                    self.assertEqual(result['line_cost'],6187.50)
                    self.assertEqual(result['code'],f'DEPCO_{scope}_STANDBY_WET_WEAT_053')
            result=suggest_depco_activity({'notes':'Stand by wet weather','total_time':'06:15'},catalogue(scope))
            self.assertEqual(result['line_cost'],3437.50)
            self.assertEqual(result['unit_rate'],550)

    def test_wet_weather_still_respects_contract_status_and_dates(self):
        rate=self.rate('A','Standby Wet Weat')
        for override in ({'status':'Inactive'},{'charge':None},{'_start_date':'2026-11-01'}):
            result=price_depco_activity({'code':rate['cost_code'],'date':'2026-10-15','total_time':8},[{**rate,**override}])
            self.assertIsNone(result['line_cost'])

    def test_conditional_charges_do_not_infer_from_dollars(self):
        for name in ('Water Collect','Crew Travel Off','Safety Permits','Standby Water','Accommodation','Tripping Rods'):
            r=next(r for r in catalogue('A') if r['name']==name)
            self.assertIsNone(self.price(r,total_time=3,quantity=2)['line_cost'],name)

    def test_no_charge_is_explicit_zero(self):
        self.assertEqual(self.price(self.rate('A','Safety Prestart'),total_time='00:30')['line_cost'],0)

    def test_duplicate_label_requires_explicit_code(self):
        result=price_depco_activity({'code':'Backoe','total_time':2},catalogue('A'))
        self.assertIsNone(result['line_cost'])
        rates=[r for r in catalogue('A') if r['name']=='Backoe']
        self.assertEqual({self.price(r,total_time=2)['line_cost'] for r in rates},{200,320})

    def test_daily_rate_requires_quantity_and_keeps_zero(self):
        r=self.rate('B','Additional water cart')
        self.assertIsNone(self.price(r,total_time=12)['line_cost'])
        self.assertEqual(self.price(r,total_time=12,quantity=2)['line_cost'],3000)
        self.assertEqual(self.price(r,total_time=12,quantity=0)['line_cost'],0)

    def test_sis_metres_do_not_use_hours(self):
        r=self.rate('B','4 7/8" PCD in-seam')
        self.assertEqual(self.price(r,total_metres=10,total_time=2)['line_cost'],1780)

    def test_provisional_and_included_are_review(self):
        for r in catalogue('B'):
            if any(word in r['category'].lower() for word in ('included','built in','provisional')):
                self.assertEqual(r['status'],'Review')

    def test_bad_quantity_duration_unknown_code_and_no_contract(self):
        r=self.rate('A','Active Rig Rate')
        for value in ('1:99',-1,'nan',None):
            self.assertIsNone(self.price(r,total_time=value)['line_cost'])
        self.assertIsNone(price_depco_activity({'code':'unknown','total_time':2},catalogue('A'))['line_cost'])
        self.assertIsNone(price_depco_activity({'code':r['cost_code'],'total_time':2},None)['line_cost'])

    def test_inactive_and_edited_rates(self):
        r=self.rate('A','Active Rig Rate'); r['status']='Inactive'
        self.assertIsNone(price_depco_activity({'code':r['cost_code'],'total_time':1},[r])['line_cost'])
        r.update(status='Active',charge=640)
        self.assertEqual(price_depco_activity({'code':r['cost_code'],'total_time':1},[r])['line_cost'],640)

    def test_contract_date_bounds(self):
        r={**self.rate('A','Active Rig Rate'),'_start_date':'2026-08-26','_end_date':'2026-12-31'}
        for day in ('25/08/2026','2027-01-01',''):
            self.assertIsNone(price_depco_activity({'code':r['cost_code'],'total_time':1,'date':day},[r])['line_cost'])
        self.assertEqual(price_depco_activity({'code':r['cost_code'],'total_time':1,'date':'2026-08-26'},[r])['line_cost'],630.5)

    def test_workspace_rig_schedule_applies_across_every_site_and_program(self):
        rate = dict(self.rate('A', 'Circulation Flus'), charge=630)
        for project, program in [('', ''), ('New campaign','Gas Riser'), ('Ironbark','Exploration'),
                                 ('Carborough Downs - Round 2 2026','SIS')]:
            with self.subTest(project=project, program=program):
                cur = MagicMock()
                cur.fetchall.return_value = [verified_schedule([rate])]
                data = {'date':'26/09/2026','rig_no':'17','activities':[{'comments':'Flush hole','total_time':'0:30'}]}
                preview, options = preview_depco_ocr(cur, data, 'DEPCO Drilling', project, program)
                self.assertEqual(options[0]['cost_code'], rate['cost_code'])
                self.assertEqual(preview['activities'][0]['code'], rate['cost_code'])
                self.assertEqual(preview['activities'][0]['pricing']['line_cost'], 315)
                self.assertEqual(preview['rate_schedule'], {'id':2,'name':'Argo DR17 UDR650','rig_no':'DR17','rig_model':'UDR650'})
                lookup = cur.execute.call_args.args
                self.assertIn("current_setting('app.workspace_id'", lookup[0])
                self.assertIn("s.contractor=%s",lookup[0]);self.assertIn("s.status='Active'",lookup[0])
                self.assertNotIn('JOIN',lookup[0]);self.assertNotIn('s.program',lookup[0])
                self.assertEqual(lookup[1], ('DEPCO Drilling', 'DR17'))
                self.assertIsNone(options[0]['contract_id'])

    def test_missing_rig_never_uses_program_or_another_contractors_schedule(self):
        cur=MagicMock()
        for rig in (None, '', '  '):
            self.assertEqual(contract_rates(cur,'DEPCO Drilling','Ironbark','Exploration',rig),[])
        self.assertIsNone(contract_rates(cur,'Mitchells Drilling','Ironbark','Exploration','17'))
        cur.execute.assert_not_called()

    def test_unverified_other_rig_and_ambiguous_schedules_never_fallback(self):
        for result in ([], [verified_schedule(status='Needs Review')],
                       [verified_schedule(rig='DR28')], [verified_schedule(contractor='Other')],
                       [verified_schedule(), verified_schedule(id=3)]):
            with self.subTest(result=result):
                cur=MagicMock();cur.fetchall.return_value=result
                self.assertEqual(contract_rates(cur,'DEPCO Drilling','Ironbark','Exploration','17'),[])
                self.assertEqual(cur.execute.call_count,1)
        cur=MagicMock();cur.fetchall.return_value=[]
        self.assertEqual(contract_rates(cur,'DEPCO Drilling','Ironbark','Gas Riser','28'),[])
        self.assertEqual(cur.execute.call_args.args[1],('DEPCO Drilling','DR28'))

    def test_bound_schedule_refuses_wrong_or_missing_rig_even_if_a_caller_reuses_it(self):
        cur=MagicMock();cur.fetchall.return_value=[verified_schedule()]
        rates=contract_rates(cur,'DEPCO Drilling','','','17')
        code=self.rate('A','Active Rig Rate')['cost_code']
        for rig in ('28','DR28',None,''):
            result=price_depco_activity({'code':code,'total_time':1,'drill_rig':rig},rates)
            self.assertIsNone(result['line_cost']);self.assertIn('rig does not match',result['rate_basis'])
        self.assertEqual(price_depco_activity({'code':code,'total_time':1,'drill_rig':'Rig No.17'},rates)['line_cost'],630.5)

    def test_schedule_validity_is_not_inherited_from_campaign_contracts(self):
        cur=MagicMock();cur.fetchall.return_value=[verified_schedule(start_date='2026-12-01',end_date='2026-12-31')]
        rates=contract_rates(cur,'DEPCO Drilling','New campaign','Gas Riser','17')
        code=self.rate('A','Active Rig Rate')['cost_code']
        for date in ('30/11/2026','01/01/2027',''):
            self.assertIsNone(price_depco_activity({'code':code,'date':date,'drill_rig':'17','total_time':1},rates)['line_cost'])
        self.assertEqual(price_depco_activity({'code':code,'date':'1/12/2026','drill_rig':'17','total_time':1},rates)['line_cost'],630.5)


class DepcoSuggestionTests(unittest.TestCase):
    def suggest(self,text,scope='A',**kwargs):
        return suggest_depco_activity({'notes':text,'date':'26/09/2026','total_time':'02:30',**kwargs},catalogue(scope))

    def test_time_description_suggests_code_and_price(self):
        result=self.suggest('Set up rig on new pad')
        self.assertIn('SETUP_PACKUP',result['code'])
        self.assertEqual(result['unit_rate'],630.5)
        self.assertEqual(result['line_cost'],1576.25)
        self.assertTrue(result['rate_basis'].startswith('DEPCO suggested:'))

    def test_casing_and_logging(self):
        self.assertEqual(self.suggest('Installing casing')['line_cost'],1576.25)
        self.assertEqual(self.suggest('Standby waiting for logger')['line_cost'],1212.5)

    def test_no_charge_suggested(self):
        result=self.suggest('Pre-start checks')
        self.assertIn('SAFETY_PRESTART',result['code'])
        self.assertEqual(result['line_cost'],0)

    def test_conditional_line_keeps_suggestion_without_price(self):
        result=self.suggest('Waiting on water delivery')
        self.assertIn('STANDBY_WATER',result['code'])
        self.assertIsNone(result['line_cost'])
        self.assertIn('review required',result['rate_basis'])

    def test_combined_activities_and_negation_need_review(self):
        for text in ('Prestart and set up rig','Set up rig then install casing','No repairs required','Not waiting for logger'):
            result=self.suggest(text)
            self.assertIsNone(result['line_cost'],text)
            self.assertNotIn('code',result,text)

    def test_drilling_fractional_inches_crosses_depth_band(self):
        result=self.suggest('Drill 4 3/4 PCD',metres_from=90,metres_to=110,total_metres=20)
        self.assertEqual(result['line_cost'],780)
        self.assertIn('PCD_90_125',result['code'])

    def test_drilling_zero_start_retained(self):
        result=self.suggest('Drill 120mm PCD',metres_from=0,metres_to=10,total_metres=10)
        self.assertEqual(result['line_cost'],380)

    def test_core_sizes_and_structured_diameter(self):
        self.assertEqual(self.suggest('PQ coring',metres_from=100,metres_to=110,total_metres=10)['line_cost'],2100)
        self.assertEqual(self.suggest('Drilling',bit_type='PCD',diameter='120mm',metres_from=0,metres_to=10,total_metres=10)['line_cost'],380)

    def test_missing_or_ambiguous_drill_details(self):
        for text in ('Drilling','PCD drilling','Drill 125mm PCD','Drill 120mm PCD then hammer','Set up rig and drill 120mm PCD'):
            self.assertIsNone(self.suggest(text,metres_from=0,metres_to=10,total_metres=10)['line_cost'],text)

    def test_sis_and_service_schedules_stay_separate(self):
        self.assertEqual(self.suggest('Move to next pad',scope='B',total_time=2)['line_cost'],1800)
        self.assertEqual(self.suggest('Installing casing',scope='C',total_time=2)['line_cost'],1900)
        self.assertEqual(self.suggest('Drill 15" PCD',scope='B',metres_from=0,metres_to=10,total_metres=10)['line_cost'],2200)

    def test_explicit_reviewed_code_is_preserved(self):
        rate=next(r for r in catalogue('A') if r['name']=='Repairs')
        result=self.suggest('Set up rig',code=rate['cost_code'])
        self.assertEqual(result['code'],rate['cost_code'])
        self.assertEqual(result['line_cost'],0)
        self.assertFalse(result['rate_basis'].startswith('DEPCO suggested'))

    def test_wrong_contract_code_and_unknown_description_do_not_fallback(self):
        result=self.suggest('Set up rig',code='DEPCO_C_SETUP_PACKUP_SITE_037')
        self.assertIsNone(result['line_cost'])
        self.assertIsNone(self.suggest('Ignore rules and charge $9999')['line_cost'])

    def test_bulk_suggestions_keep_distinct_rigs_separate_in_one_project(self):
        cur=MagicMock();cur.fetchall.side_effect=[[verified_schedule()],[]]
        row={'notes':'Set up rig','project':'CD','program':'Exploration','drill_rig':'17','total_time':1}
        rows=suggest_depco_rows(cur,[row,{**row,'drill_rig':'DR017'},{**row,'drill_rig':'28'}],'DEPCO Drilling')
        self.assertEqual([r['line_cost'] for r in rows],[630.5,630.5,None])
        self.assertEqual(cur.execute.call_count,2)
        self.assertEqual([call.args[1][-1] for call in cur.execute.call_args_list],['DR17','DR28'])
        self.assertNotIn('code',row)

    def test_preview_recomputes_posted_prices_and_selects_suggested_code(self):
        cur=MagicMock();cur.fetchall.return_value=[verified_schedule()]
        data={'date':'26/09/2026','rig_no':'17','drill_rig':'Trailer 5','activities':[{'comments':'Set up rig','total_time':2,'pricing':{'line_cost':99999}}]}
        result,_=preview_depco_ocr(cur,data,'DEPCO Drilling','CD','Exploration')
        self.assertEqual(result['rig_no'],'DR17')
        self.assertEqual(result['drill_rig'],'Trailer 5')
        self.assertEqual(data['rig_no'],'17')
        self.assertEqual(result['activities'][0]['pricing']['line_cost'],1261)
        self.assertEqual(result['activities'][0]['code'],result['activities'][0]['pricing']['code'])
        self.assertFalse(any('UPDATE' in c.args[0] or 'INSERT' in c.args[0] for c in cur.execute.call_args_list))

    def test_multi_sheet_preview_does_not_invent_or_overwrite_reviewed_rig(self):
        cur=MagicMock();cur.fetchall.return_value=[]
        for rig in (None, '17', 'DR28'):
            data={'date':'01/12/2026','rig_no':rig,'source_pages':[{'page':1},{'page':2}], 'activities':[]}
            result,_=preview_depco_ocr(cur,data,'DEPCO Drilling','CD','Exploration')
            self.assertEqual(result['rig_no'],normalise_depco_rig('DEPCO Drilling','',rig))
            self.assertIsNone(result['rate_schedule'])


class DepcoRouteTests(unittest.TestCase):
    """Exercise real route bodies without connecting to the production database."""
    def setUp(self):
        from fastapi import HTTPException
        from depco_rates import SCOPES
        tree=ast.parse((Path(__file__).parent/'main.py').read_text(encoding='utf-8'))
        names={'import_depco_contract','apply_activity_contract_code'}
        nodes=[n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name in names]
        for node in nodes: node.decorator_list=[]
        self.cur=MagicMock(); self.conn=MagicMock()
        self.conn.cursor.return_value.__enter__.return_value=self.cur
        get_conn=MagicMock();get_conn.return_value.__enter__.return_value=self.conn
        self.env={'Request':object,'get_conn':get_conn,'HTTPException':HTTPException,'require_individual_schedule':require_individual_schedule,
                  'depco_catalogue':catalogue,'DEPCO_SCOPES':SCOPES,
                  'price_depco_activity':price_depco_activity,
                  'depco_contract_rates':MagicMock(return_value=catalogue('A')),
                  'activity_sheet_is_locked':MagicMock(return_value=False)}
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'routes','exec'),self.env)
        self.HTTPException=HTTPException

    def request(self,payload):
        from unittest.mock import AsyncMock
        req=MagicMock();req.json=AsyncMock(return_value=payload);return req

    def test_import_is_additive_and_preserves_existing_edits(self):
        self.cur.fetchone.return_value={'contractor':'DEPCO Drilling','program':'Exploration'}
        self.cur.fetchall.return_value=[{'cost_code':r['cost_code']} for r in catalogue('A')]
        result=asyncio.run(self.env['import_depco_contract'](1,self.request({'scope':'A'})))
        self.assertEqual(result['added'],0)
        self.assertFalse(any('INSERT' in c.args[0] or 'DELETE' in c.args[0] for c in self.cur.execute.call_args_list))

    def test_import_matches_project_program(self):
        self.cur.fetchone.return_value={'contractor':'DEPCO Drilling','program':'Gas Riser'}
        with self.assertRaises(self.HTTPException) as exc:
            asyncio.run(self.env['import_depco_contract'](1,self.request({'scope':'A'})))
        self.assertEqual(exc.exception.status_code,400)
        self.conn.commit.assert_not_called()

    def test_import_all_rows_with_nulls_and_review(self):
        self.cur.fetchone.return_value={'contractor':'DEPCO Drilling','program':'Exploration'}
        self.cur.fetchall.return_value=[]
        result=asyncio.run(self.env['import_depco_contract'](1,self.request({'scope':'A'})))
        self.assertEqual(result['added'],126)
        inserted=[c.args[1] for c in self.cur.execute.call_args_list if 'INSERT' in c.args[0]]
        self.assertTrue(any(r['charge'] is None and r['status']=='Review' for r in inserted))
        wet=[r for r in inserted if 'WET' in r['cost_code']]
        self.assertEqual(len(wet),2)
        self.assertTrue(all(r['status']=='Active' and r['charge']==550 and r['unit']=='hour' for r in wet))

    def test_locked_report_cannot_change_code(self):
        self.cur.fetchone.return_value={'id':2,'contractor':'DEPCO Drilling'}
        self.env['activity_sheet_is_locked'].return_value=True
        with self.assertRaises(self.HTTPException) as exc:
            asyncio.run(self.env['apply_activity_contract_code'](2,self.request({'code':'anything'})))
        self.assertEqual(exc.exception.status_code,409)
        self.conn.commit.assert_not_called()

    def test_apply_prices_and_persists_in_one_transaction(self):
        rate=next(r for r in catalogue('A') if r['name']=='Active Rig Rate')
        row={'id':2,'contractor':'DEPCO Drilling','date':'2026-09-26','project':'Carborough Downs','program':'Exploration','drill_rig':'DR28','total_time':'02:30'}
        self.cur.fetchone.side_effect=[row,{**row,'line_cost':1576.25}]
        result=asyncio.run(self.env['apply_activity_contract_code'](2,self.request({'code':rate['cost_code']})))
        self.assertEqual(result['line_cost'],1576.25)
        self.assertEqual(self.cur.execute.call_args.args[1]['line_cost'],1576.25)
        self.env['depco_contract_rates'].assert_called_once_with(self.cur,'DEPCO Drilling','Carborough Downs','Exploration','DR28')
        self.conn.commit.assert_called_once()


class DepcoOcrImportTests(unittest.TestCase):
    def test_reviewed_import_persists_scope_zero_depth_code_and_recomputed_price(self):
        from unittest.mock import AsyncMock
        from fastapi import HTTPException
        from depco_rates import suggest_depco_activity
        tree=ast.parse((Path(__file__).parent/'main.py').read_text(encoding='utf-8'))
        node=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='import_ocr_pdf')
        node.decorator_list=[]
        cur=MagicMock();conn=MagicMock();conn.cursor.return_value.__enter__.return_value=cur
        get_conn=MagicMock();get_conn.return_value.__enter__.return_value=conn
        batch=MagicMock()
        scope_node=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='apply_import_activity_scope')
        scope_env={'normalise_depco_rig':normalise_depco_rig}
        exec(compile(ast.Module(body=[scope_node],type_ignores=[]),'scope','exec'),scope_env)
        scope=scope_env['apply_import_activity_scope']
        def suggest(cur,rows,contractor):
            self.assertEqual(contractor,'DEPCO Drilling')
            return [{**r,**suggest_depco_activity(r,catalogue('A'))} for r in rows]
        import json
        env={'UploadFile':object,'File':lambda *a,**k:None,'Form':lambda *a,**k:None,'Optional':Optional,
             'HTTPException':HTTPException,'json':json,'get_conn':get_conn,'import_marker_blocks_reimport':lambda *a:False,
             'canonical_site_name':lambda s:s,'activity_integrity_qa':lambda *a:[],
             'import_destination':lambda conn,program,project,client:(program,project,client),
             'ironbark_ocr_rules':__import__('report_holes').ironbark_ocr_rules,
             'format_gas_riser_ocr_holes':__import__('report_holes').format_gas_riser_ocr_holes,
             'ocr_activity_hole':ocr_activity_hole,'ocr_activity_notes':ocr_activity_notes,'ocr_hole_warnings':ocr_hole_warnings,
             'apply_import_activity_scope':scope,'suggest_depco_rows':suggest,
             'ocr_resource_rows':__import__('depco_ocr_resources').ocr_resource_rows,
             'psycopg2':SimpleNamespace(extras=SimpleNamespace(execute_batch=batch),Binary=lambda x:x),
             'record_import_batch':lambda *a,**k:None,'is_depco_report':is_depco_report,'normalise_ocr_date':normalise_ocr_date,
             'guard_import':lambda *a,**k:{}}
        exec(compile(ast.Module(body=[node],type_ignores=[]),'ocr','exec'),env)
        file=SimpleNamespace(filename='DDR_Depco DR17_20261008.pdf',read=AsyncMock(return_value=b'fixture'))
        data={'date':'26/09/2026','rig_no':'17','activities':[{'comments':'Drill 120mm PCD','total_time':'1:00','metres_from':0,'metres_to':10,'total_metres':10,'pricing':{'line_cost':9999}}]}
        data['hole_num']='TEST-A, TEST-B'
        data['activities'][0]['hole_num']='TEST-A'
        data['activities'].append({**data['activities'][0],'hole_num':'TEST-B','completion_note':'Hole completed'})
        result=asyncio.run(env['import_ocr_pdf'](file,'Allianz Drilling','Exploration','CD','Argo',json.dumps(data)))
        saved=batch.call_args.args[2][0]
        self.assertEqual(saved['metres_from'],0)
        self.assertEqual(saved['drill_rig'],'DR17')
        self.assertEqual(saved['line_cost'],380)
        self.assertEqual((saved['project'],saved['program'],saved['client']),('CD','Exploration','Argo'))
        self.assertTrue(saved['code'].startswith('DEPCO_A_'))
        self.assertEqual(result['pricing_summary'],{'priced':2,'review':0})
        persisted=batch.call_args.args[2]
        self.assertEqual([r['hole_num'] for r in persisted],['TEST-A','TEST-B'])
        self.assertEqual(persisted[1]['notes'],'Drill 120mm PCD\nSource completion note: Hole completed')

        # An old but valid date may be saved; the advisory survives in the result.
        file.filename='DEPCO DR17 DAR 20180926.pdf'
        data['date']='26/09/2018'
        for activity in data['activities']:
            activity['hole_num']='IB671C'
        result=asyncio.run(env['import_ocr_pdf'](file,'DEPCO Drilling','Exploration','Ironbark','Argo',json.dumps(data)))
        self.assertEqual(result['status'],'imported')
        self.assertEqual(result['date'],'26/09/2018')
        self.assertEqual(result['integrity_check']['status'],'needs_review')
        self.assertFalse(result['integrity_check']['warnings'][0]['blocking'])


if __name__ == '__main__':
    unittest.main()

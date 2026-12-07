import unittest
from depco_ocr_pages import merge_ocr_pages
from depco_ocr_resources import ocr_resource_rows


def sheet(**changes):
    return dict(date='30/11/2026',rig_no='17',shift='Day',log_number='101797',
                start_time='05:30',finish_time='17:30',hole_num='IB676C',
                activities=[{'comments':'Cement hole','time_from':'10:00','time_to':'13:00','total_time':'3:00'}],**changes)


class ResourceTests(unittest.TestCase):
    def test_repeated_crew_headers_import_one_shift_per_person_and_other_page_materials(self):
        first=sheet(driller='D. Neil',offsider1='B. Wilson')
        second=sheet(driller='D. Neil',offsider1='B. Wilson',offsider2='M. Valler',
                     consumables=[{'consumable':'Cement','quantity':2.5,'unit':'m3','notes':'#C19053'}])
        data=merge_ocr_pages([first,second])
        crew,materials=ocr_resource_rows(data,'report.pdf','DEPCO Drilling','Ironbark')
        self.assertEqual(len(crew),3)
        self.assertEqual([r['hours'] for r in crew],['12']*3)
        self.assertEqual(data['crew'][0]['source_pages'],[1,2])
        self.assertEqual(materials[0]['hole_num'],'IB676C')
        self.assertIn('PDF page 2',materials[0]['type'])

    def test_all_roles_blank_hours_and_explicit_removal_survive_review(self):
        data=sheet(crew=[{'name':'A','role':'Offsider 3','hours':''},{'name':'B','role':'Cementer','hours':'0'},
                         {'name':'C','role':'Geo','hours':'1:30'},{'name':'D','role':'Supervisor','hours':'2'}])
        crew,_=ocr_resource_rows(data,'report.pdf','DEPCO Drilling','Ironbark')
        self.assertEqual([r['hours'] for r in crew],['','0','1.5','2'])
        data.update(crew=[],driller='Do not restore removed person')
        self.assertEqual(ocr_resource_rows(data,'report.pdf','DEPCO Drilling','Ironbark')[0],[])

    def test_overnight_shift_does_not_add_travel_again(self):
        data=sheet(driller='A',travel_hours='2')
        data.update(start_time='5:30pm',finish_time='5:30am',shift='Night')
        self.assertEqual(merge_ocr_pages([data])['crew'][0]['hours'],'12')

    def test_conflicting_hours_need_review_and_do_not_double_count(self):
        data=merge_ocr_pages([sheet(crew=[{'name':'A','role':'Driller','hours':10}]),
                              sheet(crew=[{'name':'A','role':'Driller','hours':12}])])
        self.assertEqual(len(data['crew']),1)
        self.assertIsNone(data['crew'][0]['hours'])
        self.assertTrue(any('hours differ' in w['issue'] for w in data['page_warnings']))

    def test_unknown_material_values_are_retained_without_prices_or_guessed_hole(self):
        data=sheet(consumables=[{'consumable':'Casing','quantity':None,'unit':None,'hole_num':None,'notes':'Size unclear'}])
        _,materials=ocr_resource_rows(data,'report.pdf','DEPCO Drilling','Ironbark')
        self.assertEqual((materials[0]['quantity'],materials[0]['unit'],materials[0]['hole_num']),('','',''))
        self.assertIsNone(materials[0]['unit_price']);self.assertIsNone(materials[0]['line_cost'])

    def test_repeated_material_evidence_is_flagged_without_silent_deduplication(self):
        page=sheet(consumables=[{'consumable':'Cement','quantity':2.5,'unit':'m3','notes':'#C19053'}])
        data=merge_ocr_pages([page,page])
        self.assertEqual(len(data['consumables']),2)
        self.assertTrue(any('consumable repeats' in w['issue'] for w in data['page_warnings']))


if __name__=='__main__':unittest.main()

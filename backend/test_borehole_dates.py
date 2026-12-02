from datetime import date, datetime
import pytest
from fastapi import HTTPException
from borehole_dates import normalise_date, normalise_date_fields
from borehole_grid import converted, grid_query
from borehole_library_parser import read_workbook


@pytest.mark.parametrize('value,expected',[
    ('2026-12-02','02/12/2026'),('2/1/2026','02/01/2026'),
    ('2024-02-29T23:00:00-10:00','29/02/2024'),
    (datetime(2026,1,2,15,30),'02/01/2026'),(date(1996,10,5),'05/10/1996'),
    (None,None),('','')])
def test_date_conversion_without_day_month_swap_or_timezone_shift(value,expected):
    assert normalise_date(value)==expected
    assert converted(value,None,'StartDate')==expected if value!='' else converted(value,None,'StartDate') is None


@pytest.mark.parametrize('value',['31/02/2026','29/02/2025','12/31/2026','1/2/26','not a date',46200])
def test_bad_dates_rejected_on_edit_and_paste(value):
    with pytest.raises(HTTPException):converted(value,None,'DrillDate')
    assert normalise_date_fields({'DrillDate':value})['DrillDate']==value


def test_import_native_and_text_dates(tmp_path):
    import openpyxl
    book=openpyxl.Workbook();sheet=book.active;sheet.title='Borehole Header'
    sheet.append(['Project','Borehole','Borehole Version','StartDate','CompleteDate','SurveyDate','Comments'])
    sheet.append(['P','H',1,datetime(2026,1,2),'2026-12-02','3/4/2026','2026-12-02'])
    path=tmp_path/'dates.xlsx';book.save(path);rows=[]
    read_workbook(path,lambda sheet,batch:rows.extend(batch))
    assert rows[0][2]['StartDate']=='02/01/2026'
    assert rows[0][2]['CompleteDate']=='02/12/2026'
    assert rows[0][2]['SurveyDate']=='03/04/2026'
    assert rows[0][2]['Comments']=='2026-12-02'
    _,_,_,order,args=grid_query([],'Borehole Header',['StartDate'],{},'','StartDate','asc')
    assert "split_part" in order and args==['StartDate']*5

"""Operational activity codes, deliberately independent of SOR billing classes."""
import re
from decimal import Decimal


ACTIVITY_CODES = [
    {'code':'SAFE','label':'Safety / meetings','category':'safety'},
    {'code':'PRESTART','label':'Pre-start checks','category':'safety'},
    {'code':'TRAVEL','label':'Travel between sites','category':'travel'},
    {'code':'ACTIVE','label':'Other active work','category':'productive'},
    {'code':'EXCAVATE','label':'Excavation / sump construction','category':'productive'},
    {'code':'WATER','label':'Water delivery / supply','category':'productive'},
    {'code':'WATER_LOAD','label':'Water loading / refill','category':'productive'},
    {'code':'DUST','label':'Dust suppression','category':'productive'},
    {'code':'VAC','label':'Vacuum / sump cleaning','category':'productive'},
    {'code':'REHAB','label':'Rehabilitation','category':'productive'},
    {'code':'MOB','label':'Mobilisation / demobilisation','category':'travel'},
    {'code':'MAINT','label':'Servicing / maintenance','category':'support'},
    {'code':'STANDBY','label':'Standby / waiting','category':'standby'},
    {'code':'DELAY','label':'Delays / breakdowns','category':'delay'},
    {'code':'BREAK','label':'Meal / rest break','category':'break'},
    {'code':'ADMIN','label':'Administration / sign-in','category':'support'},
    {'code':'SUPPORT','label':'Other support','category':'support'},
]
BY_CODE = {item['code']: item for item in ACTIVITY_CODES}
UNCLASSIFIED = {'code':'','label':'Unclassified','category':'unclassified'}
TIME_BASIS = ('Reviewed, dated activity intervals only. Missing operators, missing or '
              'unreviewed times, and overlapping intervals for the same operator or equipment '
              'are excluded. These are recorded activity hours, not billable quantities or utilisation.')

# Suggestions only: deliberately recognise short, single-purpose descriptions. A reviewer
# must select a code. The extraction and original task text are never changed.
_PHRASES = {
    'SAFE': r'safety(?: meeting)?|toolbox(?: meeting| talk)?|safety briefing',
    'PRESTART': r'pre[ -]?start(?: checks?)?',
    'TRAVEL': r'travel(?:ling)?|drive|driving',
    'EXCAVATE': r'excavat(?:e|ed|ing|ion)|construct(?:ing)? sumps?',
    'WATER': r'water (?:delivery|supply)|deliver(?:ing)? water|supply(?:ing)? water',
    'WATER_LOAD': r'water loading|load(?:ing)? water|refill(?:ing)?|fill(?:ing)? (?:water )?(?:truck|tank)',
    'DUST': r'dust suppression|suppress(?:ing)? dust',
    'VAC': r'vacuum(?:ing)?|vac(?:cing)?|sump cleaning|clean(?:ing)? sumps?',
    'REHAB': r'rehab(?:ilitation|ilitat(?:e|ing|ed))?',
    'MOB': r'(?:de)?mobilis(?:e|ing|ation)',
    'MAINT': r'maintenance|servic(?:e|ing)|refuel(?:ling)?|fuel(?:ling)?',
    'STANDBY': r'stand[ -]?by|waiting',
    'DELAY': r'delay(?:ed|s)?|breakdown|repair(?:s|ing)?',
    'BREAK': r'(?:meal|rest|lunch|smoko) break|lunch|smoko',
    'ADMIN': r'admin(?:istration)?|sign[ -]?in|paperwork',
}
_PATTERNS = {code: re.compile(r'\b(?:'+phrase+r')\b', re.I) for code,phrase in _PHRASES.items()}
_MIXED_OR_UNCERTAIN = re.compile(
    r'[,;+&/()\n]|\b(?:and|then|plus|also|not|no|planned|planning|tomorrow|unable|possibly|maybe)\b|\?', re.I)


def resource_key(value,equipment=False):
    """Match identities for duplicate checks without rewriting the source transcription."""
    value=' '.join((value or '').strip().casefold().split())
    if not value or value in {'ditto','same','n/a','na','unknown','?','〃'} or not any(char.isalnum() for char in value):
        return ''
    return re.sub(r'[\s-]+','',value) if equipment else value


def suggestion(task):
    """Return an optional hint, never an assignment or a pricing decision."""
    text=task.strip()
    if not text or _MIXED_OR_UNCERTAIN.search(text): return ''
    matches={code: pattern.search(text) for code,pattern in _PATTERNS.items()}
    matches={code: match for code,match in matches.items() if match}
    if len(matches)!=1: return ''
    code,match=next(iter(matches.items()))
    if match.start()!=0: return ''
    tail=text[match.end():].strip(' .:-')
    # Short safety/break labels are unambiguous; a longer unexplained suffix is not.
    if code in {'SAFE','PRESTART','BREAK'} and tail: return ''
    return code


def activity_fields(value,task):
    if not isinstance(value,str): raise ValueError('Invalid activity_code')
    code=value.strip().upper()
    if code and code not in BY_CODE: raise ValueError('Invalid activity code selection')
    item=BY_CODE.get(code,UNCLASSIFIED)
    suggested=suggestion(task) if not code else ''
    return {'activity_code':code,'activity_label':item['label'],'activity_category':item['category'],
            'suggested_activity_code':suggested,
            'activity_suggestion_reason':('Suggested from the task description; confirm against the source.' if suggested else '')}


def activity_summary(rows,period_key=None):
    """Keep unresolved quantities visible and sum only server-confirmed time/cost fields."""
    groups={}
    for row in rows:
        code=row['activity_code']; period=period_key(row) if period_key else None
        item=groups.setdefault((period or '',code),{
            **BY_CODE.get(code,UNCLASSIFIED),'activities':0,'interval_hours':Decimal(0),
            'unknown_duration_rows':0,'reviewed_cost':Decimal(0),'unresolved_rows':0,
            **({'period':period} if period_key else {})})
        item['activities']+=1
        if row['activity_hours'] is None: item['unknown_duration_rows']+=1
        else: item['interval_hours']+=Decimal(row['activity_hours'])
        if row['cost'] is None: item['unresolved_rows']+=1
        else: item['reviewed_cost']+=Decimal(row['cost'])
    return [{**item,'interval_hours':str(item['interval_hours']),
             'reviewed_cost':str(item['reviewed_cost'].quantize(Decimal('.01')))}
            for _,item in sorted(groups.items())]

"""Shared collar and QAQC categories; explicit saved choices take priority."""
import re

CATEGORIES = ('Exploration', 'Gas Riser', 'SIS', 'Service Hole', 'Other')


def hole_category(hole, items):
    text=' '.join(str(s['fields'].get(c) or '') for s in items for c in ('Type','Purpose'))
    if re.match(r'^(?:SIS|SV[ _-]*\d)', hole.strip(), re.I): return 'SIS'
    if re.search(r'\bSIS(?:\d|\b)|surface[ -]*to[ -]*in[ -]*seam',hole+' '+text,re.I): return 'SIS'
    if re.match(r'^(?:(?:IB|CD)[ -]?)?GR[ -]?\d',hole) or re.search(r'\briser\b',text,re.I): return 'Gas Riser'
    if re.match(r'^(?:IB|CD)?-?SV\d',hole) or re.search(r'tube bundle|compressed air|emulsion|rocsil|inertisation|raw water|fibre optic|consolidation|high voltage',text,re.I):
        return 'Service Hole'
    if re.match(r'^(IB|CD|EF)[ -]?\d',hole) or re.search(r'\b(core|cored|chip|PC|FC|OC|exploration)\b',text,re.I): return 'Exploration'
    return 'Other'



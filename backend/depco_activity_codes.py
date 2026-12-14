"""Activity-level codes derived from approved DEPCO rig source rates.

The source schedule remains the single authority for prices, dates and conditions.
These codes record what happened; they do not introduce additional charges.
"""

# suffix, display name, existing matcher activity. Keep code identifiers stable.
ACTIVE_ACTIVITIES = [
    ('SITE_MOVE', 'Site move', 'Mob Demob site to site'),
    ('SETUP_PACKUP', 'Setup / pack-up', 'Setup Packup Site'),
    ('SURFACE_SETUP', 'Surface setup', 'Surface Setup'),
    ('TRIPPING_RODS', 'Tripping rods', 'Tripping Rods'),
    ('CASING_INSTALL', 'Casing installation', 'Casing Install'),
    ('CASING_RETRIEVAL', 'Casing retrieval', 'Casing Retrieval'),
    ('CHANGE_DRILL_METHOD', 'Change drilling method', 'Cange Drill Mtd'),
    ('REAMING', 'Reaming', 'Reaming'),
    ('CLEANOUTS', 'Hole cleanout', 'Cleanouts'),
    ('FLUSHING', 'Flushing / circulation', 'Circulation Flus'),
    ('LOST_CIRCULATION', 'Regain lost circulation', 'Circulation Lost'),
    ('MUD_MIXING', 'Mud / fluid mixing', 'Mud Mixing'),
    ('FISHING', 'Fishing / equipment recovery', 'Fising Equipment'),
    ('CEMENTING', 'Rig cementing / grouting', 'Rig Cementing'),
    ('CEMENT_TOPUP', 'Cement top-up', 'Cementing Top Up'),
    ('RIG_TESTING', 'Rig testing', 'Rig Testing'),
    ('WATER_COLLECT', 'Water collection', 'Water Collect'),
    ('WATER_FLOW_MEASURE', 'Water flow measurement', 'Water Flow Measure'),
    ('INSPECTIONS', 'Inspections — rig and crew', 'Inspections'),
    ('SAFETY_PERMITS', 'Safety permits — Principal required', 'Safety Permits'),
    ('SAFETY_PRESTART', 'Pre-start — Principal required', 'Safety Prestart'),
    ('TRAINING', 'Training — authorised rig and crew', 'Training'),
]
STANDBY_ACTIVITIES = [
    ('STANDBY_CLIENT', 'Standby — client-directed delay', 'Standby AAC'),
    ('STANDBY_LOGGER', 'Standby — waiting for logger to arrive', 'Standby Logger'),
    ('STANDBY_LOGGER_VERTICALITY', 'Standby — Logger Verticality Check', 'Standby Logger Verticality Check'),
    ('STANDBY_LOGGING', 'Standby — logger end-of-hole (EOH) logging', 'Standby Logging'),
    ('STANDBY_WATER', 'Standby — waiting for water', 'Standby Water'),
    ('STANDBY_BLASTING', 'Standby — blasting', 'Standby Blasting'),
    ('STANDBY_CEMENT', 'Standby — cement setting', 'Standby Cement Set'),
    ('STANDBY_GROUT', 'Standby — grout setting', 'Standby Grout'),
    ('STANDBY_GROUTER', 'Standby — waiting for grouter', 'Standby Grouter'),
    ('STANDBY_GAS_MONITOR', 'Standby — gas monitoring', 'Standby NoGasMon'),
    ('STANDBY_SITE_INSPECTION', 'Standby — site inspection', 'Standby Site Insp'),
    ('STANDBY_WET_WEATHER', 'Standby — wet weather / access', 'Standby Wet Weat'),
    ('STANDBY_VAC_TRUCK', 'Standby — vacuum truck', 'Standby Vac'),
    ('STANDBY_SUMPS', 'Standby — sumps', 'Standby Sumps'),
    ('STANDBY_TESTING', 'Standby — testing', 'Standby Testing'),
    ('CEMENT_CART_WAIT', 'Waiting for cement cart', 'Cement Cart Wait'),
]
TRAVEL_ACTIVITIES = [
    ('CREW_TRAVEL_ON', 'Crew travel — to site / on lease', 'Crew Travel On'),
    ('CREW_TRAVEL_OFF', 'Crew travel — to camp / off lease', 'Crew Travel Off'),
]
ACTIVITY_GROUPS = {
    'ARGO_SOR_A_048': ACTIVE_ACTIVITIES,
    'ARGO_SOR_A_049': STANDBY_ACTIVITIES,
    'ARGO_SOR_A_051': TRAVEL_ACTIVITIES,
}


def expand_depco_activity_rates(rates, rig_no):
    """Return source rows plus specific activity choices, without mutating input."""
    result = [dict(rate) for rate in rates or []]
    if rig_no == 'DR17':
        code = 'DEPCO_DR17_STANDBY_LOGGER_VERTICALITY'
        parent = next((r for r in result if r.get('cost_code') == 'DEPCO_A_STANDBY_LOGGER_048'), None)
        if parent and not any(r.get('cost_code') == code for r in result):
            result.append({
                **parent, 'cost_code': code, 'name': 'Standby — Logger Verticality Check',
                'activity_aliases': ['Standby Logger Verticality Check'],
                'aliases': ['Standby Logger Verticality Check'],
                'source_cost_code': parent['cost_code'], 'source_rate_name': parent['name'],
                'conditions': 'Logger verticality check standby. Uses the approved logger standby rate; not an additional charge. '
                    + str(parent.get('conditions') or ''),
            })
        for rate in result:
            labels = {
                'DEPCO_A_STANDBY_LOGGER_048': ('Standby — waiting for logger to arrive', 'Standby Logger'),
                'DEPCO_A_STANDBY_LOGGING_049': ('Standby — logger end-of-hole (EOH) logging', 'Standby Logging'),
            }
            if rate.get('cost_code') in labels:
                rate['name'], alias = labels[rate['cost_code']]
                rate['activity_aliases'] = list(dict.fromkeys([*(rate.get('activity_aliases') or []), alias]))
        return result
    if rig_no != 'DR28':
        return result
    existing = {rate.get('cost_code') for rate in result}
    for parent in list(result):
        activities = ACTIVITY_GROUPS.get(parent.get('cost_code'))
        if not activities or parent.get('rig_no') != 'DR28':
            continue
        # Matching one activity must not also nominate the general parent rate.
        parent['activity_aliases'] = []
        for suffix, name, alias in activities:
            code = 'DEPCO_DR28_A_' + suffix
            if code in existing:
                continue
            result.append({
                **parent, 'cost_code': code, 'name': name,
                'section': 'Time Activities', 'activity_aliases': [alias],
                'source_cost_code': parent['cost_code'],
                'source_rate_name': parent['name'],
                'conditions': 'Activity: ' + name + '. Uses ' + parent['name']
                    + ' (' + parent['cost_code'] + '); this is an activity breakdown of that rate, not an additional charge. '
                    + str(parent.get('conditions') or ''),
            })
            existing.add(code)
    return result

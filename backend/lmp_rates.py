"""Versioned LMP schedule transcribed from the supplied SOR, Tables C1.1-C1.7.

Arithmetic is deterministic. OCR never chooses billable quantities or rates.
Minimums and mobilisation are disclosed separately, not silently invoiced.
"""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

VERSION = 'lmp-sor-supplied-2026-12-05'
RATES = []

def add(group, page, name, amount, minimum=0, basis='', unit='hr', demob=None):
    RATES.append(dict(id=f'LMP-{len(RATES)+1:03}', group=group, page=page,
                      name=name, rate=str(amount) if amount is not None else None,
                      unit=unit, minimum=minimum, minimum_basis=basis,
                      mobilisation='0.00' if demob is not None else None,
                      demobilisation=str(demob) if demob is not None else None))

for name, rate in [('Project manager',120),('Supervisor DS',110),('Supervisor DS/NS',115),
                   ('Leading Hand',95),('Labourer',85),('Multiskilled operator DS/NS',95),
                   ('Multiskilled operator DS',90)]:
    add('Labour',1,name,rate)
add('Plant',2,'LV hire — built into rates',0,unit='day',demob=0)
for name, rate, minimum, demob in [
    ('14ft Grader',95,100,1500),('16ft Grader',110,100,1500),('Dozer D6',120,100,1500),
    ('Dozer D8',145,200,5500),('Dozer D11',250,200,7500),('Excavator 5T',50,100,1500),
    ('Excavator 13T',65,100,1500),('Excavator 25T',85,100,1500),('Excavator 36T',95,100,1500),
    ('Excavator 50T',110,100,1500),('Excavator 85T',150,200,1500),('980 Loader',120,100,7500),
    ('990 Loader',140,0,7500),('WA900 Loader',250,200,7500),('Skid Steer with attachments',50,100,1500),
    ('Smooth Drum Roller',40,100,1500),('Padfoot Roller',40,100,1500),('Backhoe',65,100,1500),
    ('B Double Side Tipper',85,100,None),('Combo set',150,100,1500),('Vac Truck',145,100,1500),
    ('Body Tipper Truck',50,100,1500),('Potable Water Truck',60,100,1500),
    ('7,000L Service Cart',75,100,1500),('14,000L Service Cart',85,100,1500),
    ('Hydrovac Truck',75,100,1500),('Tractor and Slasher',50,0,1500)]:
    add('Plant',2,name,rate,minimum,'month' if minimum else '',demob=demob)
for name,rate,minimum,basis,demob in [
    ('Truck & Dog',75,4,'hire',1500),('Semi Tipper',65,4,'hire',1500),
    ('Road Train Side Tipper',90,4,'hire',1500),('Low Loader',150,4,'hire',1500),
    ('Float / Equipment Transport',150,4,'hire',1500),('Oversize Equipment Transport 120t',200,4,'hire',1500),
    ('30T Moxy',85,150,'month',2000),('45T Moxy',95,150,'month',3000)]:
    add('Haulage',3,name,rate,minimum,basis,demob=demob)
for name,rate in [('Body Water cart',50),('Semi Water cart',70),('Semi Water cart DS/NS',70),
                  ('Road Train Water Cart DS',75),('Triple Water Cart DS',85),
                  ('Road Train Water Cart DS/NS',75),('Triple Water Cart DS/NS',85)]:
    add('Dust suppression',3,name,rate,100,'month',demob=1500)
add('Dust suppression',4,'Standpipe pump',60,unit='day',demob=500)
add('Dust suppression',4,'Standpipe',35,unit='day',demob=500)
BY_ID = {r['id']: r for r in RATES}

def decimal(value, label, maximum=1000000):
    try:
        if isinstance(value, bool): raise ValueError()
        number = Decimal(str(value))
        if not number.is_finite() or number < 0 or number > maximum: raise ValueError()
        return number
    except (ValueError, InvalidOperation):
        raise ValueError(f'{label} must be a finite non-negative number up to {maximum}')

def charge(rate_id, quantity, group=None):
    rate = BY_ID.get(rate_id)
    if not rate or (group == 'Labour' and rate['group'] != 'Labour') or (group == 'Equipment' and rate['group'] == 'Labour'):
        raise ValueError('Select a valid schedule rate')
    qty = decimal(quantity, 'Quantity', 24)
    return str((qty * Decimal(rate['rate'])).quantize(Decimal('.01'), rounding=ROUND_HALF_UP))

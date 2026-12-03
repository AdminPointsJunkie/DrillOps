"""Mine sites are separate from campaign scope and individual drill-pad IDs."""
import re
from fastapi import HTTPException

SITES = ('New Burton', 'Broadlea', 'Ironbark No.1', 'Carborough Downs')
# Exact source names only: do not infer a mine from hole prefixes or fuzzy matches.
SITE_ALIASES = {
    'New Burton': ('newburton',),
    'Broadlea': ('broadlea',),
    'Ironbark No.1': ('ironbarkno1', 'ironbark'),
    'Carborough Downs': ('carboroughdowns', 'cdowns'),
}


def validate_site(value):
    if value is None or value == '':
        return None
    if not isinstance(value, str) or value not in SITES:
        raise HTTPException(400, 'Choose a listed site or Unassigned.')
    return value


def source_site(value):
    key = re.sub('[^a-z0-9]', '', str(value or '').lower())
    return next((site for site, aliases in SITE_ALIASES.items() if key in aliases), None)


def normalise_site_id(value, site=''):
    """Compare Ironbark's short pad labels without changing stored source values."""
    value = str(value if value is not None else '').strip().upper()
    if source_site(site) == 'Ironbark No.1' and re.fullmatch(r'\d{2}-\d{3}[A-Z]*', value):
        return 'IB-' + value
    return value


def is_ironbark_site_id(value, site=''):
    return bool(re.fullmatch(r'IB-\d{2}-\d{3}[A-Z]*', normalise_site_id(value, site)))


def library_site_filter(site):
    """Return a parameterized predicate; the caller retains import/campaign scope."""
    key = "REGEXP_REPLACE(LOWER(source_project), '[^a-z0-9]', '', 'g')"
    if site == 'unassigned':
        return key + ' <> ALL(%s)', ([a for aliases in SITE_ALIASES.values() for a in aliases],)
    validate_site(site)
    return key + ' = ANY(%s)', (list(SITE_ALIASES[site]),)

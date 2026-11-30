"""Regression for Company plan loading, multi-contractor evidence and retry."""
import json, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT/'docs')))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin='http://127.0.0.1:'+str(server.server_port)
bh=dict(contractor='Company',hole_id='N2S_GAS03',site_id='N2S_GAS03',project='Broadlea',program='Exploration',planned_year=2026,status='Complete',budget_total=112160,drilling_budget_total=44105,earthworks_budget_total=8429,geophysical_budget_total=3050,geological_support_budget_total=8800,misc_budget_total=47776,days_budgeted=5,eoh_depth=76.6,total_core=76.6)
base=dict(id=1,date='2026-11-17',hole_num='N2S_GAS03',site_name='N2S_GAS03',code='Drill_Core',total_metres=9,metres_from=72.44,metres_to=81.44,line_cost=1710,notes='End of hole',source_file='report.csv',time_from='07:00')
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 ctx=browser.new_context();page=ctx.new_page();errors=[];calls=[];pending=[];mode=['hold'];patches=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 ctx.add_init_script("localStorage.setItem('drillops_supabase_session',JSON.stringify({access_token:'test',expires_at:9999999999,user:{id:'u'}}));localStorage.setItem('drillops_business_scope',JSON.stringify({subject:'u',workspace_id:'w',project_id:'p',campaign_id:'c'}));")
 ctx.route('**/auth/unified-client.bundle.js*',lambda route:route.fulfill(content_type='text/javascript',body=''))
 ctx.route('https://www.googletagmanager.com/**',lambda route:route.abort())
 def api(route):
  req=route.request;url=urlparse(req.url);q=parse_qs(url.query);calls.append(url.path)
  assert req.headers.get('x-workspace-id')=='w'
  assert req.headers.get('x-campaign-id')=='c'
  assert req.headers.get('x-drillops-app')=='project'
  if req.method=='PATCH':patches.append(req.post_data_json);return route.fulfill(json={'status':'updated'})
  if url.path=='/boreholes':return route.fulfill(json=[bh])
  if url.path=='/contractors':return route.fulfill(json=[{'name':'Mitchells Drilling'},{'name':'DEPCO Drilling'}])
  if url.path=='/activities':
   if mode[0]=='hold':pending.append(route);return
   if mode[0]=='fail':return route.fulfill(status=503,json={'detail':'Unavailable'})
   name=q['contractor'][0];return route.fulfill(json=[dict(base,contractor=name,line_cost=1710 if name=='Mitchells Drilling' else 100,total_metres=9 if name=='Mitchells Drilling' else 0)])
  raise AssertionError(url.path)
 ctx.route('http://localhost:8000/**',api)
 page.goto(origin+'/borehole.html?contractor=Company&hole=N2S_GAS03&site=N2S_GAS03')
 page.wait_for_function("document.querySelector('#planned-details').textContent.includes('112,160.00')")
 assert page.locator('#save-status').is_enabled()
 assert 'Loading EOS activity' in page.locator('#load-status').inner_text()
 page.wait_for_timeout(300)
 assert len(pending)==4
 mode[0]='ok'
 for route in pending:
  name=parse_qs(urlparse(route.request.url).query)['contractor'][0]
  route.fulfill(json=[dict(base,contractor=name,line_cost=1710 if name=='Mitchells Drilling' else 100,total_metres=9 if name=='Mitchells Drilling' else 0)])
 page.wait_for_function("document.querySelector('#load-status').textContent.startsWith('Loaded 2')")
 assert calls.count('/boreholes')==1
 assert page.locator('#kpi-cost').inner_text()=='$1,810.00'
 assert page.locator('#kpi-metres').inner_text()=='9.00 m'
 assert page.locator('#activity-body tr').count()==2
 assert '47,776.00' in page.locator('#planned-details').inner_text()
 page.locator('#status-select').select_option('In Progress');page.locator('#save-status').click()
 page.wait_for_timeout(100);assert patches==[{'contractor':'Company','status':'In Progress'}]
 mode[0]='fail';page.reload()
 page.wait_for_function("document.querySelector('#load-status').textContent.includes('Some details could not load')")
 assert page.locator('#retry-load').is_visible()
 assert '112,160.00' in page.locator('#planned-details').inner_text()
 mode[0]='ok';page.locator('#retry-load').click()
 page.wait_for_function("document.querySelector('#load-status').textContent.startsWith('Loaded 2')")
 assert not page.locator('#retry-load').is_visible()
 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 page.goto(origin+'/borehole.html')
 page.wait_for_function("document.querySelector('#load-status').textContent.startsWith('No hole')")
 assert page.locator('#save-status').is_disabled()
 assert errors==[],errors
 browser.close()
server.shutdown()
print('PASS immediate plan, all contractors, deduplication, saved plan owner, scoped auth, partial failure/retry, mobile, missing identifier')

"""Local OAuth and Settings integration with mocked browser requests."""
import json,shutil
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright
catalog=json.load(open('preview/catalog.json'))
calls=[]
def route(r):
 req=r.request
 url=urlsplit(req.url)
 if url.hostname=='localhost':
  return r.fulfill(path=url.path[1:] or 'index.html')
 if url.hostname=='script.google.com':
  if req.method=='POST':
   body=json.loads(req.post_data)
   if body['action']=='playHistory':
    calls.append(body)
    return r.fulfill(json={'enabled':body['op']=='connect'})
   return r.fulfill(json={'ok':True})
  return r.fulfill(json=catalog)
 if url.hostname=='api.spotify.com':return r.fulfill(json={'items':[]})
 r.abort()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=shutil.which('chromium'))
 p=b.new_page()
 p.route('**/*',route)
 p.set_default_timeout(6000)
 p.goto('http://localhost/')
 p.evaluate("""for(const k of ['pin','sp_access','sp_refresh','sp_cid','sp_exp','sp_controls','sp_playlists'])
    localStorage.setItem('aj4_'+k,JSON.stringify(k==='sp_exp'?Date.now()+3600000:'test'))""")
 p.reload()
 p.click('#settingsBtn')
 with p.expect_request('https://accounts.spotify.com/authorize**') as auth:
  p.click('#historyConnect')
 query=parse_qs(urlsplit(auth.value.url).query)
 assert query['scope']==['user-read-recently-played']
 p.goto('http://localhost/?code=sample&state='+query['state'][0])
 p.wait_for_selector('#tonightGrid button')
 assert any(x['op']=='connect' and x['code']=='sample' and x['verifier'] for x in calls)
 assert p.evaluate('JSON.parse(localStorage.aj4_sp_refresh)')=='test'
 assert 'code=' not in p.url
 print('Separate read-only connection passed')

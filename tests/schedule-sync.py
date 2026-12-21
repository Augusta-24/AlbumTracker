import json
from playwright.sync_api import sync_playwright
d=json.load(open('preview/catalog.json'))
d['discover']=d['journey'][:5]
db={'revision':0,'plan':None}
errors=[]
def route(r):
 url=r.request.url.split('?')[0]
 if url.startswith('https://script.google.com'):
  if r.request.method=='POST':
   body=json.loads(r.request.post_data)
   if body['action']=='syncSchedule':
    if 'plan' in body:
     if db['revision']!=body['revision']:return r.fulfill(json={**db,'conflict':True})
     db.update(revision=db['revision']+1,plan=body['plan'])
     return r.fulfill(json=dict(revision=db['revision']))
    return r.fulfill(json=db)
   return r.fulfill(json={'ok':True})
  return r.fulfill(json=d['discover'] if 'action=discover' in r.request.url else d)
 if url=='http://localhost/':return r.fulfill(path='index.html')
 if url.startswith('http://localhost/assets/'):return r.fulfill(path=url[17:])
 r.abort()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 def device():
  p=b.new_page()
  p.on('pageerror',lambda e:(errors.append(e),print(e)))
  p.add_init_script('localStorage.aj4_pin=JSON.stringify("test")')
  p.route('**/*',route)
  p.set_default_timeout(6000)
  p.goto('http://localhost/')
  p.click('[data-page=diary]')
  p.wait_for_selector('#planDaily b')
  p.wait_for_timeout(500)
  return p
 def names(p):return p.locator('#planDaily b,.plan-row b').all_inner_texts()
 a=device()
 assert db['revision']==1,db['revision']
 a.click('[data-swap]')
 a.wait_for_timeout(400)
 c=device()
 assert names(a)==names(c)
 c.click('[data-swap]')
 c.wait_for_timeout(400)
 a.click('[data-swap]')
 a.wait_for_timeout(500)
 assert names(a)==names(c) and db['revision']==3
 c.click('#planSettings')
 c.select_option('[name=mix]','only')
 c.click('.plan-modal button:first-of-type')
 c.wait_for_timeout(500)
 a.reload()
 a.click('[data-page=diary]')
 a.wait_for_timeout(500)
 assert names(a)==names(c) and len(names(a))==5
 assert not errors
 print('two devices, swaps, conflicting revision, settings, reload passed')

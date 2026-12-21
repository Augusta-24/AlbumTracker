import json
from playwright.sync_api import sync_playwright
d=json.load(open('preview/catalog.json'))
d['discover']=d['journey'][:5]
db={'revision':0,'plan':None}
errors=[]
logged=[]
def route(r):
 url=r.request.url.split('?')[0]
 if url.startswith('https://script.google.com'):
  if r.request.method=='POST':
   body=json.loads(r.request.post_data)
   if body['action'] in ['logListen','updateListen']:logged.append(body)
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
  p.clock.set_fixed_time("2027-02-01T15:00:00Z")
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


 old=names(a)
 def day(n):
  a.clock.set_fixed_time('2027-02-%02dT15:00:00Z'%n)
  a.click('[data-page=listen]')
  a.click('[data-page=diary]')
  a.wait_for_timeout(450)
 a.click('#planPause')
 a.fill('input[name=days]','3')
 a.click('.plan-modal button:first-of-type')
 a.wait_for_timeout(400)
 assert a.is_visible('#planNotice [data-resume]')
 assert names(a)[0]==old[0]
 other=device()
 assert other.is_visible('#planNotice [data-resume]')
 other.click('#planNotice [data-resume]')
 other.wait_for_timeout(450)
 assert not other.is_visible('#planNotice [data-resume]')
 other.click('#planPause')
 other.fill('input[name=days]','3')
 other.click('.plan-modal button:first-of-type')
 other.wait_for_timeout(450)
 a.reload()
 a.click('[data-page=diary]')
 a.wait_for_timeout(500)
 day(2)
 assert a.is_visible('#planNotice [data-resume]')
 day(4)
 assert a.is_visible('#planPause') and not a.is_visible('#planNotice [data-rate]')
 day(5)
 assert a.is_visible('#planNotice [data-rate]')
 a.click('#planNotice [data-shift]')
 assert not a.is_visible('#planNotice [data-rate]') and names(a)[0]==old[0]
 a.wait_for_timeout(500)
 day(6)
 a.click('#planNotice [data-rate]')
 a.click('#rdSave')
 a.wait_for_timeout(750)
 assert logged and logged[0]['ts'].startswith('2027-02-05'),logged
 assert not a.is_visible('#planNotice [data-rate]') and names(a)[0]==old[1],names(a)
 assert not errors
 print('Snooze, automatic resume, shift and backdated rating passed')
 assert a.is_visible('.daily-score')
 db.update(revision=0,plan=None)
 d['discover']=[]
 p=device()
 p.set_viewport_size(dict(width=375,height=800))
 tile=p.locator('#tonightGrid .tonight-card').first
 assert tile.locator('.daily-icon').count()==1
 p.click('[data-rate-today]')
 p.click('#rdSave')
 p.wait_for_selector('.daily-score')
 assert tile.locator('.daily-icon').count()==0
 assert tile.locator('.pickScore').text_content()=='75'
 assert p.inner_text('.daily-score')=='75'
 assert 'Listened' not in p.inner_text('#planDaily')
 assert not errors
 print('Daily score and adding a rating passed')
 db.update(revision=0,plan=None)
 r=d['past'][0]
 d['listens']=[dict(id=r['id'],ar=r['ar'],al=r['al'],ts='2027-02-01T13:00:00Z',nt='Keep this',ft='Track one',rv=1)]
 p=device()
 tile=p.locator('#tonightGrid .tonight-card').first
 assert tile.locator('.daily-icon').count()==1
 p.click('[data-rate-today]')
 p.click('#rdSave')
 p.wait_for_selector('.daily-score')
 assert tile.locator('.daily-icon').count()==0
 assert tile.locator('.pickScore').text_content()=='75'
 assert logged[-1]['action']=='updateListen'
 assert logged[-1]['note']=='Keep this' and logged[-1]['favTrack']=='Track one'
 assert not errors
 print('Existing listen updated in place')

"""Run from repo root. No connections to live Spotify or Sheets."""
import json,shutil,time
from playwright.sync_api import sync_playwright
catalog=json.load(open('preview/catalog.json'))
photo=catalog['journey'][0]['im']
def album(name,year=2025):
    return dict(ar='Test',al=name,id=name,yr=str(year),im=photo)
catalog.update(past=[album(x) for x in ['A','B','C','D','Queued','Hidden','Rated']]+[album('Older',2011)],
               discover=[album('Queued')],hiddenLibrary=['sp:Hidden'],quickRatings=[['sp:Rated',85]])
pending=[];posts=[];errors=[]
def route(r):
    url=r.request.url.split('?')[0]
    if url.startswith('https://script.google.com'):
        if r.request.method=='POST':
            body=json.loads(r.request.post_data)
            posts.append(body['action'])
            if body['action']=='quickRate':
                pending.append((r,body['ratings']))
                return
            return r.fulfill(json={'ok':True,'revision':1})
        return r.fulfill(json=catalog['discover'] if 'action=discover' in r.request.url else catalog)
    if url=='http://localhost/':return r.fulfill(path='index.html')
    if url.startswith('http://localhost/assets/'):return r.fulfill(path=url[17:])
    r.abort()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    p=b.new_page(viewport=dict(width=375,height=812))
    p.on('pageerror',lambda e:(errors.append(e),print(e)))
    p.set_default_timeout(5000)
    p.route('**/*',route)
    p.clock.set_fixed_time('2026-12-22T15:00:00Z')
    p.add_init_script('localStorage.aj4_pin=JSON.stringify("test")')
    def open_rate():
        p.goto('http://localhost/')
        p.click('[data-page=library]')
        p.click('#qrOpen')
    open_rate()
    assert p.inner_text('#qrCount')=='1 of 4',p.inner_text('#qrCount')
    assert p.inner_text('#qrName')=='A'
    p.screenshot(path='/tmp/quick-check.png')
    p.click('#qrSkip')
    p.click('#qrClose')
    p.click('#qrOpen')
    assert p.inner_text('#qrName')=='B'
    p.fill('#qrValue','101')
    p.press('#qrValue','Enter')
    assert p.inner_text('#qrName')=='B'
    p.fill('#qrValue','89')
    start=time.monotonic()
    p.press('#qrValue','Enter')
    assert p.inner_text('#qrName')=='C'
    print('Save & Next in ms',round((time.monotonic()-start)*1000))
    p.wait_for_timeout(2700)
    assert pending
    p.fill('#qrValue','90')
    p.click('#qrForm button[type=submit]')
    assert p.inner_text('#qrName')=='D'
    p.once('dialog',lambda d:d.accept())
    p.click('#qrRemove')
    assert p.is_visible('#qrReview')
    pending.pop()[0].fulfill(json={'error':'Timeout'})
    p.wait_for_selector('#qrRetry')
    p.click('#qrClose')
    p.wait_for_timeout(250)
    if pending:pending.pop()[0].fulfill(json={'error':'Timeout'})
    p.wait_for_timeout(250)
    open_rate()
    p.wait_for_timeout(300)
    req,batch=pending.pop()
    assert dict(batch)=={'sp:B':89,'sp:C':90},batch
    catalog['quickRatings']+=batch
    req.fulfill(json={'ratings':batch})
    p.wait_for_function("document.querySelector('#qrStatus').textContent.includes('synced')")
    p.click('#qrReview')
    assert p.inner_text('#qrName')=='A'
    p.fill('#qrFrom','2010')
    p.click('#qrApply')
    assert p.inner_text('#qrCount')=='1 of 2'
    p.click('#qrClose')
    p.fill('#searchInput','Test')
    assert '89' in p.inner_text('#libraryAlbums') and '90' in p.inner_text('#libraryAlbums')
    # An older deployment keeps scores locally until the new endpoint is available.
    shared=catalog.pop('quickRatings')
    p.evaluate("localStorage.clear()")
    open_rate()
    p.fill('#qrValue','93')
    p.press('#qrValue','Enter')
    assert 'Update Apps Script' in p.inner_text('#qrStatus')
    assert not pending
    catalog['quickRatings']=shared
    open_rate()
    p.wait_for_timeout(400)
    req,batch=pending.pop()
    assert batch==[['sp:A',93]],batch
    req.fulfill(json={'ratings':batch})
    p.wait_for_function("document.querySelector('#qrStatus').textContent.includes('synced')")
    assert not set(posts)&{'logListen','updateListen','rate'}
    assert not errors,errors
    print('Eligibility, resume, pending sync recovery and review passed')

"""Rank regression with intercepted Spotify and spreadsheet requests."""
import json, shutil
from playwright.sync_api import sync_playwright

catalog = json.load(open('preview/catalog.json'))
catalog.update(rankings=[],past=[],listens=[],discover=[],revisit=[],suggestions=[],quickRatings=[])
catalog['journey']=[dict(ar='Artist',al='Album '+str(i),id=str(i),sc=n,d=i+1,dt='2025-05-01') for i,n in enumerate([100,99,99,97,85])]
catalog['journey'][1]['ar']='The Beatles'
catalog['journey'][2]['ar']='Alter Bridge'
errors,posts=[],[]
def route(r):
    url=r.request.url.split('?')[0]
    if url.startswith('https://script.google.com'):
        if r.request.method=='POST':
            body=json.loads(r.request.post_data)
            if body['action']=='rankAlbums':
                posts.append(body)
                catalog['rankings']=[[k,n,a,v+1] for k,n,a,v in body['changes']]
                return r.fulfill(json=dict(rankings=catalog['rankings']))
            return r.fulfill(json={'ok':True,'revision':1})
        return r.fulfill(json=[] if 'action=discover' in r.request.url else catalog)
    if url=='http://localhost/':return r.fulfill(path='index.html')
    if url.startswith('http://localhost/assets/'):return r.fulfill(path=url[17:])
    r.abort()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    p=b.new_page(viewport=dict(width=375,height=812))
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(5000)
    p.route('**/*',route)
    p.goto('http://localhost/')
    p.click('[data-page=library]')
    assert not p.is_visible('#libSeg [data-view=rank]')
    p.evaluate('localStorage.aj4_pin=JSON.stringify("test")')
    def open_rank():
        p.reload()
        p.click('[data-page=library]')
        p.click('#libSeg [data-view=rank]')
    open_rank()
    p.fill('#rankQuery','beatles')
    p.click('#rankMatches button')
    assert p.locator('.rankTile').count()==1
    p.fill('#rankQuery','alter')
    p.press('#rankQuery','Enter')
    assert p.locator('.rankTile').count()==2
    p.click('#rankGrid')
    assert p.locator('.rankTile').count()==2
    p.click('[aria-label="Remove The Beatles"]')
    assert p.locator('.rankTile').count()==1
    p.click('[aria-label="Remove Alter Bridge"]')
    p.click('#rankGrid')
    p.select_option('#rankRange','90')
    assert p.locator('.rankGroup').count()==11
    def group(n):return p.locator('.rankGroup[data-score="'+str(n)+'"]')
    def drag(src,dst):
        src.locator('.rankGrip').first.drag_to(dst)
    p.click('#rankGrid')
    group(100).locator('.rankGrip').hover()
    assert 'Album 0' in p.inner_text('#rankTip')
    group(100).locator('.rankGrip').click()
    assert 'Artist' in p.inner_text('#rankBody')
    p.click('#rankBack')
    drag(group(100),group(99))
    assert group(99).locator('.rankTile').count()==3
    p.click('#rankUndo')
    p.click('#rankGrid')
    assert group(100).locator('.rankTile').count()==1
    drag(group(97),group(98))
    assert group(98).locator('.rankTile').count()==1
    group(100).locator('.rankGrip').click()
    p.fill('#rankBody input','99.5')
    p.click('#rankSave')
    assert p.is_visible('#rankDialog')
    p.fill('#rankBody input','99')
    p.click('#rankSave')
    p.fill('#rankQuery','Beatles')
    p.press('#rankQuery','Enter')
    p.click('#rankReview')
    assert p.locator('#rankBody>div').count()==2
    assert not posts
    p.click('#rankSave')
    p.wait_for_selector('#rankDialog',state='hidden')
    assert len(posts)==1 and len(posts[0]['changes'])==2
    assert not errors,errors
    open_rank()
    assert group(99).locator('.rankTile').count()==3
    p.click('#libSeg [data-view=list]')
    assert p.locator('.libItem').filter(has_text='Album 0').locator('.libScore').inner_text().startswith('99')
    assert not p.locator('.libPrior').count()
    catalog['listens']=[dict(id='0',ar='Artist',al='Album 0',sc=87,ts='2026-02-01T00:00:00Z')]
    p.evaluate('localStorage.clear();localStorage.aj4_pin=JSON.stringify("test")')
    open_rank()
    assert group(87).locator('.rankTile').count()==1
    assert not errors,errors
    print('Rank checks passed')

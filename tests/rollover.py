"""Isolated owner session at the installed app entry point. Intercept every request."""
import json, shutil
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

catalog=json.load(open('preview/catalog.json'))
albums=[dict(id=c*22,al='Pick '+c,ar='Artist '+c,yr='2025',im='') for c in 'ABCDE']
catalog.update(discover=albums, listens=[dict(id='logged',al='Calendar test',ar='Test',ts='2026-12-31T19:00:00Z',sc=90)])
db={'revision':0,'plan':None}
errors=[]
writes=[]
playing=None
recent=[]
def track(a,i):
    return dict(id=a['id']+str(i),name='Song '+str(i),duration_ms=150000,album=dict(
        id=a['id'],name=a['al'],artists=[dict(name=a['ar'])],album_type='album',total_tracks=5))
def route(r):
    url=urlsplit(r.request.url)
    if url.hostname=='localhost':
        if url.path=='/':return r.fulfill(path='index.html')
        if url.path.startswith('/assets/'):return r.fulfill(path=url.path[1:])
    if url.hostname=='script.google.com':
        if r.request.method=='POST':
            body=json.loads(r.request.post_data)
            writes.append(body['action'])
            if body['action']=='syncSchedule':
                if 'plan' in body:
                    assert db['revision']==body['revision']
                    db.update(revision=db['revision']+1,plan=body['plan'])
                    return r.fulfill(json=dict(revision=db['revision']))
                return r.fulfill(json=db)
            return r.fulfill(json={'ok':True})
        return r.fulfill(json=albums if 'action=discover' in url.query else catalog)
    if url.hostname=='api.spotify.com':
        if r.request.method!='GET':
            writes.append(url.path)
            return r.fulfill(status=204)
        if url.path.endswith('/recently-played'):return r.fulfill(json=dict(items=recent))
        if url.path.endswith(('/player','/currently-playing')):
            if not playing:return r.fulfill(status=204)
            return r.fulfill(json=dict(item=playing,is_playing=True,progress_ms=100,context=dict(type='album')))
        if url.path.endswith('/tracks'):return r.fulfill(json=dict(items=[track(albums[0],i) for i in range(5)]))
        return r.fulfill(json=dict(items=[]))
    r.abort()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'))
    p=b.new_page(has_touch=True,reduced_motion='reduce',timezone_id='America/New_York',viewport=dict(width=820,height=1180))
    p.route('**/*',route)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(20000)
    p.add_init_script("""Object.defineProperty(navigator,'standalone',{value:true});
      for(const k of ['pin','sp_access','sp_refresh','sp_cid','sp_controls','sp_exp'])
        localStorage.setItem('aj4_'+k,JSON.stringify(k==='sp_exp'?2000000000000:'test'))""")
    p.clock.set_fixed_time('2027-01-01T04:59:00Z')
    p.goto('http://localhost/')
    p.wait_for_selector('#planDaily b',state='attached')
    p.wait_for_timeout(600)
    def strip():
        return p.evaluate("""()=>{const s=getComputedStyle(document.body,'::after');return [s.position,s.height,s.pointerEvents]}""")
    for w,h in [(820,1180),(1180,820),(820,1180)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.evaluate('window.scrollTo(0,350)')
        assert strip()==['fixed','38px','none'],strip()
    p.evaluate("document.documentElement.classList.remove('standalone-app')")
    assert strip()[0]!='fixed'
    p.evaluate("document.documentElement.classList.add('standalone-app')")
    p.set_viewport_size(dict(width=390,height=844))
    assert strip()[0]!='fixed'
    p.set_viewport_size(dict(width=820,height=1180))
    for a in albums[:2]:
        recent.extend(dict(played_at='2027-01-01T04:5%d:00Z'%i,track=track(a,i)) for i in range(5))
    p.evaluate('spSync(true)')
    p.wait_for_function("document.querySelectorAll('#discoverReady .prompt-card').length===2")
    p.wait_for_timeout(600)
    assert not p.locator('#planNotice [data-rate]').count()
    assert len(db['plan']['checks'])==2,db['plan']['checks']
    playing=dict(track(albums[0],1),id='relinked',linked_from={'id':track(albums[0],1)['id']})
    # Spotify returns an alternate release, while the queue retains its original ID.
    playing['album']['id']='Z'*22
    recent=[]
    p.clock.set_fixed_time('2027-01-01T05:01:00Z')
    p.click('[data-page=diary]')
    p.wait_for_selector('#planNotice [data-confirm]')
    assert 'yesterday' in p.inner_text('#planNotice')
    first=p.inner_text('#planNotice b')
    p.click('#planNotice [data-confirm]')
    assert p.inner_text('#planNotice b')!=first
    p.wait_for_timeout(500)
    p.reload()
    p.click('[data-page=diary]')
    p.wait_for_selector('#planNotice [data-confirm]')
    assert p.inner_text('#planNotice b')!=first
    p.click('#planNotice [data-confirm]')
    assert p.locator('#discoverReady .prompt-card').count()==2
    p.click('[data-page=journey]')
    assert not p.is_visible('#miniPlayer')
    p.click('[data-page=listen]')
    p.click('#miniAlbum')
    p.click('#coverTabs button:last-child')
    p.wait_for_selector('.popupSong.playing .meters')
    assert 'Song 1' in p.inner_text('.popupSong.playing')
    assert p.get_attribute('#qvSave','aria-pressed')=='true'
    playing=track(albums[0],2)
    playing['album']['id']='Z'*22
    p.locator('.popupSong').nth(2).click()
    p.wait_for_function("document.querySelector('.popupSong.playing')?.textContent.includes('Song 2')")
    p.click('#qvSheet .sheet-close')
    p.click('[data-page=discover]')
    assert p.locator('#dList .queueActions').count()==5
    p.locator('#dList .q-card-info').first.click()
    assert p.get_attribute('#qvSave','aria-pressed')=='true'
    assert p.evaluate('qvListen.albumId')=='Z'*22
    p.click('#qvSheet .sheet-close')
    p.click('#discoverTabs button:nth-child(2)')
    p.locator('#discoverReady .prompt-dismiss').first.click()
    p.reload()
    p.click('#miniAlbum')
    assert p.get_attribute('#qvSave','aria-pressed')=='true'
    assert p.locator('#discoverReady .prompt-card').count()==1
    assert not {'removeDiscover','addDiscover','/v1/me/player/pause'}.intersection(writes)
    p.click('#qvSheet .sheet-close')
    p.set_viewport_size(dict(width=844,height=390))
    assert strip()[0]!='fixed'
    p.set_viewport_size(dict(width=390,height=844))
    p.click('#latelyOpen')
    assert 'Calendar test' in p.inner_text('.lately-day-albums')
    assert p.evaluate('latelyDialog.scrollWidth<=latelyDialog.clientWidth')
    p.locator('.lately-calendar button').last.click()
    assert 'No albums logged' in p.inner_text('.lately-day')
    for period,count in [('month',30),('week',7),('year',1)]:
        p.click('[data-period='+period+']')
        assert p.locator('.lately-calendar button').count()==count
    p.click('.lately-month button:first-child')
    assert 'December 2026' in p.inner_text('.lately-month')
    assert p.locator('.lately-calendar button').count()==31
    p.locator('.lately-calendar button').first.click()
    assert 'No albums logged' in p.inner_text('.lately-day')
    assert p.locator('.lately-calendar button').first.evaluate('(e)=>e.offsetLeft===e.parentNode.children[1].offsetLeft')
    p.locator('.lately-calendar button').last.click()
    assert 'Calendar test' in p.inner_text('.lately-day-albums')
    p.click('.lately-month button:last-child')
    assert 'Calendar test' in p.inner_text('.lately-day-albums')
    p.click('[aria-label="Close Lately"]')
    p.click('[data-page=discover]')
    p.click('#discoverTabs button:nth-child(2)')
    p.locator('#discoverReady .chip').first.click()
    p.click('#rdSave')
    p.wait_for_selector('#discoverReady .prompt-card',state='detached')
    assert 'logListen' in writes
    assert p.evaluate("JSON.parse(localStorage.aj4_readyReviews).length===0")
    assert not errors,errors
    print('Rollover, saved albums, playback, reviews, tablet inset and calendar passed')

"""Run from the repo root with python tests/music.py and Playwright Chromium installed.
All requests are intercepted. No real Spotify or Sheets writes.
"""
import json
import os
import shutil
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

with open('preview/catalog.json') as source:
    catalog = json.load(source)
image = catalog['journey'][0]['im']
catalog['journey'][0].update(ar='Sleep Token', sc=98)
catalog['journey'][1].update(ar='Bad Omens', sc=95)
catalog['listens'] = [dict(id='demo0', ar='Sleep Token', al='Velvet Sky',
                           ft='Single Favorite', ts='2026-01-01', sc=96)]
lists = [dict(id=str(i), name='Heavy Rotation '+str(i), owner=dict(id='me' if i==1 else 'spotify'),
              images=[dict(url=image)], items=dict(total=2)) for i in (1,2)]
calls, errors = [], []

def track(name,artist='Spiritbox'):
    artists=[dict(name=artist)]
    return dict(id=name.replace(' ',''), name=name, duration_ms=123400, artists=artists,
                album=dict(id='demo0' if artist=='Sleep Token' else 'A'*22, name='Velvet Sky' if artist=='Sleep Token' else 'Eternal Blue',
                           artists=artists, images=[dict(url=image)], album_type='album',total_tracks=12))

songs=[track('Circle With Me'),track('Jaded')]
ctx=dict(uri='spotify:playlist:1',type='playlist')

artist_calls=[]
def route(r):
    req=r.request
    url=urlsplit(req.url)
    if url.hostname=='localhost':
        if url.path in ['/','/assets/music.js','/assets/dashboard.css','/assets/listen.css','/assets/discover.css','/assets/history.css','/assets/headers.css','/assets/header-mist.svg','/assets/music.css','/assets/library.css','/assets/favicon-32.png','/similarity.json']:
            return r.fulfill(path=url.path[1:] or 'index.html')
    if url.hostname=='script.google.com':
        if req.method=='POST' and json.loads(req.post_data)['action']=='verifyPin':return r.fulfill(json={'ok':True})
        return r.fulfill(json=[] if 'action=discover' in url.query else catalog)
    if url.hostname=='itunes.apple.com':
        artist=parse_qs(url.query)['term'][0]
        return r.fulfill(json=dict(results=[dict(artistName=artist,trackName=n) for n in ['Test (Live)','Jaded','Circle With Me','Sun Killer','Secret Song']]))
    if url.hostname!='api.spotify.com':
        return r.abort()
    path=url.path[3:]
    if req.method!='GET':
        calls.append((req.method,path,req.post_data))
        if path=='/me/playlists':
            return r.fulfill(json=dict(id='3',owner=dict(id='me'),name='Test'))
        return r.fulfill(status=204)
    if path=='/albums/'+'A'*22+'/tracks':return r.fulfill(json=dict(items=songs))
    if path=='/albums/demo0/tracks':
        return r.fulfill(json=dict(items=[track(t,'Sleep Token') for t in ['Single Favorite','Second Song','Third, Song']]))
    if path=='/search' and parse_qs(url.query).get('type')==['artist']:
        return r.fulfill(json=dict(artists=dict(items=[dict(id='sleep',name='Sleep Token',images=[dict(url=image)])])))
    if path=='/artists/sleep/albums':
        artist_calls.append(path)
        return r.fulfill(json=dict(items=[dict(track('Song','Sleep Token')['album'],name=name,id=str(i)*22)
            for i,name in enumerate(['Velvet Sky (Deluxe Edition)','New Album (2024 Remaster)','Live at Wembley','Other (Instrumental)','Another - Remastered','New Album','New Album (Deluxe)'])]))
    if path=='/me':
        return r.fulfill(json=dict(id='me'))
    if path=='/me/playlists':
        return r.fulfill(json=dict(items=lists))
    if path=='/me/player/recently-played':
        return r.fulfill(json=dict(items=[dict(track=songs[0],context=ctx,played_at='2026-01-01T00:00:00Z')]))
    if path in ['/me/player','/me/player/currently-playing']:
        return r.fulfill(json=dict(context=ctx,item=songs[0],is_playing=True,progress_ms=10))
    if path in ['/playlists/1','/playlists/2']:
        return r.fulfill(json=lists[int(path[-1])-1])
    if path=='/playlists/1/items':
        return r.fulfill(json=dict(items=[dict(item=songs[0]),dict(track=songs[1])]))
    if path=='/playlists/37i9dQZF1DZ06evO2fvl3Z':
        return r.fulfill(status=404,json={})
    if path=='/playlists/2/items':
        return r.fulfill(status=404,json={})
    if path=='/search':
        q=parse_qs(url.query)['q'][0]
        if 'track:"' in q:
            song=track(q.split('track:"')[1].split('"')[0],q.split('artist:"')[1].split('"')[0])
            return r.fulfill(json=dict(tracks=dict(items=[track('Wrong song'),song])))
    return r.fulfill(json=dict(items=[]))

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('BROWSER_BIN') or shutil.which('chromium'))
    p=b.new_page(viewport={'width':1280,'height':850})
    p.route('**/*',route)
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(8000)
    p.goto('http://localhost/')
    p.evaluate("""for(const k of ['pin','sp_access','sp_refresh','sp_cid','sp_exp','sp_controls','sp_playlists'])
        localStorage.setItem('aj4_'+k,JSON.stringify(k==='sp_exp'?Date.now()+3600000:'test'))""")
    p.evaluate('''()=>{
      const cached=(id,name,days)=>({played_at:new Date(Date.now()-days*86400000).toISOString(),
        track:{id,album:{id,name,artists:[{name:"Test"}],album_type:"album"}}});
      localStorage.aj4_diary_recent=JSON.stringify([cached("live","Supercycle (Live)",2),cached("expired","Expired",15), ...Array.from({length:12},(_,i)=>cached("album"+i,"Extra "+i,3))]);
      localStorage.aj4_reviewIgnored=JSON.stringify({live:true});
      localStorage.aj4_jumpLists=JSON.stringify({account:"me",entries:[["2",Date.now()-86400000]]});
    }''')
    p.reload()
    p.wait_for_selector('#homeReturn .playlistCover')
    p.wait_for_function("document.querySelectorAll('#homeReturn .playlistCover').length===2")
    p.click('#player .songHeart')
    p.set_viewport_size(dict(width=390,height=844))
    p.wait_for_selector('#miniPlayer .songHeart[aria-pressed=true]')
    assert p.inner_text('#miniAlbum b')=='Circle With Me'
    assert p.inner_text('#homeReturn .shelf-title')=='Jump Back In'
    assert not p.locator('#page-listen .listenTabs').count()
    assert p.locator('#page-discover #discoverReview').count()==1
    assert p.evaluate('document.documentElement.scrollWidth===innerWidth')
    assert p.locator('#homeReturn').bounding_box()['width']==390
    assert not p.locator('#queueShortcut,#homeRecent').count()
    assert p.locator('#miniToggle svg path').is_visible()
    for selector,action in [('#miniPrev','previous'),('#miniNext','next')]:
        p.click(selector)
        p.wait_for_timeout(350)
        assert calls[-1][1]=='/me/player/'+action
    p.click('#miniAlbum')
    p.wait_for_selector('#coverTabs')
    p.wait_for_timeout(400)
    def popup_geometry():return [p.locator(selector).bounding_box() for selector in ("#qvSheet","#qvAl")]
    sheet=p.locator('#qvSheet .qv-hero')
    sheet.evaluate("e=>e.style.maxHeight='300px'")
    header=p.locator('#coverTabs').bounding_box()
    sheet.evaluate("e=>e.scrollTop=120")
    assert sheet.evaluate('e=>e.scrollTop')>0
    assert p.locator('#coverTabs').bounding_box()==header
    sheet.evaluate("e=>{e.scrollTop=0;e.style.maxHeight=''}")
    album_geometry=popup_geometry()
    box=p.locator('#coverPages').bounding_box()
    touch=p.context.new_cdp_session(p)
    for i in range(11):
        point=dict(x=box['x']+box['width']*(.9-.08*i),y=box['y']+90)
        touch.send('Input.dispatchTouchEvent',dict(type='touchMove' if i else 'touchStart',touchPoints=[point]))
    touch.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
    p.wait_for_function("document.querySelector('#coverPages').scrollLeft>300")
    assert popup_geometry()==album_geometry
    p.click('#popupTracks .trackActions:last-child .trackHeart')
    p.click('#popupTracks .trackActions:last-child .trackHeart')
    p.click('#popupTracks .popupSong:has-text("Jaded")')
    p.wait_for_timeout(400)
    assert json.loads(calls[-1][2])['offset']['position']==1
    p.click('#qvSheet .sheet-close')
    p.click('#miniPlayer .songHeart')
    assert p.evaluate('JSON.parse(localStorage.aj4_heartedSongs).length')==0
    p.set_viewport_size(dict(width=1280,height=850))
    p.wait_for_selector('#miniPlayer',state='hidden')
    titles=p.locator('#homeReturn .cover-al').all_text_contents()
    assert len(titles)==10 and 'Heavy Rotation 2' in titles[:6],titles
    assert 'Supercycle (Live)' in titles and 'Expired' not in titles and 'Eternal Blue' in titles,titles
    assert 'Supercycle (Live)' not in p.inner_text('#homeLike')
    p.select_option('#jumpView','Albums')
    p.wait_for_selector('.playlistCover',state='detached')
    p.select_option('#jumpView','Playlists')
    p.locator('.playlistCover .listPlay').first.click()
    p.wait_for_timeout(500)
    assert json.loads(calls[-1][2])['context_uri']=='spotify:playlist:1'
    hearts=p.locator('#albumSongs .trackHeart')
    assert hearts.count()==2
    before=len(calls)
    hearts.nth(1).click()
    assert p.evaluate("JSON.parse(localStorage.aj4_heartedSongs)[0].title")=='Jaded'
    assert p.get_attribute('#player .songHeart','aria-pressed')=='false'
    hearts.nth(1).click()
    hearts.first.click()
    assert p.get_attribute('#player .songHeart','aria-pressed')=='true'
    p.click('#player .songHeart')
    assert hearts.first.get_attribute('aria-pressed')=='false'
    assert len(calls)==before
    p.click('#albumSongs .songRow:has-text("Jaded")')
    p.wait_for_timeout(400)
    assert json.loads(calls[-1][2])['offset']['position']==1
    p.click('#albumSongs .trackActions:first-child button:last-child')
    p.click('#musicDialog .musicLead')
    p.wait_for_selector('#musicDialog',state='hidden')
    assert calls[-1][1]=='/playlists/1/items'
    p.click('[data-page=library]')
    p.set_viewport_size(dict(width=375,height=812))
    p.click('#librarySwitch button:text-is("Artists")')
    def columns():return p.locator('#artistList').evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length")
    assert columns()==1
    assert p.input_value('#artistSort')=='average'
    for field in ['average','rated','name']:
        p.select_option('#artistSort',field)
        assert p.locator('#artistList').evaluate('''(e,key)=>Array.from(e.children).every((d,i,a)=>!i || (key==="name" ?
          a[i-1].dataset.artist.localeCompare(d.dataset.artist,undefined,{numeric:true,sensitivity:"base"})<=0 :
          +a[i-1].dataset[key]>=+d.dataset[key]))''',field)
    p.set_viewport_size(dict(width=1440,height=900))
    assert columns()==2
    p.set_viewport_size(dict(width=375,height=812))
    p.fill('#artistSearch','sleep token')
    p.click('#artistList summary:visible')
    p.wait_for_selector('#artistList .artistAlbum b')
    assert not artist_calls
    p.click('.artistMore')
    p.wait_for_selector('.artistMore[aria-expanded=true]')
    assert p.locator('#artistList details>div .artistAlbum').count()==1
    p.click('.artistMore')
    p.click('.artistMore')
    p.click('#artistList details>div .artistAlbum')
    assert p.inner_text('#qvAl')=='New Album'
    p.click('#qvSheet .sheet-close')
    assert len(artist_calls)==1
    assert p.locator("#artistLibrary").evaluate("e=>e.scrollWidth<=e.clientWidth")
    p.set_viewport_size(dict(width=1280,height=850))
    p.click('#librarySwitch button:last-child')
    bad_omens = p.locator('#musicLibrary .musicLead').filter(has_text='This Is Bad Omens')
    bad_omens.click()
    assert p.locator('#musicLibrary').get_by_role('link',name='Open in Spotify').get_attribute('href').endswith('37i9dQZF1DZ06evO2fvl3Z')
    pin_bad_omens = p.get_by_role('button', name='Pin or unpin This Is Bad Omens')
    pin_bad_omens.click()
    p.click('[data-page=listen]')
    pinned_cover = p.locator('#homeReturn .playlistCover').filter(has_text='This Is Bad Omens')
    pinned_cover.wait_for()
    assert 'Pinned playlist' in pinned_cover.inner_text()
    assert not pinned_cover.get_by_role('button', name='Play This Is Bad Omens').count()
    pinned_cover.get_by_role('button', name='This Is Bad Omens · Open playlist').click()
    pin_bad_omens.click()
    p.get_by_role('button',name='All playlists').click()
    p.get_by_role('button',name='Add Spotify link').click()
    playlist_id='a'*22
    p.get_by_label('Spotify playlist link').fill('https://open.spotify.com/playlist/'+playlist_id+'?si=56afb261ee56486e')
    p.get_by_role('button',name='Save playlist').click()
    p.get_by_label('Playlist name').fill('Test linked playlist')
    p.get_by_role('button',name='Save playlist').click()
    p.get_by_role('heading',name='Test linked playlist').wait_for()
    assert p.locator('#musicLibrary').get_by_role('link',name='Open in Spotify').get_attribute('href').endswith(playlist_id)
    assert not p.locator('#musicLibrary').get_by_role('button',name='Edit playlist').count()
    p.get_by_role('button',name='All playlists').click()
    p.locator('#musicLibrary .musicLead').filter(has_text='Test linked playlist').click()
    p.get_by_role('button',name='Remove saved link').click()
    p.get_by_role('button',name='Add Spotify link').wait_for()
    assert not p.locator('#musicLibrary .musicLead').filter(has_text='Test linked playlist').count()
    p.click('#musicLibrary button:text-is("Pin")')
    p.click('#musicLibrary .musicLead')
    p.click('text=Edit playlist')
    p.fill('[name=titleText]','New name')
    p.fill('[name=details]','Test edit')
    p.set_input_files('[name=art]',dict(name='cover.jpg',mimeType='image/jpeg',buffer=b'test'))
    p.click('#musicDialog button[type=submit]')
    p.wait_for_selector('#musicDialog',state='hidden')
    assert calls[-1][1]=='/playlists/1/images'
    p.evaluate('''openReactionSheet({isNew:true,albumId:"demo0",artist:"Sleep Token",album:"Velvet Sky",favTrack:"Single Favorite"})''')
    p.wait_for_selector('.track-opt[aria-pressed="true"]')
    p.click('.track-opt:nth-child(2)')
    p.click('.track-opt:nth-child(3)')
    assert p.inner_text('#favoriteCount')=='3 selected'
    p.click('.track-opt:nth-child(1)')
    assert p.locator('.track-opt.sel').count()==2
    assert not p.locator('#rdChips,#rdNote').count()
    p.fill('#rdScoreOut','101')
    p.click('#rdSave')
    assert p.is_visible('#rdWrap.open')
    for score in [1,59,60,69,70,79,80,89,90,100]:
        p.fill('#rdScoreOut',str(score))
        assert p.locator('#rdScoreOut').evaluate("e=>getComputedStyle(e).backgroundImage.includes('linear-gradient')")== (score>=80)
        tier="gold-foil" if score>=90 else "silver-foil" if score>=80 else "score-green" if score>=70 else "score-orange" if score>=60 else "score-red"
        assert tier in p.get_attribute("#rdScoreOut","style")
    p.fill('#rdScoreOut','97')
    assert p.input_value('#rdSlider')=='97'
    p.click('#rdPlus')
    assert p.input_value('#rdScoreOut')=='98'
    with p.expect_request(lambda req: req.method=='POST' and 'logListen' in (req.post_data or '')) as saved:
        p.click('#rdSave')
    assert json.loads(saved.value.post_data)['score']==98
    assert json.loads(saved.value.post_data)['favTrack']=='Second Song\nThird, Song'
    p.wait_for_selector('#rdWrap.open',state='detached')
    p.click("#player .songHeart")
    p.click('text=Build from favorites')
    p.wait_for_function("document.querySelectorAll('.favoriteChoice').length===4")
    p.click('#musicDialog button:has-text("Create playlist")')
    p.click('#musicDialog button[type=submit]')
    p.wait_for_selector('#musicDialog',state='hidden')
    assert json.loads(calls[-2][2])['public'] is False and calls[-1][1]=='/playlists/3/items'
    p.click('#musicLibrary .musicLead:has-text("Rotation 2")')
    p.wait_for_selector('#musicLibrary p a')
    p.click('[data-page=discover]')
    p.click('#discoverSwitch button:last-child')
    p.wait_for_selector('.musicResult')
    assert 'Live)' not in p.inner_text('#exploreSongs')
    p.click('text=New Artists')
    p.wait_for_selector('.musicResult')
    p.click('.musicResult button:has-text("•••")')
    p.click('#musicDialog button:text-is("Not interested")')
    p.click('text=Deep Cuts')
    p.wait_for_selector('.musicResult')
    for width in [1440,1024,390,320]:
        p.set_viewport_size(dict(width=width,height=800))
        p.wait_for_timeout(150)
        assert p.evaluate('document.body.scrollWidth')<=width
        if os.getenv('SPIN_CAPTURE'):
            p.screenshot(path='/tmp/music'+str(width)+'.png')
    p.set_viewport_size(dict(width=390,height=844))
    p.click('[data-page=library]')
    p.click('#musicLibrary button:has-text("All playlists")')
    p.wait_for_selector('#musicLibrary .musicLead')
    if os.getenv('SPIN_CAPTURE'):
        p.screenshot(path='/tmp/playlists-view.png')
    p.click('#musicLibrary .musicLead')
    p.click('#musicLibrary .trackActions button:last-child')
    p.wait_for_selector('#musicDialog .musicLead')
    p.click('#musicDialog button[aria-label=Close]')
    assert not p.locator('#musicDialog').is_visible()
    p.click('[data-page=listen]')
    p.wait_for_selector('.playlistCover')
    if os.getenv('SPIN_CAPTURE'):
        p.screenshot(path='/tmp/playlist-jump.png')
    p.evaluate("localStorage.removeItem('aj4_sp_playlists')")
    p.reload()
    p.click('[data-page=library]')
    p.click('#librarySwitch button:last-child')
    p.wait_for_selector('text=Enable Spotify playlists')
    p.click('#librarySwitch button:first-child')
    assert p.is_visible('#libSeg')
    p.fill('#searchInput','Sleep Token')
    p.locator('.libItem').first.click()
    assert not p.is_visible('#qvLibrary') and not p.is_visible('#qvHistory')
    more = p.get_by_role('button', name='More album details')
    more.click()
    assert more.get_attribute('aria-expanded')=='true'
    assert p.is_visible('#qvHistory') and p.is_visible('#qvLibrary')
    assert p.locator('#qvMoreActions').bounding_box()['y'] < p.locator('#qvHistory').bounding_box()['y']
    more.click()
    assert not p.is_visible('#qvHistory') and not p.is_visible('#qvLibrary')
    more.click()
    p.once('dialog',lambda d:d.dismiss())
    p.click('#qvLibrary')
    assert p.is_visible('#qvLibrary')
    p.once('dialog',lambda d:d.accept())
    p.click('#qvLibrary')
    p.wait_for_selector('.libItem',state='detached')
    p.click('[data-page=listen]')
    p.click('#settingsBtn')
    p.uncheck('#listenAtmosphere')
    assert p.locator('#page-listen.minimal').count()==1
    p.check('#listenAtmosphere')
    assert p.locator('#page-listen.minimal').count()==0
    p.click('#removedAlbums summary')
    p.click('#removedAlbums button')
    p.click('#settingsClose')
    p.click('[data-page=library]')
    p.wait_for_selector('.libItem')
    assert '98' in p.locator('.libItem').first.inner_text()
    p.click('[data-page=discover]')
    assert p.is_visible('#queueTitle')
    assert p.is_visible('#discoverAlbums')
    p.click('#discoverSwitch button:last-child')
    p.wait_for_selector('.musicResult')
    p.click('.musicResult button:has-text("＋")')
    p.wait_for_selector('#musicDialog button:text-is("Enable Spotify playlists")')
    with p.expect_request('https://accounts.spotify.com/authorize**') as auth:
        p.click('#musicDialog button:text-is("Enable Spotify playlists")')
    scopes = parse_qs(urlsplit(auth.value.url).query)['scope'][0].split()
    assert {'playlist-read-private','playlist-read-collaborative','playlist-modify-public',
            'playlist-modify-private','ugc-image-upload','user-modify-playback-state'} <= set(scopes)
    assert not errors,errors
    print('Playlist playback, edits, favorites, restrictions, discovery and responsive checks passed.')

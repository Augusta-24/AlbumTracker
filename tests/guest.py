"""Browser regression for guest and owner controls. All network requests are intercepted."""
import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

catalog = json.load(open('preview/catalog.json'))
catalog['discover'] = catalog['journey'][:8]
catalog['listens'] = catalog.get('listens', []) + [
    dict(ar='Lately test artist', al='Lately test album', sc=score,
         ts=(date.today() - timedelta(days=days)).isoformat() + 'T12:00:00')
    for days, score in [(2, 89), (1, 92)]
]
errors, posts = [], []

def route(r):
    url = r.request.url.split('?')[0]
    if url.startswith('https://script.google.com'):
        if r.request.method == 'POST':
            body = json.loads(r.request.post_data)
            posts.append(body['action'])
            if body['action']=='verifyPin':
                return r.fulfill(json={'ok':body['pin']=='test'})
            return r.fulfill(json={'ok':True,'revision':1})
        return r.fulfill(json=catalog['discover'] if 'action=discover' in r.request.url else catalog)
    if 'attribute=artistTerm' in r.request.url:
        return r.fulfill(json={'results':[
            dict(artistName='Lately test artist',collectionName='Radar Test EP - EP',trackCount=3,
                 releaseDate=date.today().isoformat(),collectionViewUrl='https://music.apple.com/us/album/test/123'),
            dict(artistName='Lately test artist',collectionName='Exactly a week',trackCount=8,
                 releaseDate=(date.today()-timedelta(days=7)).isoformat()),
            dict(artistName='Lately test artist',collectionName='Older than a week',trackCount=8,
                 releaseDate=(date.today()-timedelta(days=8)).isoformat()),
            dict(artistName='Lately test artist',collectionName='Forthcoming Studio Album',trackCount=10,
                 releaseDate=(date.today()+timedelta(days=120)).isoformat()),
            *[dict(artistName='Lately test artist',collectionName=title,trackCount=12,
                   releaseDate=date.today().isoformat()) for title in
              ['Greatest Hits', 'Live at the Arena', 'An Album (Remastered 2026)']],
            dict(artistName='Lately test artist',collectionName='Excluded - Single',trackCount=1,
                 releaseDate=date.today().isoformat())
        ]})
    if url.startswith('https://itunes.apple.com/search'): return r.fulfill(json={'results':[dict(artistName='Example',collectionName='Test album',releaseDate='2024')]})
    if url=='http://localhost/':
        html = Path('index.html').read_text().replace(
            'function renderPromptCards(area,items,diary) {',
            'window.testQueuePrompts = prompts => { PROMPTS = prompts; renderPrompts(); };\n'
            'function renderPromptCards(area,items,diary) {',
            1,
        )
        return r.fulfill(body=html, content_type='text/html')
    if url.startswith('http://localhost/assets/'): return r.fulfill(path=url[17:])
    r.abort()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    p=b.new_page()
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.route('**/*',route)
    p.set_default_timeout(5000)
    p.goto('http://localhost/')
    p.wait_for_selector('#loadingOverlay',state='hidden')
    def check():
        for el in ['#settingsBtn','#qvLog','#qvSave','#qvDismiss','#planPause','#planSettings',
                   '[data-rate-today]','[data-more]','[data-swap]','.queueActions','.step',
                   '#albumChoice','#queueShuffle','#shuffleQueue','#viewQueue','#crateSave',
                   '#qrOpen','#librarySwitch','#discoverSwitch','#listenNotice','#planNotice','#review','.like-dismiss']:
            assert not p.locator(el+':visible').count(),el
    for width in [1440,375]:
        p.set_viewport_size(dict(width=width,height=850))
        for name in ['listen','diary','discover','library','journey']:
            p.click('[data-page='+name+']')
            check()
            if name=='library':
                if width==1440:
                    assert p.locator('#railSlides #figures').count()==1
                    assert not p.is_visible('#mobileCollection')
                else:
                    assert p.locator('#mobileCollection #figures').count()==1
                    assert not p.is_visible('#figures')
                    p.click('#mobileCollection summary')
                    assert p.is_visible('#figures')
                    assert p.inner_text('#railRing strong').endswith('%')
                    assert int(p.inner_text('.railTotal strong'))>0
                    p.click('#mobileCollection summary')
                    assert not p.is_visible('#figures')
            if name=='diary':
                p.click('#planDaily [data-item="0"]')
                p.wait_for_selector('#qvAl')
                check()
                p.click('#qvSheet .sheet-close')
                p.click('#planTabs button:last-child')
                check()
    assert not posts,posts
    def search_album(action):
        p.click('[data-page=discover]')
        assert not p.is_visible('#suggestSubmitBtn')
        p.fill('#suggestSearch','Example')
        p.click('#suggestResults button')
        assert action in p.inner_text('#suggestSubmitBtn')
        p.click('#suggestSubmitBtn')
        p.wait_for_selector('#albumChoice',state='hidden')
    search_album('Suggest album')
    assert posts==['suggest'],posts
    assert not p.evaluate('localStorage.aj4_dailyPlan')
    p.evaluate('localStorage.aj4_pin=JSON.stringify("expired")')
    p.reload()
    p.wait_for_selector('#loadingOverlay',state='hidden')
    check()
    p.click('#ownerLogin')
    assert not p.is_checked('#pinRemember')
    p.check('#pinRemember')
    p.fill('#pinInput','test')
    p.click('#pinSubmit')
    p.wait_for_selector('#settingsBtn')
    p.click('[data-page=listen]')
    p.get_by_role('button', name='Lately', exact=True).click()
    lately=p.get_by_role('dialog', name='Lately')
    assert lately.is_visible()
    assert lately.locator('.lately-calendar button').count()==30
    lately.get_by_role('button', name='7 days', exact=True).click()
    assert lately.locator('.lately-calendar button').count()==7
    lately.locator('.lately-calendar button').last.click()
    assert 'No albums logged' in lately.locator('.lately-day').inner_text()
    p.keyboard.press('Escape')
    assert not lately.is_visible()
    p.get_by_role('button', name='Lately', exact=True).click()
    lately.locator('#latelyRepeat button').filter(has_text='Lately test album').click()
    assert not lately.is_visible()
    assert p.locator('#qvAl').inner_text()=='Lately test album'
    bookmark=p.locator('#qvSheet .qv-top #qvSave')
    assert bookmark.is_visible() and not bookmark.inner_text().strip()
    assert bookmark.get_attribute('aria-label')=='Add to queue'
    bookmark.click()
    p.wait_for_function("document.getElementById('qvSave').getAttribute('aria-label')==='Remove from queue'")
    assert bookmark.get_attribute('aria-label')=='Remove from queue'
    bookmark.click()
    p.wait_for_function("document.getElementById('qvSave').getAttribute('aria-label')==='Add to queue'")
    p.click('#qvSheet .sheet-close')
    p.click('[data-page=discover]')
    p.click('#releaseRadarTab')
    p.locator('#radarReleases .radar-album').filter(has_text='Radar Test EP').wait_for()
    assert p.locator('#discoverSwitch button').all_text_contents()==['Albums','Release Radar','Songs']
    assert not p.is_visible('#discoverAlbums') and not p.is_visible('#exploreSongs')
    assert p.locator('#radarReleases').get_by_text('Exactly a week').count()==1
    assert not p.locator('#radarReleases').get_by_text('Older than a week').count()
    assert p.locator('#radarReleases').get_by_role('heading',name='Upcoming').count()==1
    assert p.locator('#radarReleases').get_by_text('Forthcoming Studio Album').count()==1
    for title in ['Greatest Hits', 'Live at the Arena', 'An Album (Remastered 2026)']:
        assert not p.locator('#radarReleases').get_by_text(title,exact=True).count()
    assert not p.locator('#radarReleases').get_by_text('Excluded').count()
    p.click('#radarManage > summary')
    p.get_by_role('button',name='Unfollow Lately test artist').click()
    assert not p.locator('#radarReleases .radar-album').count()
    p.get_by_role('textbox',name='Artist to follow').fill('Lately test artist')
    p.get_by_role('button',name='Follow',exact=True).click()
    p.locator('#radarReleases .radar-album').filter(has_text='Radar Test EP').wait_for()
    p.get_by_role('textbox',name='Artist to follow').fill('Unrated test artist')
    p.get_by_role('button',name='Follow',exact=True).click()
    p.get_by_role('button',name='Unfollow Unrated test artist').wait_for()
    p.click('#discoverSwitch [aria-controls=discoverAlbums]')
    search_album('Add to queue')
    assert 'addDiscover' in posts,posts
    assert p.locator('#dList .q-card').count()>3
    assert p.eval_on_selector('#discoverQueue','e=>e.scrollHeight>e.clientHeight')
    assert p.locator('#dList .queueNext').count()==1
    assert p.locator('#dList .q-card').first.get_by_role('button',name='Rate album').inner_text()=='☆'
    remove=p.locator('#dList .q-card').first.get_by_role('button',name='Remove from queue')
    for width in (375,820,1440):
        p.set_viewport_size(dict(width=width,height=850))
        assert remove.locator('.discoverMinus').evaluate('''circle=>{
            const box=getComputedStyle(circle), stroke=getComputedStyle(circle,'::before');
            return box.display==='grid' && box.placeItems==='center' && box.width===box.height &&
                stroke.width==='10px' && stroke.height==='2px';
        }''')
    p.set_viewport_size(dict(width=375,height=850))
    p.evaluate("""() => {
        const prompts = Array.from({length: 16}, (_, i) => ({
            det: {albumId: 'mock-' + i, name: 'Album ' + i, artist: 'Artist',
                  n: 3, total: 10, lastAt: new Date(), conf: i < 8 ? 'high' : 'started'},
            pk: 'mock-' + i, rec: null
        }));
        window.testQueuePrompts(prompts);
    }""")
    for width, columns in [(375, 1), (1440, 2)]:
        p.set_viewport_size(dict(width=width,height=850))
        p.wait_for_timeout(400)
        title_offset=p.eval_on_selector('#pickedTitle','e=>e.offsetTop')
        assert p.eval_on_selector('#pickedTitle', """title =>
            title.getBoundingClientRect().top >= document.getElementById('discoverShelf').getBoundingClientRect().bottom
        """)
        for name in ['discoverReady','discoverStarted','discoverQueue']:
            p.click('#discoverTabs [aria-controls='+name+']')
            assert p.is_visible('#'+name),name
            assert p.eval_on_selector('#'+name, """(panel, columns) => {
                const rows = [...panel.querySelectorAll('.prompt-card,.q-card')];
                const count = rows.filter(row => row.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom).length;
                return rows.length > 3 * columns && panel.scrollHeight > panel.clientHeight &&
                    rows.every(row => row.offsetHeight * 3 === panel.clientHeight) &&
                    count === 3 * columns;
            }""", columns), (name, width)
            assert p.eval_on_selector('#pickedTitle','e=>e.offsetTop')==title_offset,(name,width,title_offset,p.eval_on_selector('#pickedTitle','e=>e.offsetTop'))
    p.set_viewport_size(dict(width=375,height=850))
    p.evaluate('''() => {
        const shelf=document.getElementById('discoverShelf');
        for(const [type,x] of [['touchstart',180],['touchend',60]]){
            const touch=new Touch({identifier:1,target:shelf,clientX:x,clientY:120});
            shelf.dispatchEvent(new TouchEvent(type,{touches:[touch],changedTouches:[touch]}));
        }
    }''')
    assert p.is_visible('#discoverReady')
    assert p.locator('#discoverTabs [aria-pressed=true]').inner_text()=='Rate'
    p.click('[data-page=diary]')
    p.wait_for_selector('#planPause')
    p.wait_for_selector('[data-swap]')
    p.click('[data-page=listen]')
    p.reload()
    p.click('#settingsBtn')
    p.click('#setForgetPin')
    p.wait_for_selector('#ownerLogin')
    p.click('[data-page=diary]')
    p.wait_for_selector('#planDaily b')
    check()
    assert not errors,errors
    print('Guest checks passed')

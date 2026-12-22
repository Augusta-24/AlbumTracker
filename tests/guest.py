"""Browser regression for guest and owner controls. All network requests are intercepted."""
import json
import shutil
from playwright.sync_api import sync_playwright

catalog = json.load(open('preview/catalog.json'))
catalog['discover'] = catalog['journey'][:5]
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
    if url=='http://localhost/': return r.fulfill(path='index.html')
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
                   '#suggestionForm','#queueShuffle','#shuffleQueue','#viewQueue','#crateSave',
                   '#qrOpen','#librarySwitch','#discoverSwitch','#listenNotice','#planNotice','#review','.like-dismiss']:
            assert not p.locator(el+':visible').count(),el
    for width in [1440,375]:
        p.set_viewport_size(dict(width=width,height=850))
        for name in ['listen','diary','discover','library','journey']:
            p.click('[data-page='+name+']')
            check()
            if name=='diary':
                p.click('#planDaily [data-item="0"]')
                p.wait_for_selector('#qvAl')
                check()
                p.click('#qvSheet .sheet-close')
                p.click('#planTabs button:last-child')
                check()
    assert not posts,posts
    assert not p.evaluate('localStorage.aj4_dailyPlan')
    p.evaluate('localStorage.aj4_pin=JSON.stringify("expired")')
    p.reload()
    p.wait_for_selector('#loadingOverlay',state='hidden')
    check()
    p.click('#ownerLogin')
    p.fill('#pinInput','test')
    p.click('#pinSubmit')
    p.wait_for_selector('#settingsBtn')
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

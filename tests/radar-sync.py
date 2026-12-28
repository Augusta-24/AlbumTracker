"""Verify Radar sync between independent browser profiles with mocked services."""
import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

catalog = dict(journey=[], past=[], discover=[], revisit=[], suggestions=[], listens=[])
shared = dict(follows={}, checks={})
requests = []


def route(r):
    url = urlsplit(r.request.url)
    if url.hostname == 'script.google.com':
        if r.request.method == 'GET':
            return r.fulfill(json=catalog)
        body = json.loads(r.request.post_data)
        if body['action'] == 'syncRadar':
            assert body['pin'] == 'test'
            for field, clock in [('follows', 'at'), ('checks', 'checked')]:
                for key, update in body[field]:
                    if update[clock] > shared[field].get(key, {}).get(clock, -1):
                        shared[field][key] = update
            return r.fulfill(json={field: list(values.items()) for field, values in shared.items()})
        return r.fulfill(json={'ok': True})
    if url.hostname == 'itunes.apple.com':
        artist = parse_qs(url.query).get('term', [''])[0]
        requests.append(artist)
        return r.fulfill(json={'results': [
            dict(artistName=artist, collectionName='Shared EP - EP', trackCount=3,
                 releaseDate=date.today().isoformat(),
                 collectionViewUrl='https://music.apple.com/us/album/shared/123')
        ]})
    if url.hostname == 'localhost':
        path = Path(url.path.lstrip('/') or 'index.html')
        if path.is_file():
            return r.fulfill(path=path)
    return r.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))

    def device(legacy=False):
        page = browser.new_page()
        page.set_default_timeout(10000)
        page.route('**/*', route)
        page.add_init_script("localStorage.aj4_pin=JSON.stringify('test')")
        if legacy:
            page.add_init_script("""localStorage.aj4_radarFollows=JSON.stringify([
                ['test artist',{name:'Test Artist',follow:true}]
            ])""")
        page.goto('http://localhost/')
        page.locator('#loadingOverlay').wait_for(state='hidden')
        page.click('[data-page=discover]')
        page.click('#releaseRadarTab')
        page.click('#radarManage > summary')
        return page

    first = device()
    first.get_by_role('textbox', name='Artist to follow').fill('Test Artist')
    first.get_by_role('button', name='Follow', exact=True).click()
    first.locator('#radarReleases').get_by_text('Shared EP', exact=True).wait_for()
    first.wait_for_function("localStorage.aj4_radarPendingChecks === '[]'")
    assert shared['follows']['test artist']['follow']
    assert shared['checks']['test artist']['releases'][0]['album'] == 'Shared EP'

    shared['checks']['test artist']['releases'].append({
        **shared['checks']['test artist']['releases'][0],
        'album': 'Old cached release',
        'date': (date.today()-timedelta(days=8)).isoformat(),
    })
    shared['checks']['test artist']['releases'].append({
        **shared['checks']['test artist']['releases'][0],
        'album': 'The Very Best of Test Artist',
    })
    second = device()
    second.get_by_role('button', name='Unfollow Test Artist').wait_for()
    second.locator('#radarReleases').get_by_text('Shared EP', exact=True).wait_for()
    assert not second.locator('#radarReleases').get_by_text('Old cached release').count()
    assert not second.locator('#radarReleases').get_by_text('The Very Best of Test Artist').count()
    assert requests == ['Test Artist'], requests
    second.get_by_role('button', name='Unfollow Test Artist').click()
    second.wait_for_function("localStorage.aj4_radarPendingFollows === '[]'")
    assert not shared['follows']['test artist']['follow']

    third = device(legacy=True)
    third.wait_for_function("""JSON.parse(localStorage.aj4_radarFollows || '[]')
        .some(([key,value])=>key==='test artist' && value.follow===false)""")
    assert not third.locator('#radarReleases .radar-release').count()
    assert not third.get_by_role('button', name='Unfollow Test Artist').count()
    print('Fresh-device follows and cached releases, unfollow sync and legacy migration passed.')

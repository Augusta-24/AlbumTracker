window.createReleaseRadar = function createReleaseRadar(app) {
  const {el, artistKey, lsGet, lsSet} = app;
  const panel = el('releaseRadar');
  const day = 86400000;
  const freshness = day;
  const windowDays = 7;
  const todayUTC = () => Math.floor(Date.now()/day)*day;
  const releaseCutoff = () => todayUTC() - windowDays*day;
  function excludedTitle(title) {
    const name = title.trim();
    return app.excludedRelease(name) ||
      /\s+[-–—]\s+single$/i.test(name) ||
      /\b(?:greatest hits|the (?:very )?best of|essential collection|anthology)\b/i.test(name) ||
      /(?:^|[:(–—]\s*|\s-\s)(?:best of|greatest hits|compilation|singles collection|the singles)(?:\b|$)/i.test(name);
  }
  const tab = el('releaseRadarTab');
  let wasVisible = false;
  const overrides = new Map(lsGet('radarFollows', []));
  const cache = new Map(lsGet('radarReleases', []));
  const pendingFollows = new Map(lsGet('radarPendingFollows', []));
  const pendingChecks = new Map(lsGet('radarPendingChecks', []));
  let syncTimer, syncDue = Infinity, syncing = false, syncReady = false, syncMessage = '';
  if (!lsGet('radarFollowMigration', false)) {
    for (const [key, value] of overrides) {
      if (!pendingFollows.has(key)) pendingFollows.set(key,{...value,at:0});
    }
    lsSet('radarPendingFollows',[...pendingFollows]);
    lsSet('radarFollowMigration',true);
  }
  let running = false, retryAt = 0, nextRequestAt = 0, failures = 0, timer;
  const dateFormat = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
  const eligible = rec => [app.score(rec), rec.jsc, ...(rec.events || []).map(event => event.sc)]
    .some(score => score != null && Number(score) >= 80);

  function followedArtists() {
    const artists = new Map();
    for (const rec of app.catalog()) {
      const key = artistKey(rec.ar);
      const recent = +rec.lastListen || 0;
      if (key && eligible(rec) && (!artists.has(key) || recent > artists.get(key).recent)) {
        artists.set(key, {name:rec.ar, recent});
      }
    }
    for (const [key, override] of overrides) {
      if (override.follow) artists.set(key, {name:override.name, recent:Infinity});
      else artists.delete(key);
    }
    return new Map([...artists].sort((a,b)=> b[1].recent-a[1].recent)
      .map(([key, artist]) => [key, artist.name]));
  }

  function setFollow(name, follow) {
    const key = artistKey(name);
    if (!key) return;
    const preference = {name,follow,at:Math.max(Date.now(),(overrides.get(key)?.at || 0)+1)};
    overrides.set(key,preference);
    pendingFollows.set(key,preference);
    lsSet('radarFollows',[...overrides]);
    lsSet('radarPendingFollows',[...pendingFollows]);
    scheduleSync(0,true);
    refresh();
  }

  function button(text, onclick) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.onclick = onclick;
    return node;
  }

  const visible = () => !panel.hidden && app.owner() && el('page-discover').classList.contains('active') && !document.hidden;

  // Keep pending edits until acknowledged. A response cannot erase a newer local edit.
  function scheduleSync(delay, expedite=false) {
    const hasChanges = () => pendingFollows.size || pendingChecks.size;
    if (expedite && Date.now()+delay < syncDue) {
      clearTimeout(syncTimer);
      syncTimer = undefined;
    }
    if (!app.owner() || syncing || syncTimer !== undefined || (!visible() && !hasChanges())) return;
    syncDue = Date.now()+delay;
    syncTimer = setTimeout(() => {
      syncTimer = undefined;
      syncDue = Infinity;
      if (!app.owner() || (!visible() && !hasChanges())) return;
      syncing = true;
      const follows = [...pendingFollows].slice(0,32);
      const checks = [...pendingChecks].slice(0,8);
      app.sync({follows,checks}, result => {
        syncing = false;
        syncReady = true;
        if (!app.owner()) return;
        const ok = Array.isArray(result?.follows) && Array.isArray(result?.checks);
        if (ok) {
          for (const [key, value] of follows) {
            if (pendingFollows.get(key) === value) pendingFollows.delete(key);
          }
          for (const [key, value] of checks) {
            if (pendingChecks.get(key) === value) pendingChecks.delete(key);
          }
          overrides.clear();
          for (const pair of [...result.follows,...pendingFollows]) overrides.set(...pair);
          for (const [key, value] of result.checks) {
            if ((cache.get(key)?.checked || 0) < value.checked) cache.set(key,value);
          }
          lsSet('radarFollows',[...overrides]);
          lsSet('radarReleases',[...cache]);
          lsSet('radarPendingFollows',[...pendingFollows]);
          lsSet('radarPendingChecks',[...pendingChecks]);
          syncMessage = '';
        } else {
          syncMessage = result?.error === 'Unknown action' ? 'Update Apps Script to sync Radar.' : 'Radar is offline. Changes will sync when it reconnects.';
        }
        scheduleSync(ok ? (pendingFollows.size || pendingChecks.size ? 1200 : 45000) : 30000);
        refresh();
      });
    },delay);
  }

  function renderArtists(artists) {
    const filter = artistKey(el('radarArtistSearch').value);
    const list = el('radarArtists');
    const names = [...artists.values()].filter(name => !filter || artistKey(name).includes(filter))
      .sort((a,b) => a.localeCompare(b));
    list.replaceChildren();
    for (const name of names) {
      const row = document.createElement('div');
      const remove = button('Unfollow', () => {
        setFollow(name, false);
        el('radarArtistSearch').focus();
      });
      remove.setAttribute('aria-label','Unfollow '+name);
      const label = document.createElement('span');
      label.textContent = name;
      row.append(label, remove);
      list.append(row);
    }
    if (!names.length) list.textContent = filter ? 'No matching followed artists.' : 'Follow an artist to get started.';
  }

  function releaseRow(release) {
    const rec = app.record(release);
    const row = document.createElement('div');
    row.className = 'radar-release';
    const open = button('', () => app.details(rec));
    open.className = 'radar-album';
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    if (release.art) image.src = release.art;
    const text = document.createElement('span');
    const title = document.createElement('b');
    const meta = document.createElement('small');
    title.textContent = release.album;
    const date = new Date(release.date);
    meta.textContent = release.artist+' · '+dateFormat.format(date);
    text.append(title, meta);
    open.append(image, text);
    const saved = app.isSaved(rec);
    const queue = button('', () => app.toggleSaved(rec));
    queue.className = 'radar-bookmark';
    queue.setAttribute('aria-pressed',String(saved));
    queue.disabled = app.pending(rec);
    queue.title = saved ? 'Remove from queue' : 'Add to queue';
    queue.setAttribute('aria-label',queue.title+': '+release.album);
    queue.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3h14v18l-7-5-7 5Z"/></svg>';
    row.append(open, queue);
    return row;
  }

  function render(artists) {
    const list = el('radarReleases');
    const since = releaseCutoff();
    const found = new Map();
    let checked = 0;
    for (const [key] of artists) {
      const entry = cache.get(key);
      if (!entry) continue;
      if (Date.now()-entry.checked < freshness) checked++;
      for (const release of entry.releases) {
        if (!(Date.parse(release.date) >= since) || excludedTitle(release.album)) continue;
        const releaseKey = key+'|'+app.editionBase(release.album);
        if (!found.has(releaseKey) || release.date < found.get(releaseKey).date) found.set(releaseKey, release);
      }
    }
    const releases = [...found.values()];
    const tomorrow = todayUTC()+day;
    const byDate = (a,b) => a.date.localeCompare(b.date);
    const recent = releases.filter(r=>Date.parse(r.date)<tomorrow).sort((a,b)=>byDate(b,a));
    const upcoming = releases.filter(r=>Date.parse(r.date)>=tomorrow).sort(byDate);
    const focused = list.contains(document.activeElement);
    const focusIndex = focused ? [...list.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    const scroll = list.scrollTop;
    list.replaceChildren();
    for (const [label, entries] of [['New releases', recent], ['Upcoming', upcoming]]) {
      if (!entries.length) continue;
      const heading = document.createElement('h3');
      heading.textContent = label;
      list.append(heading,...entries.map(releaseRow));
    }
    list.scrollTop = scroll;
    if (focusIndex >= 0) list.querySelectorAll('button')[focusIndex]?.focus({preventScroll:true});
    if (artists.size && !releases.length && checked === artists.size) list.textContent = 'No recent or upcoming albums and EPs found.';
    const status = el('radarStatus');
    const message = syncMessage || (!artists.size ? 'Follow an artist, or rate an album 80+.' :
      retryAt > Date.now() ? 'Release checks paused. Try again shortly.' :
      checked < artists.size ? 'Checking releases · '+checked+' of '+artists.size+' artists up to date' :
      'Last '+windowDays+' days and upcoming · '+artists.size+' artists followed');
    if(status.textContent!==message)status.textContent=message;
    el('radarManageCount').textContent = String(artists.size);
  }

  async function scan() {
    if (running || !visible() || !syncReady) return;
    const wait = Math.max(retryAt,nextRequestAt)-Date.now();
    if (wait > 0) {
      timer = setTimeout(() => { timer = undefined; scan(); },wait);
      return;
    }
    const candidate = [...followedArtists()].filter(([key])=>Date.now()-(cache.get(key)?.checked || 0)>=freshness)
      .sort((a,b)=>(cache.get(a[0])?.checked || 0)-(cache.get(b[0])?.checked || 0))[0];
    if (!candidate) return;
    running = true;
    const [key,name] = candidate;
    try {
      const query = new URLSearchParams({term:name,entity:'album',attribute:'artistTerm',limit:'100'});
      const response = await fetch('https://itunes.apple.com/search?'+query,{signal:AbortSignal.timeout(12000)});
      if (response.status === 429) retryAt = Date.now()+Math.max(60,Number(response.headers.get('Retry-After')) || 0)*1000;
      if (!response.ok) throw Error('Release lookup failed');
      const data = await response.json();
      if (!Array.isArray(data.results)) throw Error('Missing releases');
      const since = releaseCutoff();
      const releases = data.results.filter(item => {
        return typeof item.artistName === 'string' && item.artistName.length <= 120 && artistKey(item.artistName) === key &&
          typeof item.collectionName === 'string' && item.collectionName.length <= 240 &&
          (Number(item.trackCount) >= 4 || /\s+[-–]\s+ep$/i.test(item.collectionName)) &&
          item.isCompilation !== true && String(item.collectionType || '').toLowerCase() !== 'compilation' &&
          !excludedTitle(item.collectionName) &&
          Date.parse(item.releaseDate) >= since;
      }).map(item=>({
        artist:item.artistName,
        album:item.collectionName.replace(/\s+[-–]\s+EP$/i,''),
        date:item.releaseDate,
        art:/^https:\/\/[^/]+\.mzstatic\.com\//i.test(item.artworkUrl100 || '') ? item.artworkUrl100.slice(0,600) : '',
        url:/^https:\/\/music\.apple\.com\//i.test(item.collectionViewUrl || '') ? item.collectionViewUrl.slice(0,600) : '',
        tracks:Number.isInteger(item.trackCount) && item.trackCount > 0 && item.trackCount <= 1000 ? item.trackCount : null
      }));
      const checked = Date.now();
      const closest = a => Math.abs(Date.parse(a.date)-checked);
      const entry = {checked,releases:releases.sort((a,b)=>closest(a)-closest(b)).slice(0,20)};
      if ((cache.get(key)?.checked || 0) < entry.checked) {
        cache.set(key,entry);
        pendingChecks.set(key,entry);
      }
      for (const [id, check] of pendingChecks) {
        if (Date.now()-check.checked > 7*day) pendingChecks.delete(id);
      }
      lsSet('radarPendingChecks',[...pendingChecks]);
      if (!syncMessage) scheduleSync(5000,true);
      for (const [id, entry] of cache) {
        if (Date.now()-entry.checked > 30*day) cache.delete(id);
      }
      lsSet('radarReleases',[...cache]);
      failures = 0;
    } catch {
      failures++;
      if (failures >= 3) retryAt = Math.max(retryAt,Date.now()+60000);
    } finally {
      running = false;
      nextRequestAt = Date.now()+3300;
      if (visible()) {
        render(followedArtists());
        scan();
      }
    }
  }

  function refresh() {
    tab.hidden = !app.owner();
    const isVisible = visible();
    const opening = isVisible && !wasVisible;
    wasVisible = isVisible;
    if (!isVisible) {
      clearTimeout(timer);
      timer = undefined;
      return;
    }
    scheduleSync(0,opening);
    const artists = followedArtists();
    if (el('radarManage').open) renderArtists(artists);
    render(artists);
    if (timer === undefined) scan();
  }

  el('radarManage').ontoggle = () => {
    if (el('radarManage').open) renderArtists(followedArtists());
  };
  el('radarArtistSearch').oninput = () => renderArtists(followedArtists());
  el('radarFollowForm').onsubmit = event => {
    event.preventDefault();
    const input = el('radarArtistName');
    const name = input.value.trim();
    if (!name) return;
    setFollow(name, true);
    input.value = '';
  };
  document.addEventListener('visibilitychange',() => {
    if (visible()) scheduleSync(0,true);
    refresh();
  });
  addEventListener('online',()=>scheduleSync(0,true));
  return {refresh};
};

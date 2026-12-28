// ============================================================
//  Album Journey — Google Apps Script Backend
//  Paste this entire file into your Sheet's Apps Script editor.
//  Existing installation: keep OWNER_PIN and deploy a new version of the same deployment.
//  New installation: configure OWNER_PIN in Script Properties before deploying.
// ============================================================

// SS_ID removed — using getActiveSpreadsheet() instead

// ---- GET ----
function doGet(e) {
  var params = e ? e.parameter : {};
  var action = params.action || 'all';
  var result;
  try {
    if      (action === 'journey') result = getJourney();
    else if (action === 'past')    result = getPast();
    else if (action === 'discover')result = getDiscover();
    else if (action === 'revisit') result = getRevisit();
    else if (action === 'listens') result = getListens();
    else if (action === 'all')     return jsonTextResponse_(getAllDataJson_());
    else                           result = {error: 'Unknown action: ' + action};
  } catch(err) {
    result = {error: err.message};
  }
  return jsonResponse(result);
}

// ---- POST ----
function doPost(e) {
  var data;
  try { data = JSON.parse(e.postData.contents); }
  catch(err) { return jsonResponse({error: 'Bad JSON'}); }

  if (!data || typeof data !== 'object' || Array.isArray(data)) return jsonResponse({error: 'Expected an object'});
  var action = data.action;
  var result;
  try {
    if      (action === 'suggest')          result = addSuggestion(data);
    else if (action === 'rate')             result = addRating(data);
    else if (action === 'addDiscover')      result = addToDiscover(data);
    else if (action === 'removeDiscover')   result = removeFromDiscover(data);
    else if (action === 'updateSuggestion') result = updateSuggestionStatus(data);
    else if (action === 'verifyPin')        result = verifyPin(data);
    else if (action === 'playHistory')      result = playHistory_(data);
    else if (action === 'quickRate') result = quickRate_(data);
    else if (action === 'rankAlbums') result = rankAlbums_(data);
    else if (action === 'setLibraryVisibility') result = setLibraryVisibility_(data);
    else if (action === 'syncSchedule')     result = syncSchedule_(data);
    else if (action === 'syncRadar')        result = syncRadar_(data);
    else if (action === 'syncDiscoveries')  result = syncDiscoveries_(data);
    else if (action === 'logListen')        result = logListen(data);
    else if (action === 'updateListen')     result = updateListen(data);
    else                                    result = {error: 'Unknown action'};
  } catch(err) {
    result = {error: err.message};
  }
  return jsonResponse(result);
}

// ---- HELPERS ----
function jsonResponse(obj) {
  return jsonTextResponse_(JSON.stringify(obj));
}

function jsonTextResponse_(json) {
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheet(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" not found in spreadsheet');
  return sh;
}

function sheetToObjects(sheet) {
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  return data.slice(1).map(function(row) {
    var obj = {};
    headers.forEach(function(h, i) { obj[h] = row[i]; });
    return obj;
  });
}

// The initial payload is much larger than CacheService's per-value limit, so
// store it in small chunks. The cache keeps ordinary refreshes from rereading
// every sheet while every successful write explicitly clears it.
var ALL_DATA_CACHE_PREFIX = 'albumJourney:all:v5:';
var ALL_DATA_CACHE_TTL = 300; // seconds
// A UTF-16 code unit needs at most three UTF-8 bytes. Leave room under 100 KB.
var ALL_DATA_CACHE_CHUNK_SIZE = 32000;
var ALL_DATA_CACHE_MAX_CHUNKS = 40;

function catalogCacheScope_(cache) {
  var key = ALL_DATA_CACHE_PREFIX + 'scope';
  var scope = cache.get(key);
  if (!scope) {
    scope = Utilities.getUuid();
    cache.put(key, scope, ALL_DATA_CACHE_TTL);
  }
  return ALL_DATA_CACHE_PREFIX + scope + ':';
}

function getAllDataCache_(cache, scope) {
  var manifest = cache.get(scope + 'meta');
  if (!manifest) return null;
  var parts = manifest.split(':');
  var count = Number(parts[1]);
  if (!Number.isInteger(count) || count < 1 || count > ALL_DATA_CACHE_MAX_CHUNKS) return null;
  var keys = [];
  for (var i = 0; i < count; i++) keys.push(scope + parts[0] + ':' + i);
  var chunks = cache.getAll(keys);
  if (keys.some(function(key) { return chunks[key] == null; })) return null;
  return keys.map(function(key) { return chunks[key]; }).join('');
}

function putAllDataCache_(cache, scope, json) {
  var version = Utilities.getUuid();
  var values = {}, offset = 0, count = 0;
  while (offset < json.length) {
    if (count === ALL_DATA_CACHE_MAX_CHUNKS) return;
    var end = Math.min(json.length, offset + ALL_DATA_CACHE_CHUNK_SIZE);
    // Keep both halves of a supplementary Unicode character in one cache entry.
    if (end < json.length && /[\uD800-\uDBFF]/.test(json.charAt(end - 1))) end--;
    values[scope + version + ':' + count++] = json.slice(offset, end);
    offset = end;
  }
  cache.putAll(values, ALL_DATA_CACHE_TTL);
  cache.put(scope + 'meta', version + ':' + count, ALL_DATA_CACHE_TTL);
}

function clearAllDataCache_() {
  SpreadsheetApp.flush();
  // In-flight builders can only publish into the old scope. Its chunks expire.
  CacheService.getScriptCache().remove(ALL_DATA_CACHE_PREFIX + 'scope');
}

function checkPin(pin) {
  var stored = PropertiesService.getScriptProperties().getProperty('OWNER_PIN');
  return stored && String(pin) === String(stored);
}

// ---- DATA READERS ----
function getJourney() {
  var rows = sheetToObjects(getSheet('Journey'));
  return rows
    .filter(function(r) { return r['Day'] || r['Album Name']; })
    .map(function(r) {
      return {
        d:  r['Day'],
        rk: r['Rank Row'],
        ar: r['Artist Name'],
        al: r['Album Name'],
        sc: r['Rating'],
        hd: (r['Heard?'] === 1 || r['Heard?'] === '1') ? 1 : 0,
        th: r['Thoughts'],
        yr: r['Year'],
        wh: r['Why It Matters / Important Songs'],
        tr: r['Important Tracks'],
        ff: r['Fun Fact'],
        au: r['Album URL'],
        id: r['Album ID'],
        im: r['Spotify Album Image URL'],
        rt: r['Runtime'],
        gn: r['Artist Genres'],
        tc: r['Track Count'] || '',
        dt: r['Date'] ? String(r['Date']) : '',
        yt: r['YouTube'],
        am: r['AppleMusicURL'] || ''
      };
    });
}

function getPast() {
  var rows = sheetToObjects(getSheet('Past Albums'));
  return rows
    .filter(function(r) { return r['Artist'] || r['Album']; })
    .map(function(r) {
      var rel = r['Release_Date'] ? String(r['Release_Date']) : '';
      return {
        ar: r['Artist'],
        al: r['Album'],
        id: r['Spotify_Album_ID'],
        au: r['Spotify_Album_URL'],
        yr: rel.substring(0, 4),
        im: r['Album Art URL'],
        am: r['AppleMusicURL'] || '',
        tc: r['Number of Tracks'] || ''
      };
    });
}

function getDiscover() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('DiscoverQueue');
  if (!sh) return [];
  var rows = sheetToObjects(sh);
  return rows
    .filter(function(r) { return r['Artist'] && !r['Rated']; })
    .map(function(r) {
      return {
        ar: r['Artist'],
        al: r['Album'],
        id: r['SpotifyID'] || '',
        im: r['ArtURL'] || '',
        yr: r['Year'] ? String(r['Year']) : ''
      };
    });
}

function getRevisit() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('RevisitRatings');
  if (!sh) return [];
  var rows = sheetToObjects(sh);
  return rows
    .filter(function(r) { return r['AlbumID']; })
    .map(function(r) {
      return {
        id: r['AlbumID'],
        ar: r['Artist'],
        al: r['Album'],
        js: r['JourneyScore'],
        rs: r['RevisitScore'],
        dt: r['DateRated'] ? String(r['DateRated']) : ''
      };
    });
}

function updateSuggestionStatus(data) {
  if (!checkPin(data.pin)) return {error: 'Unauthorized'};
  var sh = getSheet('Suggestions');
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (rows[i][0] === data.artist && rows[i][1] === data.album) {
      sh.getRange(i + 1, 4).setValue(data.status);
      clearAllDataCache_();
      return {ok: true};
    }
  }
  return {error: 'Not found'};
}

function suggestionLink_(value, pattern) {
  var url = String(value || '').trim();
  return pattern.test(url) ? url : '';
}

var SUGGESTION_SPOTIFY_URL = /^https:\/\/open\.spotify\.com\//i;
var SUGGESTION_APPLE_URL = /^https:\/\/music\.apple\.com\//i;
var SUGGESTION_ART_URL = /^https:\/\//i;

function getSuggestions() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Suggestions');
  if (!sh) return [];
  var data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  // addSuggestion stores 10 columns; headers may only cover first 5 — use index fallback
  function col(name, fallback) {
    var i = headers.indexOf(name);
    return i !== -1 ? i : fallback;
  }
  var iArtist = col('Artist', 0);
  var iAlbum  = col('Album',  1);
  var iStatus = col('Status', 3);
  var iArtUrl = col('ArtURL',        5);
  var iYear   = col('Year',          6);
  var iSpUrl  = col('SpotifyURL',    7);
  var iSpId   = col('SpotifyID',     8);
  var iAm     = col('AppleMusicURL', 9);
  return data.slice(1)
    .filter(function(row) {
      var status = String(row[iStatus] || '');
      return row[iArtist] && (!status || status === 'pending');
    })
    .map(function(row) {
      return {
        ar: row[iArtist] || '',
        al: row[iAlbum]  || '',
        im: suggestionLink_(row[iArtUrl], SUGGESTION_ART_URL),
        yr: row[iYear]   ? String(row[iYear]) : '',
        id: row[iSpId]   || '',
        au: suggestionLink_(row[iSpUrl], SUGGESTION_SPOTIFY_URL),
        am: suggestionLink_(row[iAm], SUGGESTION_APPLE_URL)
      };
    });
}

function getAllData() {
  return JSON.parse(getAllDataJson_());
}

function getAllDataJson_() {
  var cache = CacheService.getScriptCache();
  var scope = catalogCacheScope_(cache);
  var cached = getAllDataCache_(cache, scope);
  if (cached) return cached;
  var data = {
    hiddenLibrary: hiddenLibrary_(),
    quickRatings: readQuickRatings_(),
    rankings: readRankings_(),
    journey:     getJourney(),
    past:        getPast(),
    discover:    getDiscover(),
    revisit:     getRevisit(),
    suggestions: getSuggestions(),
    listens:     getListens()
  };
  var json = JSON.stringify(data);
  putAllDataCache_(cache, scope, json);
  return json;
}

// ---- LISTENS (diary) ----
// Append-only log of individual listening events. Auto-creates the tab.
var LISTENS_HEADERS = ['Timestamp','AlbumID','Artist','Album','ArtURL','Year',
  'Reaction','Score','FavoriteTrack','Note','Source','Confidence','PrevScore','RevisitFlag'];

function getListensSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Listens');
  if (!sh) {
    sh = ss.insertSheet('Listens');
    sh.appendRow(LISTENS_HEADERS);
  }
  return sh;
}

function getListens() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Listens');
  if (!sh) return [];
  var rows = sheetToObjects(sh);
  return rows
    .filter(function(r) { return r['Timestamp']; })
    .map(function(r) {
      return {
        ts: String(r['Timestamp']),
        id: r['AlbumID'] || '',
        ar: r['Artist'] || '',
        al: r['Album'] || '',
        im: r['ArtURL'] || '',
        yr: r['Year'] ? String(r['Year']) : '',
        rx: r['Reaction'] || '',
        sc: (r['Score'] === '' || r['Score'] == null) ? null : Number(r['Score']),
        ft: r['FavoriteTrack'] || '',
        nt: r['Note'] || '',
        so: r['Source'] || '',
        cf: r['Confidence'] || '',
        ps: (r['PrevScore'] === '' || r['PrevScore'] == null) ? null : Number(r['PrevScore']),
        rv: r['RevisitFlag'] ? 1 : 0
      };
    });
}

function isRecentListenDuplicate_(sheet, timestamp, albumId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  var rowsToCheck = Math.min(lastRow - 1, 50);
  var startRow = lastRow - rowsToCheck + 1;
  var rows = sheet.getRange(startRow, 1, rowsToCheck, 2).getValues();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][0]) === String(timestamp) && String(rows[i][1]) === String(albumId || '')) return true;
  }
  return false;
}

function logListen(data) {
  if (!checkPin(data.pin)) return {error: 'Unauthorized'};
  var score = Number(data.score);
  if (!isFinite(score) || score < 1 || score > 100 || Math.floor(score) !== score) {
    return {error: 'A whole-number score from 1 to 100 is required'};
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sh = getListensSheet_();
    var ts = data.ts || new Date().toISOString();
    // Only an immediate retry can share this client-generated timestamp. Checking
    // the recent tail avoids downloading the entire growing listen history.
    if (isRecentListenDuplicate_(sh, ts, data.albumId)) return {ok: true, duplicate: true, ts: ts};
    sh.appendRow([
      ts,
      data.albumId || '',
      data.artist || '',
      data.album || '',
      data.artUrl || '',
      data.year || '',
      data.reaction || '',
      score,
      data.favTrack || '',
      data.note || '',
      data.source || '',
      data.confidence || '',
      (data.prevScore === 0 || data.prevScore) ? data.prevScore : '',
      data.revisitFlag ? 1 : ''
    ]);
    if (data.source === 'discover') markDiscoverRated(data.albumId, data.artist, data.album);
    clearAllDataCache_();
    return {ok: true, ts: ts};
  } finally {
    lock.releaseLock();
  }
}

// Enrich a just-logged listen (score, favorite track, note, revisit flag, reaction)
function updateListen(data) {
  if (!checkPin(data.pin)) return {error: 'Unauthorized'};
  var score = Number(data.score);
  if (!isFinite(score) || score < 1 || score > 100 || Math.floor(score) !== score) {
    return {error: 'A whole-number score from 1 to 100 is required'};
  }
  var sh = getListensSheet_();
  var count = sh.getLastRow() - 1;
  var rows = count > 0 ? sh.getRange(2, 1, count, 2).getValues() : [];
  var COL = {reaction: 7, score: 8, favTrack: 9, note: 10, revisitFlag: 14};
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][0]) === String(data.ts) && String(rows[i][1]) === String(data.albumId || '')) {
      if ('reaction'    in data) sh.getRange(i + 2, COL.reaction).setValue(data.reaction || '');
      sh.getRange(i + 2, COL.score).setValue(score);
      if ('favTrack'    in data) sh.getRange(i + 2, COL.favTrack).setValue(data.favTrack || '');
      if ('note'        in data) sh.getRange(i + 2, COL.note).setValue(data.note || '');
      if ('revisitFlag' in data) sh.getRange(i + 2, COL.revisitFlag).setValue(data.revisitFlag ? 1 : '');
      clearAllDataCache_();
      return {ok: true};
    }
  }
  return {error: 'Listen not found'};
}

function verifyPin(data) {
  return checkPin(data.pin) ? {ok: true} : {error: 'Unauthorized'};
}

// ---- WRITERS ----
function addSuggestion(data) {
  // Public — no PIN required
  if (typeof data.artist !== 'string' || !data.artist.trim() ||
      typeof data.album !== 'string' || !data.album.trim()) return {error: 'Artist and album required'};
  // appendRow interprets leading equals signs as spreadsheet formulas.
  function literal(value) {
    return String(value == null ? '' : value).replace(/^=/, "'=");
  }
  var spotifyUrl = suggestionLink_(data.spotifyUrl, SUGGESTION_SPOTIFY_URL);
  var match = spotifyUrl.match(/album\/([A-Za-z0-9]+)/);
  getSheet('Suggestions').appendRow([
    literal(data.artist),
    literal(data.album),
    new Date().toLocaleDateString('en-US'),
    'pending',
    literal(data.notes),
    suggestionLink_(data.artUrl, SUGGESTION_ART_URL),
    literal(data.year),
    spotifyUrl,
    match ? match[1] : '',
    suggestionLink_(data.amUrl, SUGGESTION_APPLE_URL)
  ]);
  clearAllDataCache_();
  return {ok: true};
}

function addRating(data) {
  // Backward-compatible endpoint: legacy clients now append to the same
  // immutable listen history instead of overwriting RevisitRatings.
  data.source = data.source || 'manual';
  if (data.prevScore == null || data.prevScore === '') data.prevScore = data.journeyScore;
  return logListen(data);
}

function addToDiscover(data) {
  if (!checkPin(data.pin)) return {error: 'Unauthorized'};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('DiscoverQueue');
  if (!sh) {
    sh = ss.insertSheet('DiscoverQueue');
    sh.appendRow(['Artist','Album','SpotifyID','ArtURL','Year','DateAdded','Rated']);
  }
  sh.appendRow([
    data.artist  || '',
    data.album   || '',
    data.id      || '',
    data.im      || '',
    data.yr      || '',
    new Date().toLocaleDateString('en-US'),
    ''
  ]);
  clearAllDataCache_();
  return {ok: true};
}

function removeFromDiscover(data) {
  if (!checkPin(data.pin)) return {error: 'Unauthorized'};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('DiscoverQueue');
  if (!sh) return {error: 'DiscoverQueue tab not found'};
  var rows = sh.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (rows[i][0] === data.artist && rows[i][1] === data.album) {
      sh.deleteRow(i + 1);
      clearAllDataCache_();
      return {ok: true};
    }
  }
  return {error: 'Album not found in queue'};
}

function markDiscoverRated(id, artist, album) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('DiscoverQueue');
  if (!sh) return;
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if ((id && String(rows[i][2]) === String(id)) ||
        (rows[i][0] === artist && rows[i][1] === album)) {
      sh.getRange(i + 1, 7).setValue('Y');
      return;
    }
  }
}

// ---- APPLE MUSIC BATCH ENRICHMENT ----
// Run enrichJourneyWithAppleMusic() then enrichPastAlbumsWithAppleMusic()
// from the Apps Script editor. Re-run if it times out — it skips already-filled rows.

// Run testEnrichFirstRow() first to confirm auth works, then run the full enrichment.
function testEnrichFirstRow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Journey');
  var data = sh.getDataRange().getValues();
  Logger.log('Journey headers: ' + JSON.stringify(data[0]));
  var aIdx = data[0].indexOf('Artist Name');
  var alIdx = data[0].indexOf('Album Name');
  Logger.log('artistCol idx=' + aIdx + '  albumCol idx=' + alIdx);
  var artist = String(data[1][aIdx] || '').trim();
  var album  = String(data[1][alIdx] || '').trim();
  Logger.log('Testing row 2: ' + artist + ' — ' + album);
  var url = 'https://itunes.apple.com/search?term=' +
    encodeURIComponent(artist + ' ' + album) + '&entity=album&limit=3&country=us';
  var resp = UrlFetchApp.fetch(url, {muteHttpExceptions: true});
  var res  = JSON.parse(resp.getContentText());
  Logger.log('iTunes returned ' + (res.results ? res.results.length : 0) + ' results');
  if (res.results && res.results.length) {
    Logger.log('Apple Music URL: ' + res.results[0].collectionViewUrl);
    Logger.log('Artwork URL: ' + (res.results[0].artworkUrl100 || '').replace('100x100bb','600x600bb'));
  }
}

// Enriches a sheet with Apple Music URLs AND album artwork URLs in a single pass.
// imageCol: the sheet column name to write artwork into (may already exist but be empty).
function enrichSheet_(sheetName, artistCol, albumCol, imageCol) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(sheetName);
  if (!sh) { Logger.log('Sheet not found: ' + sheetName); return; }
  var data = sh.getDataRange().getValues();
  var headers = data[0];

  var aIdx  = headers.indexOf(artistCol);
  var alIdx = headers.indexOf(albumCol);
  if (aIdx === -1 || alIdx === -1) {
    Logger.log('ERROR: Column not found. artistCol="' + artistCol + '" idx=' + aIdx +
               '  albumCol="' + albumCol + '" idx=' + alIdx);
    Logger.log('Available headers: ' + JSON.stringify(headers));
    return;
  }

  // Apple Music column — add if missing
  var amIdx = headers.indexOf('AppleMusicURL');
  if (amIdx === -1) {
    amIdx = headers.length;
    sh.getRange(1, amIdx + 1).setValue('AppleMusicURL');
    SpreadsheetApp.flush();
    Logger.log('Added AppleMusicURL column at col ' + (amIdx + 1));
  }

  // Image column — use existing column by name; do not add new column
  var imIdx = imageCol ? headers.indexOf(imageCol) : -1;

  Logger.log(sheetName + ': aIdx=' + aIdx + ' alIdx=' + alIdx +
             ' amIdx=' + amIdx + ' imIdx=' + imIdx + ' rows=' + (data.length - 1));

  var enriched = 0, skipped = 0, errors = 0;
  var deadline = new Date().getTime() + 5 * 60 * 1000;

  for (var i = 1; i < data.length; i++) {
    if (new Date().getTime() > deadline) {
      Logger.log('Time limit. Enriched ' + enriched + '. Re-run to continue.');
      break;
    }
    var artist = String(data[i][aIdx]  || '').trim();
    var album  = String(data[i][alIdx] || '').trim();
    if (!artist || !album) { skipped++; continue; }

    var existingAm = String(data[i][amIdx] || '').trim();
    var existingIm = (imIdx >= 0) ? String(data[i][imIdx] || '').trim() : '';
    // Skip row only if both columns are already filled
    if (existingAm && (imIdx < 0 || existingIm)) { skipped++; continue; }

    try {
      var url = 'https://itunes.apple.com/search?term=' +
        encodeURIComponent(artist + ' ' + album) +
        '&entity=album&limit=3&country=us';
      var resp = UrlFetchApp.fetch(url, {muteHttpExceptions: true});
      var body = resp.getContentText();
      if (resp.getResponseCode() === 429 || body.indexOf('{') !== 0) {
        Logger.log('Rate limited at row ' + (i+1) + '. Sleeping 8s...');
        Utilities.sleep(8000);
        errors++;
        continue;
      }
      var res = JSON.parse(body);

      var amUrl = '', artUrl = '';
      if (res.results && res.results.length) {
        var best = null;
        for (var j = 0; j < res.results.length; j++) {
          var r = res.results[j];
          var aMatch = r.artistName.toLowerCase().replace(/[^a-z0-9]/g,'').indexOf(
            artist.toLowerCase().replace(/[^a-z0-9]/g,'')) >= 0;
          var lMatch = r.collectionName.toLowerCase().replace(/[^a-z0-9]/g,'').indexOf(
            album.toLowerCase().replace(/[^a-z0-9]/g,'')) >= 0;
          if (aMatch && lMatch) { best = r; break; }
        }
        if (!best) best = res.results[0];
        amUrl  = best.collectionViewUrl || '';
        artUrl = (best.artworkUrl100 || '').replace('100x100bb', '600x600bb');
      }

      if (!existingAm) sh.getRange(i + 1, amIdx + 1).setValue(amUrl);
      if (imIdx >= 0 && !existingIm) sh.getRange(i + 1, imIdx + 1).setValue(artUrl);
      enriched++;
      if (enriched % 10 === 0) Logger.log('Progress: enriched ' + enriched);
      Utilities.sleep(800);
    } catch(e) {
      Logger.log('Error row ' + (i+1) + ': ' + e);
      errors++;
    }
  }
  Logger.log(sheetName + ' done. Enriched:' + enriched + ' Skipped:' + skipped + ' Errors:' + errors);
}

// Fills AppleMusicURL + Spotify Album Image URL for all Journey albums
function enrichJourneyWithAppleMusic() {
  enrichSheet_('Journey', 'Artist Name', 'Album Name', 'Spotify Album Image URL');
}

// Fills AppleMusicURL + Album Art URL for all Past Albums
function enrichPastAlbumsWithAppleMusic() {
  enrichSheet_('Past Albums', 'Artist', 'Album', 'Album Art URL');
}

// Owner-only. Never include playlist history in the public GET or catalog cache.
var DISCOVERY_COLUMNS = ['Track ID','Song','Artist','Album','Spotify album ID','Artwork',
  'Plays','First observed','Last observed','Status','Events (internal)'];

function discoveryText_(value) {
  var text = String(value || '').slice(0,500);
  return /^\s*[=+@-]/.test(text) ? "'" + text : text;
}

// Merge exact history timestamps first. A live observation is a provisional
// [start,end] interval; reconcile overlapping devices and later history imports.
function mergeDiscoveryEvents_(oldEvents, incoming) {
  var exact = new Set(), live = [];
  oldEvents.concat(incoming).forEach(function(pair) {
    var t = pair[0], end = pair[1];
    if (!Number.isSafeInteger(t) || t <= 0 || t > Date.now()+60000) throw Error('Invalid discovery date');
    if (!end) exact.add(t);
    else if (Number.isSafeInteger(end) && end >= t && end-t <= 86400000) live.push(pair);
    else throw Error('Invalid playback interval');
  });
  var events = Array.from(exact).map(function(t){return [t];});
  live.sort(function(a,b){return a[0]-b[0];});
  var last;
  live.forEach(function(pair){
    if (last && pair[0]-last[0]<15000) return;
    last=pair;
    if (!events.some(function(e){return e.length===1 && e[0]>=pair[0]-10000 && e[0]<=pair[1]+20000;}))
      events.push(pair);
  });
  return events.sort(function(a,b){return b[0]-a[0];});
}

function syncDiscoveries_(data) {
  if (!checkPin(data.pin)) return {error:'Unauthorized'};
  if (!Array.isArray(data.rows)) return {error:'Invalid discoveries'};
  var lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss=SpreadsheetApp.getActiveSpreadsheet();
    var sheet=ss.getSheetByName('Playlist Discoveries');
    if (!sheet) {
      sheet=ss.insertSheet('Playlist Discoveries');
      sheet.appendRow(DISCOVERY_COLUMNS);
      sheet.setFrozenRows(1);
      sheet.hideColumns(11);
    }
    var values=sheet.getDataRange().getValues();
    if (JSON.stringify(values.shift())!==JSON.stringify(DISCOVERY_COLUMNS))
      return {error:'Unexpected Playlist Discoveries columns'};
    var rows=new Map(), dismissed=new Set(), changed=false;
    values.forEach(function(row) {
      if(!row[0] || rows.has(String(row[0])))throw Error('Check Playlist Discoveries track IDs');
      rows.set(String(row[0]),row);
      if(row[9]==='Dismissed')dismissed.add(row[4]);
    });
    data.rows.forEach(function(d){
      if(!/^[a-zA-Z0-9]{22}$/.test(d.track) || !/^[a-zA-Z0-9]{22}$/.test(d.albumId) ||
         !Array.isArray(d.events) || !d.song || !d.album) throw Error('Invalid discovery');
      var row=rows.get(d.track);
      var events=mergeDiscoveryEvents_(row ? JSON.parse(row[10]) : [], d.events);
      if(!row && events.length<3)return;
      if(!row){
        row=[d.track,discoveryText_(d.song),discoveryText_(d.artist),discoveryText_(d.album),
          d.albumId,/^https:\/\/i\.scdn\.co\//.test(d.art)?d.art:''];
        rows.set(d.track,row);
      }
      if(d.dismissed) dismissed.add(row[4]);
      var json=JSON.stringify(events);
      if(row[10]!==json){
        row[6]=events.length;
        row[7]=new Date(events[events.length-1][0]);
        row[8]=new Date(events[0][0]);
        row[10]=json;
        changed=true;
      }
    });
    var queued=new Set(getDiscover().map(function(r){return r.id;}));
    var rated=new Set(getListens().filter(function(r){return r.sc!=null;}).map(function(r){return r.id;}));
    getJourney().forEach(function(r){if(r.sc!=='' && r.sc!=null)rated.add(r.id);});
    getRevisit().forEach(function(r){if(r.rs!=='' && r.rs!=null)rated.add(r.id);});
    var output=[];
    rows.forEach(function(row){
      var id=row[4];
      var status=rated.has(id)||row[9]==='Rated'?'Rated':dismissed.has(id)?'Dismissed':queued.has(id)?'Queued':'Suggested';
      if(row[9]!==status){row[9]=status;changed=true;}
      output.push({track:row[0],song:row[1],artist:row[2],album:row[3],albumId:id,
        art:row[5],status:status,events:JSON.parse(row[10])});
    });
    if(changed){
      var out=Array.from(rows.values()).map(function(row){
        // Sheets strips a leading apostrophe when reading a text cell back.
        [1,2,3].forEach(function(col){row[col]=discoveryText_(row[col]);});
        return row;
      });
      if(out.length+1>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),out.length+1-sheet.getMaxRows());
      sheet.getRange(2,1,out.length,DISCOVERY_COLUMNS.length).setValues(out);
      sheet.getRange(2,8,out.length,2).setNumberFormat('yyyy-mm-dd hh:mm');
      SpreadsheetApp.flush();
    }
    return {ok:true,discoveries:output};
  } finally { lock.releaseLock(); }
}

// Only the owner can read or update the plan. Compare revisions under the
// same lock so a stale device cannot replace a newer plan.
function syncSchedule_(data) {
  if (!checkPin(data.pin)) return {error:'Unauthorized'};
  var lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss=SpreadsheetApp.getActiveSpreadsheet();
    var sheet=ss.getSheetByName('Spin Tracker Schedule');
    var marker='Spin Tracker schedule v1';
    if (sheet && sheet.getRange('A1').getValue()!==marker)
      return {error:'Unexpected sheet format'};
    var row=sheet ? sheet.getRange('A2:B2').getValues()[0] : [0,''];
    var rev=Number(row[0]);
    var result={revision:rev,plan:row[1]?JSON.parse(row[1]):null};
    if (!data.plan) return result;
    if (data.revision!==rev) return Object.assign(result,{conflict:true});
    var plan=data.plan, raw=JSON.stringify(plan);
    if (!plan.options || !Array.isArray(plan.order) || plan.order.length>30 ||
        !Array.isArray(plan.queue) || !Array.isArray(plan.heard) || raw.length>49000)
      return {error:'Invalid or oversized schedule'};
    if (!sheet) {
      sheet=ss.insertSheet('Spin Tracker Schedule');
      sheet.getRange('A1:B1').setValues([[marker,'Plan']]);
    }
    sheet.getRange('A2:B2').setValues([[rev+1,raw]]);
    SpreadsheetApp.flush();
    return {revision:rev+1};
  } finally { lock.releaseLock(); }
}

// Radar preferences and release results are owner-only.
function syncRadar_(data) {
  if (!checkPin(data.pin)) return {error:'Unauthorized'};
  var follows = data.follows || [], checks = data.checks || [];
  var now = Date.now(), day = 86400000, future = now + 5*60000;
  function keyOf(name) { return name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '); }
  function validEntry(pair) {
    return Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' &&
      pair[0].length > 0 && pair[0].length <= 240 && pair[1] && typeof pair[1] === 'object';
  }
  if (!Array.isArray(follows) || follows.length > 32 || !follows.every(function(pair) {
    if (!validEntry(pair)) return false;
    var pref = pair[1];
    return typeof pref.name === 'string' && pref.name.length <= 120 && keyOf(pref.name) === pair[0] &&
      typeof pref.follow === 'boolean' && Number.isSafeInteger(pref.at) && pref.at >= 0 && pref.at <= future;
  })) return {error:'Invalid Radar follows'};
  if (!Array.isArray(checks) || checks.length > 8 || !checks.every(function(pair) {
    if (!validEntry(pair)) return false;
    var check = pair[1];
    return Number.isSafeInteger(check.checked) && check.checked > 0 && check.checked <= future &&
      Array.isArray(check.releases) && check.releases.length <= 20 && check.releases.every(function(r) {
        return r && typeof r.artist === 'string' && r.artist.length <= 120 && keyOf(r.artist) === pair[0] &&
          typeof r.album === 'string' && r.album.length > 0 && r.album.length <= 240 &&
          typeof r.date === 'string' && r.date.length <= 32 && Number.isFinite(Date.parse(r.date)) &&
          typeof r.art === 'string' && r.art.length <= 600 && (!r.art || /^https:\/\/[^/]+\.mzstatic\.com\//i.test(r.art)) &&
          typeof r.url === 'string' && r.url.length <= 600 && (!r.url || /^https:\/\/music\.apple\.com\//i.test(r.url)) &&
          (r.tracks === null || (Number.isInteger(r.tracks) && r.tracks > 0 && r.tracks <= 1000));
      });
  })) return {error:'Invalid Radar releases'};

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('Spin Tracker Radar');
    var marker = 'Spin Tracker Radar v1';
    if (sheet && sheet.getRange('A1').getValue() !== marker) return {error:'Unexpected Radar sheet format'};
    var records = new Map(), changed = new Map();
    var lastRow = sheet ? sheet.getLastRow() : 1;
    if (lastRow > 1) {
      sheet.getRange(2,1,lastRow-1,1).getValues().forEach(function(row,i) {
        var value = JSON.parse(row[0]);
        records.set(value[0], {row:i+2, follow:value[1], check:value[2]});
      });
    }
    function merge(pair, field, time) {
      var key = pair[0], next = pair[1];
      var record = records.get(key) || {row:++lastRow};
      if (record[field] && record[field][time] >= next[time]) return;
      record[field] = next;
      records.set(key,record);
      changed.set(key,record);
    }
    follows.forEach(function(pair){
      var p=pair[1];
      merge([pair[0],{name:p.name,follow:p.follow,at:p.at}],'follow','at');
    });
    checks.forEach(function(pair){
      var c=pair[1];
      merge([pair[0],{checked:c.checked,releases:c.releases.map(function(r){
        return {artist:r.artist,album:r.album,date:r.date,art:r.art,url:r.url,tracks:r.tracks};
      })}],'check','checked');
    });
    if (changed.size) {
      if (!sheet) {
        sheet = ss.insertSheet('Spin Tracker Radar');
        sheet.getRange('A1').setValue(marker);
      }
      if (lastRow > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(),lastRow-sheet.getMaxRows());
      changed.forEach(function(record,key) {
        sheet.getRange(record.row,1).setValue(JSON.stringify([key,record.follow || null,record.check || null]));
      });
      SpreadsheetApp.flush();
    }
    var snapshot = {follows:[], checks:[]};
    records.forEach(function(record,key){
      if (record.follow) snapshot.follows.push([key,record.follow]);
      if (record.check && record.check.checked > now-7*day) snapshot.checks.push([key,record.check]);
    });
    return snapshot;
  } finally { lock.releaseLock(); }
}

// Add an hourly time-driven trigger for this function in the bound spreadsheet.
// This archive is separate from ratings and never included in getAllData().
function hourlySpotifyHistory() {
  var result=historyLocked_({op:'timer'});
  if(result.error)throw Error(result.error);
}

function playHistory_(data) {
  if(!checkPin(data.pin))return {error:'Unauthorized'};
  if(!['connect','disable','status','recent'].includes(data.op))return {error:'Unknown history action'};
  return historyLocked_(data);
}

function historyLocked_(data) {
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))return {error:'History is busy. Try again shortly.'};
  try {
    var props=PropertiesService.getScriptProperties();
    var config=JSON.parse(props.getProperty('SPIN_HISTORY')||'{}');
    if(data.op==='disable'){
      props.deleteProperty('SPIN_HISTORY');
      return {enabled:false};
    }
    if(data.op==='connect'){
      if(!/^[a-zA-Z0-9]{32}$/.test(data.cid) || !data.code || !data.verifier)
        return {error:'Reconnect Spotify to enable history.'};
      var token=historyToken_({grant_type:'authorization_code',client_id:data.cid,
        code:data.code,code_verifier:data.verifier,redirect_uri:'https://augusta-24.github.io/AlbumTracker/'});
      if(!token.refresh_token || token.scope!=='user-read-recently-played')
        return {error:'Approve only listening history and try again.'};
      config={cid:data.cid,refresh:token.refresh_token};
      props.setProperty('SPIN_HISTORY',JSON.stringify(config));
    }
    if(!config.refresh)return {enabled:false};
    if(data.op==='timer' || data.op==='connect'){
      var now=Date.now();
      if(now<(config.retry||0))return {enabled:true,warning:config.warning};
      try{
        var auth=token || historyToken_({grant_type:'refresh_token',client_id:config.cid,refresh_token:config.refresh});
        if(auth.refresh_token)config.refresh=auth.refresh_token;
        var response=UrlFetchApp.fetch('https://api.spotify.com/v1/me/player/recently-played?limit=50',{
          headers:{Authorization:'Bearer '+auth.access_token},muteHttpExceptions:true});
        if(response.getResponseCode()===429){
          var headers=response.getHeaders();
          config.retry=now+Math.max(60,Number(headers['Retry-After']||headers['retry-after'])||3600)*1000;
          throw Error('Spotify rate limit. Waiting to retry.');
        }
        if(response.getResponseCode()!==200)throw Error('Spotify history unavailable. Check the connection.');
        historyRows_(JSON.parse(response.getContentText()).items,false);
        config.last=now;
        if(data.op==='timer')config.timer=now;
        delete config.warning;
        delete config.retry;
      }catch(err){
        config.warning=config.retry>now?'Spotify rate limit. Waiting to retry.':'History sync failed. Check the trigger and reconnect if needed.';
      }
      props.setProperty('SPIN_HISTORY',JSON.stringify(config));
      if(config.warning && data.op==='timer')return {error:config.warning};
    }
    var result={enabled:true,last:config.last,timer:config.timer,warning:config.warning};
    if(data.op==='recent')result.rows=historyRows_(data.rows||[],true);
    return result;
  } catch(err){return {error:'History unavailable. Check the Apps Script deployment and Spotify connection.'};}
  finally {lock.releaseLock();}
}

function historyToken_(payload){
  var res=UrlFetchApp.fetch('https://accounts.spotify.com/api/token',{method:'post',payload:payload,muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw Error('Spotify authorization failed');
  var token=JSON.parse(res.getContentText());
  if(!token.access_token)throw Error('No access token');
  return token;
}

// Store only compact track metadata. Rows use UTC years and exact play times.
function historyRows_(items,read){
  if(!Array.isArray(items)||items.length>50)throw Error('Invalid plays');
  var ss=SpreadsheetApp.getActiveSpreadsheet(),now=Date.now(),cutoff=now-14*86400000;
  var year=new Date(now).getUTCFullYear(),groups={},out=[];
  var columns=['Played UTC','Track ID','Track','Artist','Album ID','Album','Type','Year','Tracks','Artwork','Playlist URI'];
  function safe(v){return String(v||'').replace(/^[=+@-]/,"'$&").slice(0,350);}
  if(read){
    groups[year]=[];
    groups[new Date(cutoff).getUTCFullYear()]=[];
  }
  items.forEach(function(item){
    var t=item.track,a=t&&t.album,at=Date.parse(item.played_at);
    if(!a||!a.id||!t.id||t.is_local||!Number.isFinite(at)||at>now+60000)return;
    var y=new Date(at).getUTCFullYear();
    if(y<year-1 || y>year)return;
    var ctx=(item.context||{}).uri||'';
    var image=((a.images||[])[0]||{}).url||'';
    (groups[y]||(groups[y]=[])).push([new Date(at).toISOString(),safe(t.id),safe(t.name),
      safe(((a.artists||[])[0]||{}).name),safe(a.id),safe(a.name),safe(a.album_type),
      safe(String(a.release_date||'').slice(0,4)),Number(a.total_tracks)||0,
      /^https:\/\/i\.scdn\.co\//.test(image)?safe(image):'',/^spotify:playlist:[a-zA-Z0-9]+$/.test(ctx)?ctx:'']);
  });
  Object.keys(groups).forEach(function(y){
    var name='Spotify Plays '+y, sheet=ss.getSheetByName(name), incoming=groups[y];
    if(!sheet && !incoming.length)return;
    if(!sheet){
      sheet=ss.insertSheet(name);
      sheet.appendRow(columns);
      sheet.setFrozenRows(1);
    }
    if(sheet.getRange('A1').getValue()!==columns[0])throw Error('Unexpected sheet format');
    var last=sheet.getLastRow(), count=Math.min(500,last-1);
    var rows=count?sheet.getRange(last-count+1,1,count,columns.length).getValues():[];
    var keys=new Set(rows.map(function(r){return new Date(r[0]).toISOString()+'|'+r[1];}));
    var added=incoming.sort(function(a,b){return a[0].localeCompare(b[0]);}).filter(function(r){
      var k=r[0]+'|'+r[1];
      if(keys.has(k))return false;
      keys.add(k);return true;
    });
    if(added.length){
      if(last+added.length>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),1000);
      var range=sheet.getRange(last+1,1,added.length,columns.length);
      range.setNumberFormat('@');
      range.setValues(added);
      SpreadsheetApp.flush();
    }
    if(read)out=out.concat(rows,added);
  });
  return out.filter(function(r){return new Date(r[0]).getTime()>=cutoff;})
    .sort(function(a,b){return new Date(b[0])-new Date(a[0]);}).slice(0,500);
}

// A library preference only. Never modify source albums or listening events.
function hiddenLibrary_(){
  var sheet=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Spin Tracker Library');
  if(!sheet || sheet.getRange('A1').getValue()!=='Hidden album keys v1')return [];
  return JSON.parse(sheet.getRange('A2').getValue() || '[]');
}
function setLibraryVisibility_(data){
  if(!checkPin(data.pin))return {error:'Unauthorized'};
  if(!Array.isArray(data.changes) || !data.changes.every(function(pair){
    return Array.isArray(pair) && typeof pair[0]==='string' && /^(sp|nm):/.test(pair[0]) && typeof pair[1]==='boolean';
  }))return {error:'Invalid library changes'};
  var lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try{
    var ss=SpreadsheetApp.getActiveSpreadsheet(), sheet=ss.getSheetByName('Spin Tracker Library');
    if(sheet && sheet.getRange('A1').getValue()!=='Hidden album keys v1')return {error:'Unexpected library format'};
    var keys=new Set(hiddenLibrary_());
    data.changes.forEach(function(pair){if(pair[1])keys.add(pair[0]);else keys.delete(pair[0]);});
    var hidden=Array.from(keys), raw=JSON.stringify(hidden);
    if(raw.length>49000)return {error:'Library preference too large'};
    if(!sheet)sheet=ss.insertSheet('Spin Tracker Library');
    sheet.getRange('A1:A2').setValues([['Hidden album keys v1'],[raw]]);
    clearAllDataCache_();
    return {hiddenLibrary:hidden};
  }finally{lock.releaseLock();}
}

// Standalone library scores. No listen dates, queue edits, or schedule changes.
function readQuickRatings_(){
  var sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Spin Tracker Ratings');
  if(!sh || sh.getRange('A1').getValue()!=='Album key v1')return [];
  var n=sh.getLastRow()-1;
  return n>0?sh.getRange(2,1,n,2).getValues():[];
}
function quickRate_(data){
  if(!checkPin(data.pin))return {error:'Unauthorized'};
  var batch=data.ratings;
  if(!Array.isArray(batch) || !batch.length || batch.length>50 || !batch.every(function(row){
    return Array.isArray(row) && typeof row[0]==='string' && /^(sp|nm):.+$/.test(row[0]) &&
      row[0].length<=500 && Number.isInteger(row[1]) && row[1]>=1 && row[1]<=100;
  }))return {error:'Invalid ratings'};
  var lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try{
    var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=ss.getSheetByName('Spin Tracker Ratings');
    if(sh && sh.getRange('A1').getValue()!=='Album key v1')return {error:'Unexpected ratings sheet'};
    var scores=new Map(readQuickRatings_()), added=[];
    batch.forEach(function(row){
      // Retries are safe, and a second device cannot overwrite an earlier score.
      if(!scores.has(row[0])){scores.set(row[0],row[1]);added.push([row[0],row[1]]);}
    });
    if(!sh){
      sh=ss.insertSheet('Spin Tracker Ratings');
      sh.getRange(1,1,1,2).setValues([['Album key v1','Score']]);
    }
    if(added.length){
      sh.getRange(sh.getLastRow()+1,1,added.length,2).setValues(added);
      clearAllDataCache_();
    }
    return {ratings:batch.map(function(row){return [row[0],scores.get(row[0])];})};
  }finally{lock.releaseLock();}
}

// One current adjustment per album. Never edit the source ratings or listens.
function readRankings_(){
  var sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Spin Tracker Ranks');
  if(!sh || sh.getRange('A1').getValue()!=='Rank key v1')return [];
  var n=sh.getLastRow()-1;
  return n>0?sh.getRange(2,1,n,4).getValues():[];
}
function rankAlbums_(data){
  if(!checkPin(data.pin))return {error:'Unauthorized'};
  var changes=data.changes, seen=new Set();
  if(!Array.isArray(changes) || !changes.length || changes.length>2000 || !changes.every(function(row){
    if(!Array.isArray(row) || row.length!==4 || seen.has(row[0]))return false;
    seen.add(row[0]);
    return typeof row[0]==='string' && /^(sp|nm):.+$/.test(row[0]) && row[0].length<=500 &&
      Number.isInteger(row[1]) && row[1]>=1 && row[1]<=100 &&
      typeof row[2]==='string' && /^base:\d+:\d+:\d+$/.test(row[2]) &&
      Number.isSafeInteger(row[3]) && row[3]>=0;
  }))return {error:'Invalid rank adjustments'};
  var lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try{
    var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=ss.getSheetByName('Spin Tracker Ranks');
    if(sh && sh.getRange('A1').getValue()!=='Rank key v1')return {error:'Unexpected ranks sheet'};
    var rows=readRankings_(), map=new Map(rows.map(function(r){return [r[0],r];}));
    for(var i=0;i<changes.length;i++){
      var row=changes[i], old=map.get(row[0]);
      if(old && old[1]===row[1] && old[2]===row[2])continue;
      if((old?old[3]:0)!==row[3])return {conflict:true,rankings:rows};
      map.set(row[0],[row[0],row[1],row[2],row[3]+1]);
    }
    if(!sh){
      sh=ss.insertSheet('Spin Tracker Ranks');
      sh.getRange(1,1,1,4).setValues([['Rank key v1','Score','Rating source','Revision']]);
    }
    var result=Array.from(map.values());
    sh.getRange(2,1,result.length,4).setValues(result);
    clearAllDataCache_();
    return {rankings:result};
  }finally{lock.releaseLock();}
}

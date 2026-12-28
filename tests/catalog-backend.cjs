const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const entries = new Map();
const cache = {
  put(key, value) { entries.set(key, value); },
  get(key) { return entries.get(key); },
  remove(key) { entries.delete(key); },
  putAll(values) {
    for (const [key, value] of Object.entries(values)) {
      assert(Buffer.byteLength(value) < 100000);
      entries.set(key, value);
    }
  },
  getAll(keys) { return Object.fromEntries(keys.map(key => [key, entries.get(key)])); }
};
let sequence = 0;
const ctx = {
  SpreadsheetApp: {flush() {}},
  CacheService: { getScriptCache: () => cache },
  Utilities: { getUuid: () => String(++sequence) }
};
vm.runInNewContext(fs.readFileSync('Code.gs', 'utf8'), ctx);
const oldScope = ctx.catalogCacheScope_(cache);
const payload = JSON.stringify({ album: '界'.repeat(31989) + '🎵'.repeat(40000) });
ctx.putAllDataCache_(cache, oldScope, payload);
assert.equal(ctx.getAllDataCache_(cache, oldScope), payload);
ctx.clearAllDataCache_();
const freshScope = ctx.catalogCacheScope_(cache);
ctx.putAllDataCache_(cache, oldScope, 'stale');
assert.equal(ctx.getAllDataCache_(cache, freshScope), null);
ctx.putAllDataCache_(cache, freshScope, payload);
const version = cache.get(freshScope + 'meta').split(':')[0];
cache.remove(freshScope + version + ':0');
assert.equal(ctx.getAllDataCache_(cache, freshScope), null);

let suggestion;
ctx.getSheet = () => ({ appendRow(row) { suggestion = Array.from(row); } });
assert(ctx.addSuggestion({artist: '', album: 'Album'}).error);
assert.equal(suggestion, undefined);
assert(ctx.addSuggestion({
  artist: '=Artist', album: 'Album', notes: '=Note', year: 2001,
  spotifyUrl: 'https://open.spotify.com/album/abc',
  amUrl: 'https://example.org/album'
}).ok);
assert.deepEqual(suggestion.slice(4), ["'=Note", '', '2001', 'https://open.spotify.com/album/abc', 'abc', '']);
assert.equal(suggestion[0], "'=Artist");
const oldRow = ['Artist','Album','','pending','','file:cover',2001,'about:blank','','https://music.apple.com.example.org/album'];
ctx.SpreadsheetApp = {getActiveSpreadsheet: () => ({
  getSheetByName: () => ({getDataRange: () => ({getValues: () => [[],oldRow]})})
})};
const [legacy] = ctx.getSuggestions();
assert.equal(legacy.au, '');
assert.equal(legacy.am, '');
assert.equal(legacy.im, '');

let locked = false, flushed = false;
const rows = [Array.from(ctx.LISTENS_HEADERS)];
ctx.LockService = {getScriptLock: () => ({
  waitLock() { assert(!locked); locked = true; },
  releaseLock() { assert(locked); locked = false; }
})};
ctx.SpreadsheetApp.flush = () => { flushed = locked; };
ctx.checkPin = () => true;
ctx.getListensSheet_ = () => ({
  getLastRow: () => rows.length,
  getRange(row, column, count, width) {
    if (count !== undefined) {
      assert.equal(width, 2);
      return {getValues: () => rows.slice(row - 1, row - 1 + count).map(r => r.slice(0, width))};
    }
    return {setValue(value) { rows[row - 1][column - 1] = value; }};
  },
  appendRow(row) { assert(locked); rows.push(row); }
});
const listen = {ts: '2026-01-01', albumId: 'abc', score: 75};
assert(ctx.logListen(listen).ok);
assert(flushed && !locked);
assert(ctx.logListen(listen).duplicate);
assert.equal(rows.length, 2);
assert(ctx.updateListen({...listen, score: 90}).ok);
assert.equal(rows[1][7], 90);
assert(ctx.updateListen({...listen, ts: 'missing'}).error);

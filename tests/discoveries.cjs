// Run with node tests/discoveries.cjs. No Google or Spotify account required.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const data=[],sheet={
  getMaxRows(){return 1000},appendRow(row){data.push(row)},setFrozenRows(){},hideColumns(){},
  getDataRange(){return {getValues(){return structuredClone(data)}}},
  getRange(i){return {setValues(rows){data.splice(i-1,rows.length,...structuredClone(rows))},setNumberFormat(){}}}
};
const ss={getSheetByName(){return data.length?sheet:null},insertSheet(name){
  assert.equal(name,'Playlist Discoveries');return sheet;
}};
const ctx=vm.createContext({
  SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
  PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test'})},
  LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}
});
vm.runInContext(fs.readFileSync('Code.gs','utf8'),ctx);
ctx.getDiscover=()=>[];
ctx.getListens=()=>[];
ctx.getJourney=ctx.getRevisit=()=>[];
const track='x'.repeat(22),albumId='y'.repeat(22),base=1700000000000;
const row={track,albumId,song:'=demo',album:'Album',artist:'Group',events:[[base],[base+60000],[base+120000,base+170000]]};
const sync=(...rows)=>ctx.syncDiscoveries_({pin:'test',rows}).discoveries;
assert.equal(ctx.syncDiscoveries_({pin:'bad',rows:[row]}).error,'Unauthorized');
assert.equal(data.length,0);
assert.equal(sync({...row,events:row.events.slice(0,2)}).length,0);
assert.equal(sync(row)[0].status,'Suggested');
assert.equal(data[1][1],"'=demo");
assert.equal(sync(row)[0].events.length,3);
assert.equal(sync({...row,events:[[base+170000],[base+220000],[base+300000]]})[0].events.length,5);
assert.equal(sync(row)[0].events.length,5);
assert.equal(data.length,2);
assert.equal(data[1][7].getTime(),base);
assert.equal(data[1][8].getTime(),base+300000);
ctx.getDiscover=()=>[{id:albumId}];
assert.equal(sync()[0].status,'Queued');
ctx.getDiscover=()=>[];
assert.equal(sync()[0].status,'Suggested');
assert.equal(sync({...row,dismissed:true})[0].status,'Dismissed');
assert.equal(sync(row)[0].status,'Dismissed');
ctx.getListens=()=>[{id:albumId,sc:85}];
assert.equal(sync()[0].status,'Rated');
console.log('Playlist discovery merge, date, status and owner checks passed');

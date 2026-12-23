const assert=require('node:assert/strict');
const vm=require('node:vm');
const code=require('node:fs').readFileSync('Code.gs','utf8');
let rows=[],sheet,locked=false,clears=0;
const ss={
  getSheetByName:name=>name==='Spin Tracker Ranks'?sheet:null,
  insertSheet(name){
    assert.equal(name,'Spin Tracker Ranks');
    return sheet={
      getLastRow:()=>rows.length,
      getRange:(start,col,n,w)=>({
        getValue:()=>rows[0][0],
        getValues:()=>rows.slice(start-1,start-1+n),
        setValues(data){
          assert(locked);
          assert.equal(w,4);
          assert.equal(n,data.length);
          rows.splice(start-1,n,...data);
        }
      })
    };
  }
};
const ctx={checkPin:p=>p==='test',SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
 clearAllDataCache_(){clears++;},LockService:{getScriptLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})}};
vm.runInNewContext(code.slice(code.indexOf('function readRankings_(')),ctx);
const row=(key,n,rev=0)=>['sp:'+key,n,'base:84:1:1757000000000',rev];
const save=changes=>ctx.rankAlbums_({pin:'test',changes});
const changes=[row('a',85),row('b',85)];
assert(ctx.rankAlbums_({pin:'wrong',changes}).error);
for(const bad of [[],[row('a',85.5)],[row('a',0)],[row('a',101)],[row('a',84),row('a',85)]])assert(save(bad).error);
assert.equal(rows.length,0);
assert.equal(save(changes).rankings.length,2);
assert.equal(save(changes).rankings[0][3],1);
assert(save([row('b',88,1),row('a',87)]).conflict);
assert.equal(ctx.readRankings_()[1][1],85);
assert.equal(save([row('a',88,1)]).rankings[0][3],2);
assert.equal(ctx.readRankings_()[1][1],85);
assert(!locked && clears);
console.log('Rank validation, ties, authorization, retry and conflict checks passed');

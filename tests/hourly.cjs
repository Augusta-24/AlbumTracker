const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const props=new Map(),data=[],requests=[];
const sheet={
  getMaxRows:()=>1000,getLastRow:()=>data.length,
  appendRow:r=>data.push(r),setFrozenRows(){},
  getRange:(n,c,len)=>({
    getValue:()=>data[0][0],getValues:()=>data.slice(n-1,n-1+len),
    setNumberFormat(){},setValues(rows){data.push(...rows)}
  })
};
const ss={getSheetByName:()=>data.length?sheet:null,insertSheet:()=>sheet};
const now=Date.now(),track={id:'test',name:'=text',album:{name:'Album',id:'album',album_type:'album'}};
const play=t=>({track,played_at:new Date(t).toISOString(),context:{uri:'spotify:playlist:abc'}});
const plays=[play(now),play(now-1000)];
let limited=false;
const ctx=vm.createContext({
  SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  UrlFetchApp:{fetch(url,opt){
    requests.push(url);
    const auth=url.includes('/api/token');
    return {getResponseCode:()=>!auth&&limited?429:200,getHeaders:()=>({'Retry-After':'120'}),
      getContentText:()=>JSON.stringify(auth?{refresh_token:'secret',access_token:'access',scope:'user-read-recently-played'}:{items:plays})};
  }}
});
vm.runInContext(fs.readFileSync('Code.gs','utf8'),ctx);
ctx.checkPin=p=>p==='ok';
const call=(op,extra)=>ctx.playHistory_({op,pin:'ok',...extra});
assert(call('recent',{pin:'bad'}).error);
assert.equal(call('status').enabled,false);
assert(call('connect',{cid:'a'.repeat(32),verifier:'v',code:'c'}).enabled);
assert.equal(data.length,3);
assert.equal(data[1][2],"'=text");
ctx.hourlySpotifyHistory();
assert(call('status').timer);
assert(!JSON.stringify(call('status')).includes('secret'));
const result=call('recent',{rows:[...plays,play(now-2000)]});
assert.equal(result.rows.length,3);
assert.equal(result.rows[0][10],'spotify:playlist:abc');
limited=true;
assert.throws(()=>ctx.hourlySpotifyHistory(),/rate limit/);
const n=requests.length;
ctx.hourlySpotifyHistory();
assert.equal(requests.length,n);
call('disable');
ctx.hourlySpotifyHistory();
assert.equal(requests.length,n);
assert.equal(data.length,4);
console.log('History authorization, overlap, repeat listens, playlist URI, throttling and disable passed');

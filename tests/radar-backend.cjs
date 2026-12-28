const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('Code.gs','utf8');
let locked = false, sheet;
const rows = [];
const range = (row, column=1, count=1) => {
  const start = row === 'A1' ? 0 : row-1;
  return {
    getValue: () => rows[start] || '',
    getValues: () => rows.slice(start,start+count).map(value => [value]),
    setValue(value) { assert(locked); rows[start] = value; }
  };
};
const context = {
  checkPin: pin => pin === 'owner',
  LockService:{getScriptLock:()=>({
    waitLock(){assert(!locked);locked=true;},
    releaseLock(){assert(locked);locked=false;}
  })},
  SpreadsheetApp:{
    getActiveSpreadsheet:()=>({
      getSheetByName:()=>sheet,
      insertSheet:()=>sheet={
        getRange:range,
        getLastRow:()=>rows.length,
        getMaxRows:()=>1000
      }
    }),
    flush(){assert(locked);}
  }
};
vm.runInNewContext(source.slice(source.indexOf('function syncRadar_('),source.indexOf('// Add an hourly time-driven trigger')),context);
const sync = data => context.syncRadar_({pin:'owner',...data});
const time = Date.now();
const older = ['artist',{name:'Artist',follow:true,at:time-100}];
const newer = ['artist',{name:'Artist',follow:false,at:time}];
const legacy = ['artist',{name:'Artist',follow:true,at:0}];
assert.equal(context.syncRadar_({pin:'guest',follows:[newer]}).error,'Unauthorized');
assert.equal(sync({}).follows.length,0);
assert.equal(sheet,undefined);
assert.equal(sync({follows:[older]}).follows[0][1].follow,true);
assert.equal(sync({follows:[newer]}).follows[0][1].follow,false);
assert.equal(sync({follows:[older,legacy]}).follows[0][1].follow,false);
const release = {
  artist:'Artist',album:'New record',date:new Date(time).toISOString(),
  art:'https://is1-ssl.mzstatic.com/image/record.jpg',
  url:'https://music.apple.com/us/album/record/123',tracks:8
};
const check = ['artist',{checked:time,releases:[release]}];
assert.equal(sync({checks:[check]}).checks[0][1].releases[0].album,'New record');
assert.equal(sync({checks:[['artist',{checked:time-200,releases:[]}]]}).checks[0][1].releases.length,1);
assert.equal(sync({}).follows[0][1].follow,false);
assert.equal(sync({checks:[['artist',{checked:time+1,releases:[{...release,url:'https://example.com/file'}]}]]}).error,'Invalid Radar releases');
assert.equal(rows.length,2);
assert.equal(locked,false);
console.log('Radar authorization, device reads and stale preference and release writes passed');

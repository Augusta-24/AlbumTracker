const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync('Code.gs','utf8');
let locked=false, sheet, rows=[], writes=0;
const ss={
  getSheetByName(name){assert.equal(name,'Spin Tracker Ratings');return sheet;},
  insertSheet(name){
    assert.equal(name,'Spin Tracker Ratings');
    return sheet={
      getLastRow:()=>rows.length,
      getRange:(i,j,n,w)=>({
        getValue:()=>rows[0][0],
        getValues:()=>rows.slice(i-1,i-1+n),
        setValues:data=>{
          assert(locked);
          assert.equal(j,1);assert.equal(w,2);
          assert.equal(i,rows.length+1);assert.equal(n,data.length);
          rows.push(...data);writes++;
        }
      })
    };
  }
};
const ctx={checkPin:p=>p==='test',SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
 clearAllDataCache_(){},LockService:{getScriptLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})}};
vm.runInNewContext(source.slice(source.indexOf('function readQuickRatings_(')),ctx);
const save=ratings=>ctx.quickRate_({pin:'test',ratings});
const batch=Array.from({length:50},(_,i)=>['sp:'+i,i+1]);
assert.equal(ctx.quickRate_({ratings:batch}).error,'Unauthorized');
for(const bad of [0,-1,1.5,101,'80'])assert.ok(save([['sp:a',bad]]).error);
assert.equal(sheet,undefined);
assert.equal(save(batch).ratings.length,50);
assert.equal(writes,2); // headers and one batch
save(batch);
assert.equal(writes,2);
assert.equal(save([['sp:0',99]]).ratings[0][1],1);
assert.equal(ctx.readQuickRatings_().length,50);
assert.equal(locked,false);
console.log('50 scores in one batch, replay safety, authorization and validation passed');

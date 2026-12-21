const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync('Code.gs','utf8');
let sheet,locked=false;
const cells={};
const ss={
  getSheetByName:()=>sheet,
  insertSheet:()=>sheet={getRange:key=>({
    getValue:()=>cells['A1:B1'][0][0],
    getValues:()=>cells[key]||[['','']],
    setValues:data=>{assert(locked);cells[key]=data;}
  })}
};
const ctx={checkPin:p=>p==='test',SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
 LockService:{getScriptLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})}};
vm.runInNewContext(source.slice(source.indexOf('function syncSchedule_(')),ctx);
const sync=ctx.syncSchedule_;
const plan={order:['a'],options:{mix:'priority'},queue:[],heard:[]};
assert.equal(sync({plan,revision:0}).error,'Unauthorized');
assert.equal(sheet,undefined);
const read=()=>sync({pin:'test'});
assert.equal(read().revision,0);
const write=()=>sync({pin:'test',revision:0,plan});
assert.equal(write().revision,1);
assert.equal(write().conflict,true);
assert.equal(read().plan.order[0],'a');
assert.equal(sync({}).error,'Unauthorized');
cells['A1:B1']=[['unrelated']];
assert(read().error);
assert.equal(locked,false);
console.log('Schedule sheet creation, authorization, conflict and sheet name checks passed');

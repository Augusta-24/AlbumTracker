const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync('Code.gs','utf8');
let locked=false, sheet, cells=[], cleared=0;
const ss={
  getSheetByName:name=>name==='Spin Tracker Library'?sheet:null,
  insertSheet:name=>{
    assert.equal(name,'Spin Tracker Library');
    return sheet={getRange:key=>({
      getValue:()=>cells[key==='A1'?0:1][0],
      setValues:data=>{assert(locked);assert.equal(key,'A1:A2');cells=data;}
    })};
  }
};
const ctx={checkPin:p=>p==='test',SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
  clearAllDataCache_:()=>cleared++,
  LockService:{getScriptLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})}};
vm.runInNewContext(source.slice(source.indexOf('function hiddenLibrary_(')),ctx);
const save=ctx.setLibraryVisibility_;
assert.equal(save({changes:[['sp:a',true]]}).error,'Unauthorized');
assert.equal(sheet,undefined);
const edit=(key,value)=>Array.from(save({pin:'test',changes:[[key,value]]}).hiddenLibrary);
assert.deepEqual(edit('sp:a',true),['sp:a']);
assert.deepEqual(edit('nm:b|c',true),['sp:a','nm:b|c']);
assert.deepEqual(edit('sp:a',false),['nm:b|c']);
assert.equal(cleared,3);
cells[0][0]='Other data';
assert.ok(save({pin:'test',changes:[['sp:a',true]]}).error);
assert.equal(locked,false);
console.log('Library removal, merge, restore and authorization passed');

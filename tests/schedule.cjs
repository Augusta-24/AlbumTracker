const assert=require('node:assert/strict');
const plan=require('../assets/schedule.js');
const make=(prefix,n)=>Array.from({length:n},(_,i)=>({key:prefix+i,ar:prefix+i}));
const q=make('q',32),u=make('u',32);
const opts={mix:'priority',variety:true};
const start=plan(q,u,{},opts);
assert.equal(start.order.length,30);
assert.equal(new Set(start.order).size,30);
assert.deepEqual(start.order.slice(0,7),['q0','q1','q2','u0','q3','u1','q4']);
assert.deepEqual(plan(q,u,start,opts),start);
const added=[...q,{key:'new',ar:'new'}];
assert.deepEqual(plan(added,u,start,opts),start);
assert.deepEqual(plan(added,u,start,opts,{remix:true}).order.slice(0,3),['q0','new','q1']);
assert.deepEqual(plan(added,u,start,opts,{refill:true}).order,start.order);
assert.deepEqual(plan(q.slice(2),u,start,opts).order,start.order);
assert.deepEqual(plan(q.filter(x=>x.key!=='q1'),u,start,opts,{remix:true}).order.slice(0,3),['q0','q2','u0']);
assert.equal(plan([],u,{},opts).order[0],'u0');
assert.deepEqual(plan(q,u,{},{mix:'balanced'}).order.slice(0,4),['q0','u0','q1','u1']);
assert.deepEqual(plan([],[],start,opts).order,start.order);
console.log('Schedule order, rollover, additions, removals and fallback passed');
// With today's completed pick outside order, tomorrow is slot zero.
for(const remove of [new Set(['q0']),new Set(['q1','u0','q5'])]){
  const next=plan(q,u,start,opts,{remove});
  const kept=start.order.filter(k=>!remove.has(k));
  assert.deepEqual(next.order.slice(0,kept.length),kept);
  assert.equal(new Set(next.order).size,30);
  assert(!next.order.some(k=>remove.has(k)));
}
assert.deepEqual(plan([],[],{order:['q0','q1']},opts,{remove:new Set(['q0'])}).order,['q1']);

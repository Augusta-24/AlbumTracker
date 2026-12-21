'use strict';
// Keep unfinished picks in order across missed days. Only a listen consumes a pick.
function dailyOrder(queue, library, saved, options, completed) {
  const pool = new Map([...queue,...library].map(r=>[r.key,r]));
  const keys = queue.map(r=>r.key);
  const old = new Set(saved.queue || []);
  const added = saved.queue ? keys.filter(k=>!old.has(k)) : [];
  const order = (saved.order || []).filter(k=>pool.has(k) && !added.includes(k));
  order.splice(completed ? 0 : 1,0,...added);
  const pattern = options.mix==='balanced'?'QU':'QQQUQUQ';
  const used = new Set(order);
  const q = queue.filter(r=>!used.has(r.key));
  const u = library.filter(r=>!used.has(r.key));
  while(order.length<30 && (q.length || u.length)){
    const prefer = pattern[(order.length+(saved.offset||0))%pattern.length]==='Q';
    const list = (prefer && q.length) || !u.length ? q : u;
    const recent = order.slice(-6).map(k=>pool.get(k).ar);
    const at = options.variety ? list.findIndex(r=>!recent.includes(r.ar)) : 0;
    order.push(list.splice(Math.max(0,at),1)[0].key);
  }
  return {order:order.slice(0,30),queue:keys};
}
if(typeof module!=='undefined')module.exports=dailyOrder;

function createSchedule(a){
  const {el,esc}=a;
  const state=a.lsGet('dailyPlan',{});
  const opts=state.options ||= {mix:'priority',variety:true,exclude:true,max:0};
  const tabs=el('planTabs');
  const fmt=(d,o)=>d.toLocaleDateString('en-US',o);
  const month=d=>fmt(d,{month:'long',year:'numeric'});
  const icon=path=>'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  const bookmark=icon('M6 21V4Q6 3 7 3H17Q18 3 18 4V21L12 17Z');
  const shuffle=icon('M3 6h3c6 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3');
  const dialog=document.createElement('dialog');
  dialog.className='plan-modal';
  document.body.append(dialog);
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  const save=()=>a.lsSet('dailyPlan',state);
  let rows=[],index=0,activeMonth='',timer;
  const artist=r=>String(r.ar||'').trim().toLowerCase();
  const identity=r=>artist(r)+'|'+(a.editionBase(r.al)||r.al);
  function refresh(){
    clearTimeout(timer);
    timer=setTimeout(draw,40);
  }
  function draw(){
    if(!a.ready())return;
    const now=new Date(), day=now.toDateString();
    const today=d=>d.toDateString()===day;
    const catalog=a.catalog(), queue=a.queue();
    const logged=[];
    const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
    const since=state.midnight || midnight;
    const prior=new Set();
    for(const r of catalog)for(const e of r.events||[]){
      if(e.type!=='listen')continue;
      if(today(e.date))logged.push({r,date:e.date});
      else if(e.date>=since && e.date<midnight)prior.add(identity(r));
    }
    const heard=logged.sort((x,y)=>x.date-y.date).map(x=>x.r).concat(a.detected(today));
    // A shared daily pick applies only in this browser, until local midnight.
    const request=/^#today=([a-zA-Z0-9]{22})$/.exec(location.hash);
    if(request && catalog.some(r=>r.id===request[1])){
      state.pin={day,id:request[1]};
      history.replaceState(history.state,'',location.pathname+location.search);
    }
    if(state.pin?.day!==day)delete state.pin;
    const pin=state.pin && catalog.concat(queue).find(r=>state.pin.key ? r.key===state.pin.key : r.id===state.pin.id);
    const done=pin ? heard.find(r=>identity(r)===identity(pin)) : heard[0];
    if(state.day!==day){
      state.day=day;activeMonth='';
      if(since<midnight)for(const r of a.detected(d=>d>=since && d<midnight))prior.add(identity(r));
      state.midnight=midnight;
    }
    const seen=new Set([...(state.heard||[]),...prior]);
    const rated=new Set(catalog.filter(r=>a.score(r)!=null).map(identity));
    const dismissed=a.dismissed();
    const consumed=new Set(heard.map(identity));
    const used=new Set();
    function eligible(r){
      if(!r.key || !r.al || r.unresolved || /(?:\s[-–] |\()(single|ep)\)?$/i.test(r.al))return false;
      if(opts.exclude && a.excludedRelease(r.al))return false;
      if(opts.max && !(a.minutes(r)>0 && a.minutes(r)<=opts.max))return false;
      const id=identity(r);
      if(consumed.has(id) || used.has(id))return false;
      used.add(id);
      return true;
    }
    const blocked=new Set(state.blocked || []);
    state.blocked=queue.filter(r=>blocked.has(r.key) || consumed.has(identity(r)) || prior.has(identity(r))).map(r=>r.key);
    const q=queue.filter(r=>!state.blocked.includes(r.key)).filter(eligible);
    const lib=opts.mix==='only'?[]:catalog.filter(r=>
      (r.events.length || r.srcs.includes('past') || r.srcs.includes('journey')) &&
      !rated.has(identity(r)) && !seen.has(identity(r)) && !dismissed.has(a.dismissKey(r)) && eligible(r));
    // Keep heard queue entries suppressed until removed or explicitly added again.
    for(const id of consumed){
      if(!seen.has(id))state.offset=(state.offset||0)+1;
      seen.add(id);
    }
    state.heard=[...seen].slice(-500);
    const plan=dailyOrder(q,lib,state,opts,done);
    state.order=plan.order;
    state.queue=queue.map(r=>r.key);
    save();
    const map=new Map([...q,...lib].map(r=>[r.key,r]));
    rows=state.order.map(k=>map.get(k));
    if(pin)rows=[pin,...rows.filter(r=>identity(r)!==identity(pin))];
    else if(done)rows.unshift(done);
    rows=rows.slice(0,30).map((r,i)=>({
      r,date:new Date(now.getFullYear(),now.getMonth(),now.getDate()+i,12),
      tag:!i && done?'Listened':!i && pin?'Your pick':plan.queue.includes(r.key)?'Queue':'Unrated'
    }));
    const months=[...new Set([month(now),...rows.slice(1).map(x=>month(x.date))])];
    index=Math.max(0,months.indexOf(activeMonth));
    el('planMonth').innerHTML='<button aria-label="Previous month" '+(!index?'disabled':'')+'>‹</button>'+months[index]+'<button aria-label="Next month" '+(index===months.length-1?'disabled':'')+'>›</button>';
    el('planMonth').onclick=e=>{
      const b=e.target.closest('button');
      if(b){activeMonth=months[index+(b===el('planMonth').firstChild?-1:1)];draw();}
    };
    const card=rows.length?hero(rows[0]):'';
    const area=el('planDaily');
    const html=card || '<p>Add an album to your queue or adjust your plan settings.</p>';
    if(area.planHTML!==html){area.innerHTML=html;area.planHTML=html;}
    a.daily(rows.length ? rows[0].r : null);
    const list=rows.map(({date,r,tag},i)=>!i || month(date)!==months[index]?'':
      '<div class="plan-row"><button data-item="'+i+'"><span class="plan-date"><small>'+fmt(date,{weekday:'short'})+'</small>'+date.getDate()+'</span>'+art(r)+
      title(r)+'<small class="plan-tag '+tag+'">'+tag+'</small></button><button data-more="'+i+'" aria-label="Options for '+esc(r.al)+'">•••</button></div>').join('') ||
      (months.length>1?'<p>The next picks start in '+months[1]+'.</p>':'<p>No more albums scheduled yet.</p>');
    if(el('planRows').planHTML!==list){
      el('planRows').innerHTML=list;
      el('planRows').planHTML=list;
    }
  }
  const art=r=>r.im?'<img alt="" loading="lazy" src="'+esc(r.im)+'">':'<span class="plan-placeholder">♫</span>';
  const title=r=>'<span class="plan-title"><b>'+esc(r.al)+'</b><span>'+esc(r.ar)+'</span></span>';
  function hero({r,tag,date}){
    const min=Math.round(a.minutes(r));
    const info=[r.yr,r.tc && r.tc+' tracks',min && min+' min'].filter(Boolean).join(' · ');
    return '<article class="daily-card"><button data-item="0" aria-label="Album details">'+art(r)+'</button>'+
      '<button data-go class="daily-label">Today’s Album <span>'+ (tag==='Queue'?bookmark+' From queue':tag)+'</span></button>'+
      '<button data-item="0" class="daily-info">'+fmt(date,{weekday:'long',month:'long',day:'numeric'})+title(r)+esc(info)+'</button>'+
      '<div class="daily-actions"><button data-play><svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M3 1L15 8 3 15Z"/></svg> Listen</button>'+
      (tag==='Listened'?'<button data-item="0">Details</button>':'<button data-swap '+(rows.length<2?'disabled':'')+'>'+shuffle+' Swap</button>')+'</div></article>';
  }
  function swap(i){
    if(state.pin){
      const previous=rows[0].r.key;
      if(state.order.includes(previous))state.order.push(state.order.splice(state.order.indexOf(previous),1)[0]);
      state.pin={day:state.day,key:rows[i].r.key};
      activeMonth='';draw();return;
    }
    const k=rows[i].r.key;
    state.order.splice(state.order.indexOf(k),1);
    state.order.unshift(k);
    activeMonth='';
    draw();
  }
  function actions(e){
    const b=e.target.closest('button');
    if(!b || !rows.length)return;
    const d=b.dataset;
    if('go' in d)a.go();
    if('play' in d)a.listen(rows[0].r);
    if('item' in d)a.details(rows[d.item].r);
    if('swap' in d){
      if(state.pin){swap(1);return;}
      state.order.push(state.order.shift());
      activeMonth='';draw();
    }
    if('more' in d){
      const r=rows[d.more].r;
      dialog.innerHTML='<div>'+title(r)+'<button>Listen now</button><button>Move to '+(rows[0].tag==='Listened'?'tomorrow':'today')+'</button><button>Album details</button><button>Cancel</button></div>';
      dialog.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{
        dialog.close();
        if(i===0)a.listen(r);
        if(i===1){const at=rows.findIndex(x=>x.r.key===r.key);if(at>0)swap(at);}
        if(i===2)a.details(r);
      });
      dialog.showModal();
    }
  }
  for(const id of ['planDaily','planRows'])el(id).onclick=actions;
  el('planSettings').innerHTML=icon('M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z')+' Plan settings';
  el('planSettings').onclick=()=>{
    dialog.innerHTML='<form><strong>Plan settings</strong><label>Album mix<select name="mix"><option value="priority">Queue first · 5 of 7</option><option value="balanced">Balanced</option><option value="only">Queue only</option></select></label>'+
      '<label>Maximum length<select name="max"><option value="0">Any length</option><option value="40">40 minutes</option><option value="60">60 minutes</option><option value="90">90 minutes</option></select></label>'+
      '<small>A time limit skips albums with unknown lengths.</small><label><input type="checkbox" name="variety"> Space out repeat artists</label><label><input type="checkbox" name="exclude"> Skip live and instrumental editions</label><button>Save plan</button><button type="button">Cancel</button></form>';
    const f=dialog.firstChild;
    f.elements.mix.value=opts.mix;
    f.elements.max.value=opts.max;
    for(const k of ['variety','exclude'])f.elements[k].checked=opts[k];
    f.lastChild.onclick=()=>dialog.close();
    f.onsubmit=e=>{
      e.preventDefault();
      Object.assign(opts,{mix:f.elements.mix.value,max:+f.elements.max.value,variety:f.elements.variety.checked,exclude:f.elements.exclude.checked});
      state.order=[];state.offset=0;activeMonth='';dialog.close();draw();
    };
    dialog.showModal();
  };
  function open(history){
    tabs.hidden=false;
    el('planView').hidden=el('planMonth').hidden=history;
    el('diaryHistory').hidden=!history;
    [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===history)));
    activeMonth='';draw();
  }
  tabs.firstChild.onclick=()=>open(false);
  tabs.lastChild.onclick=()=>open(true);
  open(false);
  window.addEventListener("hashchange",refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  setInterval(()=>{if(!document.hidden && state.day!==new Date().toDateString())refresh()},30000);
  return {open,refresh};
}

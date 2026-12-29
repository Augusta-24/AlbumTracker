'use strict';
// A saved order is a calendar, not a ranking. Only a deliberate plan edit
// admits new queue entries ahead of existing picks. Rollover fills the tail.
function dailyOrder(queue, library, saved, options, {remix=false, refill=false, remove=new Set()}={}) {
  const pool = new Map([...queue,...library].map(r=>[r.key,r]));
  const keys = queue.map(r=>r.key);
  // Close gaps in place and use the normal mix only for new dates at the end.
  const order = (saved.order || []).filter(k=>!remove.has(k));
  if(order.length && !remix && !refill && !remove.size)return {order,queue:saved.queue || []};
  if(remix){
    const old = new Set(saved.queue || []);
    const added = saved.queue ? keys.filter(k=>!old.has(k) && !order.includes(k)) : [];
    // Keep the selected first slot even when it was already rated or removed.
    const keep=order.filter((k,i)=>!i || pool.has(k));
    order.splice(0,order.length,...keep);
    order.splice(1,0,...added);
  }
  const pattern = options.mix==='balanced'?'QU':'QQQUQUQ';
  const used = new Set([...order,...remove]);
  const q = queue.filter(r=>!used.has(r.key));
  const u = library.filter(r=>!used.has(r.key));
  while(order.length<30 && (q.length || u.length)){
    const prefer = pattern[(order.length+(saved.offset||0))%pattern.length]==='Q';
    const list = (prefer && q.length) || !u.length ? q : u;
    const recent = order.slice(-6).map(k=>pool.get(k)?.ar);
    const at = options.variety ? list.findIndex(r=>!recent.includes(r.ar)) : 0;
    order.push(list.splice(Math.max(0,at),1)[0].key);
  }
  return {order:order.slice(0,30),queue:keys};
}
if(typeof module!=='undefined')module.exports=dailyOrder;

function createSchedule(a){
  const {el,esc}=a;
  let editable=a.owner();
  let state=editable?a.lsGet('dailyPlan',{}):{};
  let opts=state.options ||= {mix:'priority',variety:true,exclude:true,max:0};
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
  let revision=null,busy=false,dirty=false,lastRead=0,status='On this device';
  let changed=false,pending=a.lsGet('pendingPlan',null);
  function report(text){
    status=text;
    if(el('planStatus'))el('planStatus').textContent=text;
  }
  function checkMode(){
    if(editable!==a.owner()){
      editable=a.owner();
      state=editable?a.lsGet('dailyPlan',{}):{};
      opts=state.options ||= {mix:'priority',variety:true,exclude:true,max:0};
      changed=false;
    }
  }
  function sync(force=false){
    checkMode();
    if(!a.owner()){report('On this device · Enable owner mode to sync');return;}
    if(!a.ready() || busy)return;
    const writing=revision!==null && dirty;
    if(!writing && !force && Date.now()-lastRead<30000)return;
    lastRead=Date.now();
    busy=true;
    const payload=writing?{revision,plan:JSON.parse(JSON.stringify(state))}:{};
    dirty=false;
    report(writing?'Saving schedule…':'Checking shared schedule…');
    a.remote(payload,result=>{
      busy=false;
      if(!a.owner())return;
      if(!Number.isInteger(result?.revision)){
        dirty=dirty || writing;
        report(result?.error==='Unknown action'?'On this device · Update Apps Script to sync':'On this device · Sync unavailable');
        return;
      }
      const newer=revision!==result.revision;
      if(revision===null && dirty && result.plan){
        // An edit during the first read must not replace an existing plan.
        if(state.pin?.id)location.hash='today='+state.pin.id;
        else a.toast('Loaded your shared schedule. Please repeat your change.');
        dirty=false;
      }
      revision=result.revision;
      if(!writing && pending && pending.revision===revision){
        state=pending.plan;
        opts=state.options;
        dirty=true;
      }
      if(result.conflict || (!writing && newer && result.plan && !dirty)){
        if(result.conflict || pending)a.toast('A newer shared schedule was loaded. Please repeat your last change.');
        if(!a.lsGet('planBeforeSync',null))a.lsSet('planBeforeSync',state);
        state=result.plan;
        opts=state.options;
        dirty=false;
        if(dialog.open)dialog.close();
      }
      if(!dirty){
        pending=null;
        a.lsSet('pendingPlan',null);
      }
      if(!writing && !result.plan){state.checkedDec22=true;dirty=true;changed=true;}
      // One-time owner correction for the off-plan rating on Dec 22.
      // Consume on first read so a later legitimate completion stays put.
      const now=new Date();
      if(!writing && !dirty && result.plan && !state.checkedDec22 &&
          now.getFullYear()===2026 && now.getMonth()===11 && now.getDate()===22){
        state.checkedDec22=true;
        changed=true;
        if(state.day===now.toDateString() && state.completedKey && !state.assigned &&
            !state.pin && !state.resume && !state.missed && state.order?.length &&
            state.snapshot?.[0]?.key===state.order[0]){
          promoteTomorrow();
        }
      }
      if(!writing || result.conflict)draw();
      if(dirty)sync();
      else if(!busy)report('Synced across devices');
    });
  }
  function save(){
    if(!a.owner()){changed=false;return;}
    a.lsSet('dailyPlan',state);
    if(changed){
      dirty=true;
      changed=false;
      if(revision!==null){
        pending={revision,plan:JSON.parse(JSON.stringify(state))};
        a.lsSet('pendingPlan',pending);
      }
    }
    if(!busy && (dirty || revision===null))sync();
  }

  let rows=[],index=0,activeMonth='',timer;
  const artist=r=>String(r.ar||'').trim().toLowerCase();
  const identity=r=>artist(r)+'|'+(a.editionBase(r.al)||r.al);
  function refresh(){
    clearTimeout(timer);
    timer=setTimeout(draw,40);
  }
  function plusDays(date,n){
    return new Date(date.getFullYear(),date.getMonth(),date.getDate()+n,12);
  }
  const shortDate=d=>fmt(d,{weekday:'short',month:'short',day:'numeric'});
  function brief({key,id,ar,al,im,yr,tc,rt}){
    return {key,id,ar,al,im:im?.startsWith('https://')?im:'',yr,tc,rt};
  }
  function notices(now,paused){
    const review=state.reviews?.[0];
    const miss=review || state.missed;
    function resolveReview(){
      state.reviews=state.reviews.filter(x=>x.day!==miss.day || x.r.key!==miss.r.key);
      changed=true;
      draw();
    }
    let html='';
    if(paused){
      html='<span>Listening resumes '+shortDate(new Date(state.resume))+'</span><button data-resume>Resume now</button>';
    }else if(miss){
      const when=miss.day===plusDays(now,-1).toDateString()?'yesterday':'on '+shortDate(new Date(miss.day));
      html='<span>Did you listen to <b>'+esc(miss.r.al)+'</b> by '+esc(miss.r.ar)+' '+when+'?</span>'+
        '<button data-rate>Rate it</button>'+(review ?
          '<button data-confirm>Yes, rate later</button><button data-skip>No</button>' :
          '<button data-shift>Shift schedule</button>');
    }
    for(const id of ['listenNotice','planNotice']){
      const box=el(id);
      if(box.innerHTML!==html)box.innerHTML=html;
      box.onclick=e=>{
        if(!a.owner())return;
        const b=e.target.closest('button');
        if(!b)return;
        if(b.hasAttribute('data-resume')){
          delete state.resume;
          if(state.pin)state.pin.day=now.toDateString();
        }else if(miss){
          const r=a.catalog().concat(a.queue()).find(x=>x.key===miss.r.key)||{...miss.r,events:[],gn:[],srcs:[]};
          if(b.hasAttribute('data-rate')){
            a.rate(r,plusDays(new Date(miss.day),0),()=>{
              if(review)return resolveReview();
              if(state.missed?.day===miss.day)delete state.missed;
              if(state.pin?.key===r.key)delete state.pin;
              state.heard=[...new Set([...state.heard,identity(r)])];
              state.order=state.order.filter(k=>k!==miss.r.key);
              changed=true;draw(false,true);
            });
            return;
          }
          if(review)return resolveReview();
          delete state.missed;
          a.toast('Schedule shifted forward');
        }
        changed=true;activeMonth='';draw(true);
      };
    }
    el('planPause').hidden=paused;
  }
  el('planPause').onclick=()=>{
    if(!a.owner())return;
    const start=plusDays(new Date(),rows[0]?.tag==='Listened'?1:0);
    dialog.innerHTML='<form><strong>Snooze schedule</strong><label>Days off <input name="days" type="number" min="1" max="365" required value="1" inputmode="numeric"></label><small></small><button>Snooze</button><button type="button">Cancel</button></form>';
    const f=dialog.firstChild, days=f.elements.days;
    f.oninput=()=>f.querySelector('small').textContent=days.validity.valid?
      'First day off '+shortDate(start)+' · Resume '+shortDate(plusDays(start,Number(days.value))):'Enter 1 to 365 whole days.';
    f.oninput();
    f.lastChild.onclick=()=>dialog.close();
    f.onsubmit=e=>{
      e.preventDefault();
      state.resume=plusDays(start,Number(days.value)).toDateString();
      if(state.pin && rows[0]?.tag!=='Listened')state.pin.day=state.resume;
      else delete state.pin;
      delete state.missed;
      changed=true;activeMonth='';dialog.close();draw(true);
    };
    dialog.showModal();
  };
  function draw(remix=false,refill=false){
    if(!a.ready())return;
    checkMode();
    const now=new Date(), day=now.toDateString();
    const today=d=>d.toDateString()===day;
    const catalog=a.catalog(), queue=a.queue();
    const logged=[];
    const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
    const since=state.midnight || midnight;
    const prior=new Set();
    const rollover=state.day!==day;
    const previous=state.missed?.r || state.assigned || (!state.completedKey && state.snapshot?.[0]);
    const dueDay=state.missed?.day || state.resume || state.day;
    let loggedOnDueDay=false;
    for(const r of catalog)for(const e of r.events||[]){
      if(e.type!=='listen')continue;
      if(previous && identity(r)===identity(previous) && e.date.toDateString()===dueDay)loggedOnDueDay=true;
      if(today(e.date))logged.push({r,date:e.date});
      else if(e.date>=since && e.date<midnight)prior.add(identity(r));
    }
    const heard=logged.sort((x,y)=>x.date-y.date).map(x=>x.r).concat(a.detected(today));
    // A detected completion advances the sequence but still needs confirmation.
    // Remember scheduled picks before early plays remove them from the order.
    const scheduled=[state.assigned,...(state.snapshot||[])].filter(Boolean);
    const priorDetected=rollover && since<midnight ? a.detected(d=>d>=since && d<midnight) : [];
    const completed=[...(state.completed||[]),...(rollover ? priorDetected : heard)];
    const checks=new Map((state.checks||[]).map(r=>[identity(r),r]));
    for(const r of completed){
      if(r.key===state.completedKey || (rollover && !state.checks && state.blocked?.includes(r.key)) || scheduled.some(x=>identity(x)===identity(r))){
        checks.set(identity(r),brief(r));
      }
    }
    const reviews=state.reviews || [];
    if(rollover && state.day){
      for(const r of checks.values()){
        if(!reviews.some(x=>x.day===state.day && identity(x.r)===identity(r))){
          reviews.push({day:state.day,r});
        }
      }
    }
    state.checks=rollover ? [] : [...checks.values()];
    state.reviews=reviews.filter(x=>!catalog.some(r=>identity(r)===identity(x.r) &&
      r.events?.some(e=>e.type==='listen' && e.sc!=null && e.date.toDateString()===x.day)));
    if(state.reviews.length!==reviews.length && revision!==null)changed=true;
    if(rollover && previous && checks.has(identity(previous)))loggedOnDueDay=true;
    const resume=state.resume && new Date(state.resume);
    const paused=resume && resume>plusDays(now,0);
    if(rollover && previous && priorDetected.some(r=>identity(r)===identity(previous))){
      loggedOnDueDay=true;
    }
    if(previous && loggedOnDueDay && (rollover || state.missed)){
      state.order=state.order.filter(k=>k!==previous.key);
      refill=true;
    }
    if(!paused && state.day!==day && state.missed && state.pin)state.pin.day=day;
    if(state.day!==day && !paused && !state.missed){
      // Keep one unresolved assignment across missed days. Skip days covered by a snooze.
      const prev=previous;
      const due=state.resume || state.day;
      if(prev && due && !loggedOnDueDay && new Date(due)<midnight){
        state.missed={r:prev,day:due};
        if(state.pin)state.pin.day=day;
      }
    }
    if(!paused)delete state.resume;
    if(state.missed){
      const id=identity(state.missed.r);
      if(loggedOnDueDay || prior.has(id) || heard.some(r=>identity(r)===id)){
        delete state.missed;
        changed=true;
      }
    }
    if(state.day!==day && revision!==null)changed=true;
    // Keep Spotify completions visible even on devices without Spotify.
    if(state.day!==day){state.completed=[];delete state.completedKey;}
    if(revision!==null && heard.some(r=>!(state.completed||[]).some(x=>identity(x)===identity(r))))changed=true;
    for(const r of state.completed||[]){
      if(!heard.some(x=>identity(x)===identity(r)))heard.push(catalog.find(x=>x.key===r.key)||{...r,srcs:[],events:[],gn:[]});
    }
    state.completed=heard.slice(0,30).map(r=>{
      const previous=state.completed?.find(x=>identity(x)===identity(r))?.score;
      const score=a.score(r) ?? previous;
      if(score!=null && score!==previous && revision!==null)changed=true;
      return {...brief(r),score};
    });
    const request=/^#today=([a-zA-Z0-9]{22})$/.exec(location.hash);
    if(a.owner() && request && catalog.some(r=>r.id===request[1])){
      changed=true;
      remix=true;
      state.pin={day,id:request[1]};
      history.replaceState(history.state,'',location.pathname+location.search);
    }
    if(!paused && state.pin?.day!==day)delete state.pin;
    const pin=state.pin && catalog.concat(queue).find(r=>state.pin.key ? r.key===state.pin.key : r.id===state.pin.id);
    // Completion belongs only to the assigned album. A saved completion
    // stays visible for the rest of its day, including on another device.
    const assigned=pin || (!rollover && !remix ? state.assigned : null);
    const done=!paused && (assigned ? heard.find(r=>identity(r)===identity(assigned)) :
      heard.find(r=>r.key===state.completedKey));
    if(done){
      state.order=state.order.filter(k=>k!==assigned?.key && k!==done.key);
      if(state.completedKey!==done.key && revision!==null)changed=true;
      state.completedKey=done.key;
    }else delete state.completedKey;
    if(state.day!==day){
      state.day=day;activeMonth='';
      for(const r of priorDetected)prior.add(identity(r));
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
    // Retain the central order on devices with different local filters or cached durations.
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
    const known=new Map([...catalog,...queue].map(r=>[r.key,r]));
    for(const r of state.snapshot||[]){
      if(!known.has(r.key))known.set(r.key,{...r,srcs:[],events:[],gn:[]});
    }
    // A completed today is already outside order, so even slot zero can be tomorrow.
    const todayPick=paused ? null : pin || done || state.assigned || previous;
    const remove=new Set();
    for(const k of state.order || []){
      const r=known.get(k);
      if(!r || (todayPick && identity(r)===identity(todayPick)))continue;
      const id=identity(r);
      if(consumed.has(id) || prior.has(id) || (!state.queue?.includes(k) && !queue.some(x=>x.key===k) && rated.has(id)))remove.add(k);
    }
    if(remove.size && revision!==null)changed=true;
    const plan=dailyOrder(q,lib,state,opts,{remix,refill:refill || rollover,remove});
    if(revision!==null && !state.order?.length && plan.order.length)changed=true;
    state.order=plan.order;
    if(remix || !state.queue || !state.snapshot?.length)state.queue=queue.map(r=>r.key);
    rows=state.order.map(k=>known.get(k)).filter(Boolean);
    state.snapshot=rows.map(brief);
    if(pin)rows=[pin,...rows.filter(r=>identity(r)!==identity(pin))];
    else if(done && !paused)rows.unshift(done);
    state.assigned=rows.length && (paused || !done) ? brief(rows[0]) : null;
    save();
    if(a.owner())notices(now,paused);
    const first=paused?resume:now;
    rows=rows.slice(0,30).map((r,i)=>({
      r,date:plusDays(first,i),
      tag:!i && !paused && done?'Listened':!i && pin?'Your pick':state.queue.includes(r.key)?'Queue':'Unrated'
    }));
    const months=[...new Set([month(first),...rows.slice(1).map(x=>month(x.date))])];
    index=Math.max(0,months.indexOf(activeMonth));
    el('planMonth').innerHTML='<button aria-label="Previous month" '+(!index?'disabled':'')+'>‹</button>'+months[index]+'<button aria-label="Next month" '+(index===months.length-1?'disabled':'')+'>›</button>';
    el('planMonth').onclick=e=>{
      const b=e.target.closest('button');
      if(b){activeMonth=months[index+(b===el('planMonth').firstChild?-1:1)];draw();}
    };
    const card=rows.length?hero(rows[0]):'';
    const area=el('planDaily');
    const html=card || (a.owner()?'<p>Add an album to your queue or adjust your plan settings.</p>':'<p>No albums scheduled yet.</p>');
    if(area.planHTML!==html){
      area.innerHTML=html;
      area.planHTML=html;
      const cover=area.querySelector('.daily-card img');
      if(cover){
        const tint=()=>{
          if(!cover.naturalWidth)return;
          const card=cover.closest('.daily-card');
          card.style.setProperty('--daily-cover','url('+JSON.stringify(cover.src)+')');
          card.classList.add('has-cover');
        };
        if(cover.complete)tint();
        else cover.addEventListener('load',tint,{once:true});
      }
    }
    const daily=!paused && rows.length ? rows[0].r : null;
    a.daily(daily,daily ? dailyScore(daily) : null);
    const list=rows.map(({date,r,tag},i)=>!i || month(date)!==months[index]?'':
      '<div class="plan-row"><button data-item="'+i+'"><span class="plan-date"><small>'+fmt(date,{weekday:'short'})+'</small>'+date.getDate()+'</span>'+art(r)+
      title(r)+'<small class="plan-tag '+tag+'">'+tag+'</small></button>'+(a.owner()?'<button data-more="'+i+'" aria-label="Options for '+esc(r.al)+'">•••</button>':'')+'</div>').join('') ||
      (months.length>1?'<p>The next picks start in '+months[1]+'.</p>':'<p>No more albums scheduled yet.</p>');
    if(el('planRows').planHTML!==list){
      el('planRows').innerHTML=list;
      el('planRows').planHTML=list;
    }
  }
  const art=r=>r.im?'<img alt="" loading="lazy" src="'+esc(r.im)+'">':'<span class="plan-placeholder">♫</span>';
  const title=r=>'<span class="plan-title"><b>'+esc(r.al)+'</b><span>'+esc(r.ar)+'</span></span>';
  function dailyScore(r){
    return a.score(r) ?? state.completed.find(x=>identity(x)===identity(r))?.score;
  }
  function hero({r,tag,date}){
    const score=dailyScore(r);
    const rating=score!=null
      ? '<span class="daily-score" aria-label="Score '+esc(score)+'" style="background:'+a.scoreColor(score)+'">'+esc(score)+'</span>'
      : !a.owner() ? '' : '<button data-rate-today>'+icon('M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1Z')+' Add rating</button>';
    const min=Math.round(a.minutes(r));
    const info=[r.yr,r.tc && r.tc+' tracks',min && min+' min'].filter(Boolean).join(' · ');
    return '<article class="daily-card"><button data-item="0" aria-label="Album details">'+art(r)+'</button>'+
      '<div class="daily-label">'+(state.resume?'After snooze':'Today’s Album')+
        (state.resume?'<span>'+(tag==='Queue'?bookmark+' From queue':tag)+'</span>':rating)+'</div>'+
      '<button data-item="0" class="daily-info">'+fmt(date,{weekday:'long',month:'long',day:'numeric'})+title(r)+esc(info)+'</button>'+
      '<div class="daily-actions"><button data-play><svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M3 1L15 8 3 15Z"/></svg> Listen</button>'+
      (!a.owner() || tag==='Listened'?'<button data-item="0">Details</button>':'<button data-swap '+(rows.length<2?'disabled':'')+'>'+shuffle+' Swap</button>')+'</div></article>';
  }
  function promoteTomorrow(){
    // A completed pick is displayed ahead of the saved order. Keep its
    // listen and score, and let the next assignment take the first slot.
    delete state.completedKey;
    delete state.pin;
    state.assigned=state.snapshot[0];
    activeMonth='';
    changed=true;
  }
  function swap(i){
    changed=true;
    if(state.pin){
      const previous=rows[0].r.key;
      if(state.order.includes(previous))state.order.push(state.order.splice(state.order.indexOf(previous),1)[0]);
      state.pin={day:state.day,key:rows[i].r.key};
      activeMonth='';draw(true);return;
    }
    const k=rows[i].r.key;
    state.order.splice(state.order.indexOf(k),1);
    state.order.unshift(k);
    activeMonth='';
    draw(true);
  }
  function actions(e){
    const b=e.target.closest('button');
    if(!b || !rows.length)return;
    const d=b.dataset;
    if('rateToday' in d && a.owner())a.rate(rows[0].r,new Date(),refresh);
    if('play' in d)a.listen(rows[0].r);
    if('item' in d)a.details(rows[d.item].r);
    if(!a.owner())return;
    if('swap' in d){
      changed=true;
      if(state.pin){swap(1);return;}
      state.order.push(state.order.shift());
      activeMonth='';draw(true);
    }
    if('more' in d){
      const r=rows[d.more].r;
      const promote=d.more==='1' && rows[0].tag==='Listened' && !state.resume &&
        !state.missed && state.snapshot?.[0]?.key===r.key;
      dialog.innerHTML='<div>'+title(r)+'<button>Listen now</button><button>Move to '+(state.resume?'first day back':!promote && rows[0].tag==='Listened'?'tomorrow':'today')+'</button><button>Album details</button><button>Cancel</button></div>';
      dialog.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{
        dialog.close();
        if(i===0)a.listen(r);
        if(i===1){const at=rows.findIndex(x=>x.r.key===r.key);if(promote && at===1 && rows[0].tag==='Listened'){promoteTomorrow();draw();}
          else if(at>0)swap(at);}
        if(i===2)a.details(r);
      });
      dialog.showModal();
    }
  }
  for(const id of ['planDaily','planRows'])el(id).onclick=actions;
  el('planPause').innerHTML=icon('M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z');
  el('planSettings').innerHTML=icon('M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z');
  el('planSettings').onclick=()=>{
    if(!a.owner())return;
    dialog.innerHTML='<form><strong>Plan settings</strong><small id="planStatus"></small><label>Album mix<select name="mix"><option value="priority">Queue first · 5 of 7</option><option value="balanced">Balanced</option><option value="only">Queue only</option></select></label>'+
      '<label>Maximum length<select name="max"><option value="0">Any length</option><option value="40">40 minutes</option><option value="60">60 minutes</option><option value="90">90 minutes</option></select></label>'+
      '<small>A time limit skips albums with unknown lengths.</small><label><input type="checkbox" name="variety"> Space out repeat artists</label><label><input type="checkbox" name="exclude"> Skip live and instrumental editions</label><button>Save plan</button><button type="button">Cancel</button></form>';
    report(status);
    const f=dialog.firstChild;
    f.elements.mix.value=opts.mix;
    f.elements.max.value=opts.max;
    for(const k of ['variety','exclude'])f.elements[k].checked=opts[k];
    f.lastChild.onclick=()=>dialog.close();
    f.onsubmit=e=>{
      e.preventDefault();
      Object.assign(opts,{mix:f.elements.mix.value,max:+f.elements.max.value,variety:f.elements.variety.checked,exclude:f.elements.exclude.checked});
      changed=true;state.order=[];state.offset=0;activeMonth='';dialog.close();draw(true);
    };
    dialog.showModal();
  };
  function open(history){
    tabs.hidden=false;
    el('planView').hidden=el('planMonth').hidden=history;
    el('diaryHistory').hidden=!history;
    [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===history)));
    activeMonth='';draw();
    if(!history)sync(true);
  }
  tabs.firstChild.onclick=()=>open(false);
  tabs.lastChild.onclick=()=>open(true);
  open(false);
  window.addEventListener("hashchange",refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh();sync(true)}});
  setInterval(()=>{if(!document.hidden && state.day!==new Date().toDateString())refresh()},30000);
  setInterval(()=>{if(!document.hidden)sync()},120000);
  window.addEventListener('online',()=>sync(true));
  return {open,refresh,sync};
}

window.createRankMode=function({el,artistKey,esc,lsGet,lsSet,isOwner,libraryRecords,score,base,revision,scoreFinish,toast,save,accept}){
  const list=el('rankList'), range=el('rankRange'), dialog=el('rankDialog'), body=el('rankBody');
  const status=el('rankStatus'), undo=el('rankUndo'), review=el('rankReview'), submit=el('rankSave');
  const draft=new Map(lsGet('rankDraft',[])), history=[];
  let records=new Map(), drag, busy=false, frame, suppressClick=false;
  const grid=el('rankGrid'), tip=el('rankTip'), hint=el('rankHint'), listHint=hint.textContent;
  let covers=lsGet('rankGrid',false), columns=0;
  const folded=new Set();
  function layoutGroup(group){
    const tiles=group.lastElementChild.children;
    const count=tiles[0]?.matches('.rankTile')?tiles.length:0;
    const button=group.querySelector('.rankFold'), key=group.dataset.score;
    const collapsed=folded.has(key) && count>columns;
    button.hidden=!covers || count<=columns;
    button.textContent=collapsed?'+'+(count-columns):'−';
    button.setAttribute('aria-label',(collapsed?'Expand ':'Collapse ')+key+' group');
    button.setAttribute('aria-expanded',String(!collapsed));
    for(let i=0;i<tiles.length;i++)tiles[i].hidden=covers && collapsed && i>=columns;
  }
  function layoutGrid(){
    columns=Math.max(1,Math.floor((list.clientWidth-49)/51));
    list.style.setProperty('--rank-cols',columns);
    list.querySelectorAll('.rankGroup').forEach(layoutGroup);
  }
  function setLayout(){
    list.classList.toggle('rankCovers',covers);
    grid.setAttribute('aria-pressed',String(covers));
    hint.textContent=covers?'Tap for details. Hold to drag. Use − to fold a score.':listHint;
    layoutGrid();
  }
  grid.onclick=()=>{
    const top=list.getBoundingClientRect().top;
    const anchor=Array.from(list.children).find(g=>g.getBoundingClientRect().bottom>top);
    covers=!covers;
    lsSet('rankGrid',covers);
    setLayout();
    if(anchor)list.scrollTop+=anchor.getBoundingClientRect().top-top;
  };
  new ResizeObserver(()=>{if(covers && list.clientWidth)layoutGrid();}).observe(list);
  setLayout();
  function showName(row){
    const r=records.get(row.dataset.key);
    if(!covers || !r || drag?.ghost)return;
    tip.textContent=r.al+' · '+r.ar;
    tip.hidden=false;
    const box=row.getBoundingClientRect();
    tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,box.left+(box.width-tip.offsetWidth)/2))+'px';
    tip.style.top=(box.top>tip.offsetHeight+10?box.top-tip.offsetHeight-7:box.bottom+7)+'px';
  }
  const hideName=()=>{tip.hidden=true;};
  list.onpointerover=e=>{if(e.pointerType==='mouse' && e.target.closest('.rankTile'))showName(e.target.closest('.rankTile'));};
  list.onpointerout=hideName;
  list.addEventListener('error',e=>{if(e.target.matches('img'))e.target.remove();},true);
  list.onfocusin=e=>{if(e.target.matches('.rankGrip:focus-visible'))showName(e.target.parentElement);};
  list.onfocusout=hideName;
  list.onscroll=hideName;
  window.addEventListener('scroll',hideName);
  const value=r=>draft.get(r.key)?.to ?? Number(score(r));
  const pill=n=>'<span class="score-pill" style="background:'+scoreFinish(n)+'">'+n+'</span>';
  const title=r=>'<span class="rankName"><b>'+esc(r.al)+'</b><small>'+esc(r.ar)+'</small></span>';
  const cover=r=>r.im?'<img loading="lazy" decoding="async" draggable="false" alt="" src="'+esc(r.im)+'">':'<span class="rankBlank"></span>';
  for(let n=90;n>=0;n-=10)range.add(new Option((n||1)+'–'+(n===90?100:n+9),String(n)));
  function controls(){
    undo.disabled=busy || !history.length;
    review.disabled=busy || !draft.size;
    review.textContent='Review'+(draft.size?' · '+draft.size:'');
    lsSet('rankDraft',[...draft]);
  }
  function tile(r){
    const change=draft.get(r.key);
    return '<div class="rankTile" data-key="'+esc(r.key)+'">'+cover(r)+title(r)+
      (change?'<span class="rankDelta">'+(change.to>change.from?'↑':'↓')+Math.abs(change.to-change.from)+'</span>':'')+
      '<button class="rankGrip" aria-label="Set score for '+esc(r.al)+' by '+esc(r.ar)+', '+value(r)+'"><svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true"><path d="M7 5h.1M13 5h.1M7 11h.1M13 11h.1M7 17h.1M13 17h.1" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button></div>';
  }
  const query=el('rankQuery'), matches=el('rankMatches'), tags=el('rankTags');
  const selected=new Map(), artists=new Map();
  function closeMatches(){
    matches.hidden=true;
    matches.replaceChildren();
  }
  function filterArtists(){
    closeMatches();
    query.value='';
    query.placeholder=selected.size?'Add artist…':'Search artists…';
    tags.replaceChildren();
    for(const [key,name] of selected){
      const tag=document.createElement('button');
      tag.textContent=name+'  ×';
      tag.setAttribute('aria-label','Remove '+name);
      tag.onclick=()=>{selected.delete(key);filterArtists();};
      tags.append(tag);
    }
    list.classList.toggle('rankFiltered',selected.size>0);
    render();
    jumpToMatch();
  }
  function jumpToMatch(){
    const first=selected.size && list.querySelector('.rankTile');
    list.scrollTop=first?first.closest('.rankGroup').getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop-32:0;
  }
  function suggest(){
    closeMatches();
    const term=artistKey(query.value);
    if(!term)return;
    const found=[...artists].filter(([key])=>!selected.has(key) && key.includes(term))
      .sort(([a],[b])=>a.indexOf(term)-b.indexOf(term) || a.localeCompare(b));
    for(const [key,name] of found.slice(0,15)){
      const option=document.createElement('button');
      option.textContent=name;
      option.onclick=()=>{
        selected.set(key,name);
        filterArtists();
        query.focus({preventScroll:true});
      };
      matches.append(option);
    }
    if(!found.length)matches.textContent='No other matching artists';
    matches.hidden=false;
    matches.scrollTop=0;
  }
  query.oninput=query.onfocus=suggest;
  el('rankSearch').onfocusout=e=>{
    if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))closeMatches();
  };
  document.addEventListener('pointerdown',e=>{
    if(!matches.hidden && !el('rankSearch').contains(e.target))closeMatches();
  });
  el('rankSearch').onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){query.focus();closeMatches();return;}
    if(e.target===query && e.key==='Backspace' && !query.value && selected.size){
      tags.lastElementChild.click();return;
    }
    if(matches.hidden)return;
    if(e.key==='Enter' && e.target===query){
      e.preventDefault();matches.firstElementChild?.click();
    }else if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      e.preventDefault();
      const next=e.key==='ArrowDown'?(e.target===query?matches.firstElementChild:e.target.nextElementSibling):
        (e.target===query?matches.lastElementChild:e.target.previousElementSibling);
      (next || query).focus();
    }
  };
  function render(){
    if(!isOwner() || drag)return;
    records=new Map(libraryRecords().filter(r=>score(r)!=null).map(r=>[r.key,r]));
    const groups=Array.from({length:101},()=>[]);
    artists.clear();
    for(const r of records.values()){
      const key=artistKey(r.ar || '');
      if(key && !artists.has(key))artists.set(key,r.ar);
      if(!selected.size || selected.has(key))groups[value(r)]?.push(r);
    }
    const min=Number(range.value)||1, max=range.value==='' || min===90?100:Number(range.value)+9;
    let html='';
    for(let n=max;n>=min;n--){
      html+='<section class="rankGroup" data-score="'+n+'" aria-label="Score '+n+'"><header>'+pill(n)+'<button hidden class="rankFold"></button></header><div>'+
        (groups[n].length?groups[n].map(tile).join(''):'<small>Drop here</small>')+'</div></section>';
    }
    hideName();
    list.innerHTML=selected.size && !groups.slice(min,max+1).some(g=>g.length)
      ? '<p>No albums in this score range.</p>' : html;
    layoutGrid();
    controls();
  }
  range.onchange=()=>{render();jumpToMatch();};
  function move(r,n,focus=false,origin=null){
    if(!isOwner() || busy || n===value(r) || !Number.isInteger(n) || n<1 || n>100)return;
    history.push([r.key,draft.get(r.key)]);
    const from=Number(score(r));
    if(n===from)draft.delete(r.key);
    else draft.set(r.key,{from,to:n,base:base(r),rev:revision(r)});
    folded.delete(String(n));
    const group=list.querySelector('[data-score="'+n+'"]');
    let row;
    if(origin && group){
      // Keep the destination under the pointer and leave unrelated covers mounted.
      const offset=group.getBoundingClientRect().top;
      const source=origin.parentElement;
      origin.remove();
      if(!source.childElementCount)source.innerHTML='<small>Drop here</small>';
      const dest=group.lastElementChild;
      dest.querySelector(':scope > small')?.remove();
      if(source.parentElement.compareDocumentPosition(group)&Node.DOCUMENT_POSITION_FOLLOWING){
        dest.insertAdjacentHTML('afterbegin',tile(r));
        row=dest.firstElementChild;
      }else{
        dest.insertAdjacentHTML('beforeend',tile(r));
        row=dest.lastElementChild;
      }
      layoutGroup(source.parentElement);layoutGroup(group);
      list.scrollTop+=group.getBoundingClientRect().top-offset;
      controls();
    }else{
      if(!group)range.value='';
      render();
      const destination=list.querySelector('[data-score="'+n+'"]');
      row=Array.from(destination.querySelectorAll('.rankTile')).find(t=>t.dataset.key===r.key);
    }
    const bounds=list.getBoundingClientRect(), rect=row.getBoundingClientRect();
    if(rect.top<bounds.top)list.scrollTop+=rect.top-bounds.top;
    else if(rect.bottom>bounds.bottom)list.scrollTop+=rect.bottom-bounds.bottom;
    if(focus)row.querySelector('button').focus({preventScroll:true});
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      row.animate([{background:'#37668b',transform:'scale(.98)'},{transform:'scale(1)'}],{duration:240,easing:'ease-out'});
  }
  undo.onclick=()=>{
    const [key,old]=history.pop();
    if(old)draft.set(key,old);else draft.delete(key);
    render();
  };
  function tick(){
    const d=drag;
    if(!d?.ghost)return;
    const box=list.getBoundingClientRect();
    const edge=Math.min(d.y-box.top,box.bottom-d.y);
    if(edge<60 && d.x>=box.left && d.x<=box.right)
      list.scrollTop+=Math.sign(d.y-(box.top+box.bottom)/2)*Math.ceil(16*Math.min(1,(60-edge)/60)**2);
    const group=document.elementFromPoint(d.x,d.y)?.closest('.rankGroup');
    if(group!==d.group){
      d.group?.classList.remove('rankTarget');
      group?.classList.add('rankTarget');
      d.group=group;
      d.badge.innerHTML=group?pill(Number(group.dataset.score)):'×';
    }
    if(covers)d.left=Math.max(4,Math.min(innerWidth-d.width-4,d.x-d.dx));
    d.ghost.style.transform='translate3d('+d.left+'px,'+(d.y-d.dy)+'px,0)';
    frame=requestAnimationFrame(tick);
  }
  list.onpointerdown=e=>{
    const grip=e.target.closest('.rankGrip');
    if(!grip || busy || drag || e.button!==0 || !e.isPrimary)return;
    suppressClick=false;
    const row=grip.parentElement;
    drag={row,grip,id:e.pointerId,start:e.clientY,y:e.clientY,x:e.clientX};
    drag.dx=e.clientX-row.getBoundingClientRect().left;
    if(covers && e.pointerType==='touch'){
      const d=drag;
      d.waiting=true;
      d.timer=setTimeout(()=>{
        d.waiting=false;d.held=true;
        row.classList.add('rankHeld');
        showName(row);
      },300);
    }
    grip.setPointerCapture(e.pointerId);
  };
  // A normal swipe scrolls the grid. Only a deliberate hold takes over scrolling.
  list.addEventListener('touchmove',e=>{if(drag?.held && e.cancelable)e.preventDefault();},{passive:false});
  list.oncontextmenu=e=>{if(covers && e.target.closest('.rankTile'))e.preventDefault();};
  list.onpointermove=e=>{
    if(!drag || drag.id!==e.pointerId)return;
    const d=drag;
    d.x=e.clientX;d.y=e.clientY;
    if(d.ghost || Math.abs(d.y-d.start)<4)return;
    if(d.waiting){finish(false);return;}
    hideName();
    const rect=d.row.getBoundingClientRect();
    d.left=rect.left;d.dy=d.start-rect.top;
    d.ghost=d.row.cloneNode(true);
    d.ghost.setAttribute('aria-hidden','true');
    d.ghost.classList.add('rankGhost');
    d.width=rect.width;
    if(covers)d.ghost.classList.add('rankCoverGhost');
    d.ghost.style.width=rect.width+'px';
    d.badge=d.ghost.querySelector('button');
    document.body.append(d.ghost);
    d.row.classList.add('rankOrigin');
    tick();
  };
  function finish(commit){
    const d=drag;
    if(!d)return;
    clearTimeout(d.timer);
    d.row.classList.remove('rankHeld');
    if(d.held)suppressClick=true;
    hideName();
    drag=null;
    cancelAnimationFrame(frame);
    d.ghost?.remove();
    d.row.classList.remove('rankOrigin');
    d.group?.classList.remove('rankTarget');
    if(d.ghost){
      suppressClick=true;
      if(commit && d.group)move(records.get(d.row.dataset.key),Number(d.group.dataset.score),false,d.row);
    }
  }
  list.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    if(drag.ghost){
      cancelAnimationFrame(frame);
      drag.x=e.clientX;drag.y=e.clientY;tick();
    }
    finish(true);
  };
  list.onlostpointercapture=list.onpointercancel=e=>{if(drag?.id===e.pointerId)finish(false);};
  window.addEventListener('blur',()=>finish(false));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')finish(false);});
  list.onkeydown=e=>{
    if(!e.target.matches('.rankGrip') || !['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const r=records.get(e.target.parentElement.dataset.key);
    move(r,value(r)+(e.key==='ArrowUp'?1:-1),true,e.target.parentElement);
  };
  el('rankBack').onclick=()=>dialog.close();
  function open(heading,content,editing){
    el('rankTitle').textContent=heading;
    body.innerHTML=content;
    status.textContent='';
    el('rankReset').hidden=editing;
    submit.textContent=editing?'Apply':'Save changes';
    el('rankBack').autofocus=editing && covers && matchMedia('(pointer:coarse)').matches;
    dialog.showModal();
  }
  list.onclick=e=>{
    if(!isOwner() || busy)return;
    const fold=e.target.closest('.rankFold');
    if(fold){
      const group=fold.closest('.rankGroup'), key=group.dataset.score;
      if(folded.has(key))folded.delete(key);else folded.add(key);
      layoutGroup(group);
      if(group.getBoundingClientRect().top<list.getBoundingClientRect().top)group.scrollIntoView({block:'start'});
      return;
    }
    if(suppressClick && e.detail)return;
    hideName();
    const row=e.target.closest('.rankTile');
    if(!row)return;
    const r=records.get(row.dataset.key);
    open('Adjust score','<div>'+cover(r)+title(r)+'<input type="number" aria-label="Score" min="1" max="100" required inputmode="numeric" value="'+value(r)+'"></div>',true);
    const input=body.querySelector('input');
    if(!el('rankBack').autofocus){input.focus();input.select();}
    input.onkeydown=e=>{if(e.key==='Enter')submit.click();};
    submit.onclick=()=>{
      if(!input.reportValidity())return;
      dialog.close();
      move(r,input.valueAsNumber,true,row.isConnected?row:null);
    };
  };
  function reset(){draft.clear();history.length=0;render();dialog.close();}
  el('rankReset').onclick=()=>{if(confirm('Discard all unsaved adjustments?'))reset();};
  review.onclick=()=>{
    if(!draft.size || !isOwner())return;
    const changes=[];
    let stale=false, html='';
    for(const [key,c] of draft){
      const r=records.get(key);
      if(!r || c.base!==base(r) || c.rev!==revision(r))stale=true;
      changes.push([key,c.to,c.base,c.rev]);
      html+='<div>'+(r?cover(r)+title(r):'Removed album')+'<small>'+c.from+'</small> → '+pill(c.to)+'</div>';
    }
    open('Review adjustments',html,false);
    status.textContent='Your listening history stays unchanged.';
    submit.onclick=()=>{
      if(stale){status.textContent='Ratings changed elsewhere. Discard this draft and rank again.';return;}
      if(busy || !isOwner())return;
      busy=true;controls();
      dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
      status.textContent='Saving…';
      save(changes,res=>{
        busy=false;
        dialog.querySelectorAll('button').forEach(b=>b.disabled=false);
        if(!Array.isArray(res?.rankings)){
          status.textContent=res?.error==='Unknown action'?'Update Apps Script to save. Your draft is on this device.':'Could not save. Your draft is here to retry.';
          controls();return;
        }
        if(res.conflict){
          stale=true;
          status.textContent='A score changed on another device. Discard this draft and rank again.';
        }else{
          reset();toast('Rankings saved');
        }
        accept(res.rankings);
      });
    };
    if(stale)status.textContent='Ratings changed elsewhere. Discard this draft and rank again.';
  };
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  function ownerChanged(){
    document.querySelector('[data-view="rank"]').hidden=!isOwner();
    if(!isOwner()){
      finish(false);dialog.close();list.replaceChildren();
      selected.clear();artists.clear();filterArtists();
      if(!el('rankPanel').hidden)document.querySelector('#libSeg [data-view="list"]').click();
    }
  }
  return {render,ownerChanged};
};

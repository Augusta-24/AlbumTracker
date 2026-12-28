// Spotify metadata stays in memory. Pins, preferences, linked playlists and recent IDs persist locally.
window.createSpinMusic = function createSpinMusic(app) {
  'use strict';
  const {el,esc,toast,lsGet,lsSet,connected,granted,connect,artistKey} = app;
  const library=el('musicLibrary'), explore=el('exploreSongs');
  const playlists=new Map(), pending=new Map(), appleCache=new Map();
  let observed=new Map();
  let account='', lists=[], history=[], order=[], generation=0, blockUntil=0;
  let libraryVersion=0, songVersion=0, catalogRequest, listTime=0;
  const dialog=document.createElement('dialog');
  dialog.id='musicDialog';
  document.body.append(dialog);
  const active=()=>connected() && granted();
  const pins=()=>account ? lsGet('musicPins_'+account,[]) : [];
  const linked = () => account ? lsGet('musicLinks_'+account,[]) : [];
  const libraryLists = () => [...new Map([...lists,...playlistsForLinks()].map(p=>[p.id,p])).values()];
  function playlistsForLinks(){
    return linked().map(link=>playlists.get(link.id) || {...link,linkOnly:true});
  }
  function playlistId(value){
    const uri = /^spotify:playlist:([a-zA-Z0-9]{22})$/.exec(value.trim());
    if(uri)return uri[1];
    try {
      const url = new URL(value.trim());
      return url.origin === 'https://open.spotify.com' && !url.username && !url.password
        ? /^\/(?:intl-[a-zA-Z-]+\/)?playlist\/([a-zA-Z0-9]{22})\/?$/.exec(url.pathname)?.[1] : null;
    } catch { return null; }
  }
  const badOmens = {
    id:'37i9dQZF1DZ06evO2fvl3Z',
    name:'This Is Bad Omens',
    images:[{url:'https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/thisisv3/3Ri4H12KFyu98LMjSoij5V/en'}]
  };
  function seedBadOmens(){
    const key = 'musicBadOmensSeeded_'+account;
    if(lsGet(key,false))return;
    if(!linked().some(p=>p.id===badOmens.id))lsSet('musicLinks_'+account,[...linked(),badOmens]);
    lsSet(key,true);
  }
  const photo=p=>p?.images?.[0]?.url || '';
  const image=p=>photo(p)?'<img src="'+esc(photo(p))+'" alt="" loading="lazy">':'<span class="musicBlank">♫</span>';
  const spotifyLink=(type,id)=>'<a href="https://open.spotify.com/'+type+'/'+encodeURIComponent(id)+'" target="_blank" rel="noopener noreferrer">Open in Spotify ↗</a>';
  const empty=(node,text)=>{node.replaceChildren();node.textContent=text;};
  function button(text,fn,label){
    const b=document.createElement('button');
    b.type='button'; b.textContent=text;
    if(label){b.title=label;b.setAttribute('aria-label',label);}
    b.onclick=fn;
    return b;
  }
  function reset(){
    generation++;libraryVersion++;songVersion++;
    profiles.clear();releases.clear();el('artistList').replaceChildren();
    playlists.clear();pending.clear();appleCache.clear();
    observed.clear();
    account='';lists=[];history=[];order=[];catalogRequest=null;listTime=0;
    dialog.close();dialog.replaceChildren();library.replaceChildren();explore.replaceChildren();
    el('librarySwitch').firstElementChild.click();
    el('discoverSwitch').firstElementChild.click();
  }
  const profiles=new Map(), releases=new Map();
  function cached(map,key,load){
    if(!map.has(key))map.set(key,load().catch(error=>{map.delete(key);throw error;}));
    return map.get(key);
  }
  function showArtists(){
    const root=el('artistLibrary'), search=el('artistSearch'), list=el('artistList');
    if(root.hidden)return;
    const groups=new Map(), opened=new Set();
    for(const d of list.querySelectorAll('details[open]'))opened.add(d.dataset.artist);
    const top=new Map(app.topArtists().map(a=>[artistKey(a.name),a]));
    for(const rec of app.libraryRecords()){
      if(!rec.ar)continue;
      const key=artistKey(rec.ar);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(rec);
    }
    function album(rec,outside=false){
      const score=outside?null:app.score(rec);
      const row=button('',()=>app.details(rec,{source:'library'}));
      row.className='artistAlbum';
      row.innerHTML=(rec.im?'<img loading="lazy" alt="" src="'+esc(rec.im)+'">':'<span>♫</span>')+
        '<span>'+esc(rec.al)+'<small>'+esc(rec.yr || '')+'</small></span>'+
        (outside?'›':score==null?'<small>Unrated</small>':'<b style="background:'+app.scoreFinish(score)+'">'+esc(score)+'</b>');
      return row;
    }
    function artistRow([key,records]){
      records.sort((a,b)=>(app.score(b)??-1)-(app.score(a)??-1));
      const name=records[0].ar, scores=records.map(r=>app.score(r)).filter(v=>v!=null);
      const rated=scores.length;
      const average=rated?scores.reduce((sum,v)=>sum+Number(v),0)/rated:-1;
      const d=document.createElement('details');
      d.dataset.artist=key;
      d.dataset.rated=rated;
      d.dataset.average=average;
      const portrait=photo(top.get(key)) || records.find(r=>r.im)?.im;
      const avg=average.toFixed(1);
      d.style.setProperty('--tier',rated?app.scoreColor(average):'#93a6bf');
      d.innerHTML='<summary><i class="artistPortrait"><img alt="" loading="lazy"></i><span>'+esc(name)+
        '<small>'+records.length+' album'+(records.length===1?'':'s')+' · '+rated+' rated</small></span>'+
        (rated?'<strong class="artistAverage" aria-label="Average rating '+avg+'">'+avg+'<em>AVG</em></strong>':'')+'</summary>';
      const avatar=d.querySelector('img');
      avatar.onload=()=>avatar.closest('summary').style.setProperty('--portrait','url('+JSON.stringify(avatar.src)+')');
      if(portrait)avatar.src=portrait;
      function profile(){
        return cached(profiles,key,async()=>{
          if(top.get(key)?.id)return top.get(key);
          const data=await api('/search?type=artist&limit=5&q='+encodeURIComponent('artist:"'+name+'"'));
          const artist=data.artists?.items?.find(a=>artistKey(a.name)===key);
          if(!artist?.id)throw Error('Artist not found');
          return artist;
        }).then(a=>{
          if(photo(a))avatar.src=photo(a);
          return a;
        });
      }
      d.ontoggle=()=>{
        if(!d.open || d.children.length>1 || !d.isConnected)return;
        for(const r of records)d.append(album(r));
        if(!connected())return;
        profile().catch(()=>{});
        const results=document.createElement('div');
        const more=button('Not in my library',async()=>{
          if(more.getAttribute('aria-expanded')==='true'){
            results.hidden=true;more.setAttribute('aria-expanded','false');return;
          }
          more.disabled=true;results.hidden=false;empty(results,'Checking Spotify…');
          try{
            const artist=await profile();
            const albums=await cached(releases,artist.id,async()=>{
              const items=[];
              let offset=0;
              while(true){
                const page=await api('/artists/'+encodeURIComponent(artist.id)+'/albums?include_groups=album&limit=50&offset='+offset);
                if(!page.items)throw Error('Missing albums');
                items.push(...page.items);
                if(!page.next || !page.items.length)break;
                offset+=page.items.length;
              }
              return items;
            });
            const known=new Set(records.map(r=>app.editionBase(r.al)));
            const ids=new Set(app.catalog().map(r=>r.id));
            results.replaceChildren();
            for(const a of albums){
              if(app.excludedRelease(a.name) || /\bre[- ]?master(?:ed|s|ing)?\b/i.test(a.name))continue;
              const base=app.editionBase(a.name);
              if(!app.fullAlbum(a)||!base||known.has(base)||ids.has(a.id))continue;
              known.add(base);
              results.append(album(app.spotifyAlbumRec(a),true));
            }
            if(!results.children.length)empty(results,'No other albums found on Spotify.');
            more.setAttribute('aria-expanded','true');
          }catch{empty(results,'Couldn’t load albums from Spotify. Tap again to retry.');}
          finally{more.disabled=false;}
        });
        more.className='artistMore';
        more.setAttribute('aria-expanded','false');
        d.append(more,results);
      };
      d.open=opened.has(key);
      return d;
    }
    const rows=[...groups].map(artistRow);
    const sort=el('artistSort');
    const names=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
    sort.onchange=()=>{
      const field=sort.value;
      rows.sort((a,b)=>{
        const difference=field==='name'?0:b.dataset[field]-a.dataset[field];
        return difference || names.compare(a.dataset.artist,b.dataset.artist);
      });
      list.replaceChildren(...rows);
    };
    sort.onchange();
    search.oninput=()=>{
      const q=artistKey(search.value);
      for(const d of rows)d.hidden=!d.dataset.artist.includes(q);
      el('artistEmpty').hidden=rows.some(d=>!d.hidden);
    };
    search.oninput();
  }
  function switcher(id,original,panel,load){
    const buttons=Array.from(el(id).children);
    buttons.forEach((b,i)=>b.onclick=()=>{
      buttons.forEach(x=>x.setAttribute('aria-pressed',String(b===x)));
      el(original).hidden=!!i;
      if(id==='librarySwitch'){
        el('artistLibrary').hidden=i!==1;
        panel.hidden=i!==2;
        if(i===1){showArtists();return;}
      }else panel.hidden=!i;
      if(i)load();
    });
  }
  function gate(node,needLists=true){
    if(connected() && (!needLists || granted()))return false;
    node.innerHTML='<p>Connect Spotify to '+(needLists?'see your playlists, play songs and save changes.':'explore songs.')+'</p>';
    node.append(button(connected()?'Enable Spotify playlists':'Connect Spotify',connect));
    return true;
  }
  async function api(path,method='GET',body,upload=false){
    const session=generation;
    if(!connected())throw Error('Connect Spotify first.');
    if(Date.now()<blockUntil)throw Error('Spotify needs a break. Try again shortly.');
    const token=await new Promise(app.ensureToken);
    if(!token || session!==generation || !connected())throw Error('Reconnect Spotify in Settings.');
    const headers={Authorization:'Bearer '+token};
    if(body)headers['Content-Type']=upload?'image/jpeg':'application/json';
    const r=await fetch('https://api.spotify.com/v1'+path,{
      method,headers,body:body?(upload?body:JSON.stringify(body)):undefined
    });
    if(session!==generation || !connected())throw Error('Spotify session ended.');
    if(r.status===429)blockUntil=Date.now()+1000*(Number(r.headers.get('Retry-After'))||60);
    if(r.status===401)lsSet('sp_exp',0);
    if(!r.ok)throw Error(({401:'Reconnect Spotify in Settings.',403:'Spotify denied access. Check your playlist permissions.',
      404:'Spotify didn’t share this playlist.',429:'Spotify is busy. Try again shortly.'})[r.status] || 'Spotify could not complete this request ('+r.status+').');
    const text=await r.text();
    return text?JSON.parse(text):{};
  }
  async function eachPage(path,consume,current=()=>true){
    let offset=0;
    while(current()){
      const page=await api(path+'?limit=50&offset='+offset);
      if(!current() || !page.items?.length)break;
      consume(page.items,offset);
      offset+=page.items.length;
      if(!page.next)break;
    }
  }
  function catalog(force=false){
    if(catalogRequest)return catalogRequest;
    if(!force && Date.now()-listTime<180000)return Promise.resolve();
    const session=generation;
    catalogRequest=(async()=>{
      const me=await api('/me');
      if(!me.id)throw Error('Could not identify your Spotify account.');
      account=me.id;
      const found=[];
      await eachPage('/me/playlists',items=>found.push(...items.filter(p=>p?.id)));
      if(session!==generation)return;
      lists=found; listTime=Date.now();
      seedBadOmens();
      lists.forEach(p=>playlists.set(p.id,p));
      for(const link of linked()){
        if(!playlists.has(link.id))playlists.set(link.id,{...link,linkOnly:true});
      }
      app.renderHomeRows();
    })().finally(()=>{if(session===generation)catalogRequest=null;});
    return catalogRequest;
  }
  function metadata(id){
    if(playlists.has(id))return Promise.resolve(playlists.get(id));
    if(!pending.has(id)){
      pending.set(id,api('/playlists/'+id).then(p=>{
        if(p.id===id)playlists.set(id,p);
        return playlists.get(id);
      }).catch(()=>null).finally(()=>pending.delete(id)));
    }
    return pending.get(id);
  }
  function context(data){
    if(!active() || data?.device?.is_private_session)return '';
    const ctx=data?.context;
    const match=/^spotify:(?:user:[^:]+:)?playlist:([a-zA-Z0-9]+)$/.exec(ctx?.uri||'')
      || /^https:\/\/api\.spotify\.com\/v1\/playlists\/([a-zA-Z0-9]+)(?:[/?]|$)/.exec(ctx?.href||'');
    return match?.[1] || '';
  }
  // Keep only playlist IDs and their last observed times, on this device.
  function rememberLists(source){
    const cache=lsGet('jumpLists',{});
    const seen=new Map(account && cache.account===account ? cache.entries : []);
    for(const [id,at] of observed)seen.set(id,Math.max(at,seen.get(id)||0));
    for(const item of source){
      const id=context(item);
      const at=item.played_at ? Date.parse(item.played_at) : Date.now();
      if(id && at>(seen.get(id)||0))seen.set(id,at);
    }
    const recent=[...seen].filter(([,at])=>Date.now()-at<14*864e5)
      .sort((a,b)=>b[1]-a[1]).slice(0,10);
    observed=new Map(recent);
    if(account)lsSet('jumpLists',{account,entries:recent});
    history=recent.map(([id])=>id);
  }
  async function recent(items,now){
    if(!active())return;
    const session=generation;
    const source=now?.is_playing?[now,...(items || [])]:(items || []);
    order=[...new Set(source.flatMap(x=>[context(x),x.track?.album?.id || x.item?.album?.id]).filter(Boolean))];
    // Capture playback even if the library request fails or finishes much later.
    rememberLists(source);
    const loading=catalog().catch(()=>null);
    const fetchMissing=async()=>{
      if(session!==generation || !active())return;
      rememberLists([]);
      app.renderHomeRows();
      for(const id of new Set([...pins(),...history])){
        if(session!==generation || !active())return;
        if(!playlists.has(id) && await metadata(id))app.renderHomeRows();
      }
    };
    await Promise.all([fetchMissing(),loading.then(fetchMissing)]);
  }
  function observe(data){
    const id=context(data);
    if(!id)return;
    rememberLists([data]);
    order=[id,...order.filter(x=>x!==id)];
    metadata(id).then(app.renderHomeRows);
  }
  const mode=()=>active()?lsGet('jumpView','All'):'Albums';
  function mix(albums){
    if(mode()==='Albums')return albums;
    const pinned=pins();
    const choices=[...new Set([...pinned,...history])].map(id=>playlists.get(id)).filter(Boolean).map(playlist=>({playlist}));
    if(mode()==='Playlists')return choices;
    function priority(x){
      const id=x.playlist?.id || x.spotifyId;
      const pin=pinned.indexOf(id), pos=order.indexOf(id);
      return pin>=0 ? pin-100 : pos<0?999:pos;
    }
    const mixed=[...albums,...choices].sort((a,b)=>priority(a)-priority(b));
    // Keep two real playlist choices within the first six, even when the
    // last 50 tracks are all album plays. Preserve the other items' order.
    choices.slice(0,2).forEach((choice,i)=>{
      const at=mixed.indexOf(choice), slot=2+i*3;
      if(at>slot)mixed.splice(slot,0,mixed.splice(at,1)[0]);
    });
    return mixed;
  }
  function filter(section){
    if(!active())return;
    const select=document.createElement('select');
    select.id='jumpView';select.setAttribute('aria-label','Jump back in filter');
    for(const value of ['All','Albums','Playlists'])select.add(new Option(value,value,false,mode()===value));
    select.onchange=()=>{lsSet('jumpView',select.value);section.lastChild.scrollLeft=0;app.renderHomeRows();};
    section.firstChild.append(select);
    section.hidden=false;
    if(!section.lastChild.children.length){
      const message=button('Play or pin a playlist from Library →',()=>openLibrary());
      message.className='sec-action';
      if(mode()==='Albums')message.textContent='No recent albums · Browse playlists →';
      section.lastChild.append(message);
    }
  }
  function playList(id,position){
    const body={context_uri:'spotify:playlist:'+id};
    if(position!=null)body.offset={position};
    app.play(body);
  }
  function playlistPlay(p,text){
    const b=button(text,()=>playList(p.id),'Play '+p.name);
    b.className='listPlay';
    return b;
  }
  function cover(p){
    const tile=document.createElement('div');
    tile.className='cover playlistCover';
    const detail=button('',()=>openLibrary(p),p.name+' · Open playlist');
    detail.innerHTML='<div class="cover-img">'+image(p)+'<span class="musicBadge">'+(pins().includes(p.id)?'Pinned':'Playlist')+'</span></div><div class="cover-al">'+esc(p.name)+'</div>';
    const badge=detail.querySelector('.musicBadge');
    badge.className='cover-ar';
    badge.textContent=pins().includes(p.id)?'Pinned playlist':'Playlist';
    detail.append(badge);
    tile.append(detail);
    if(!p.linkOnly)tile.append(playlistPlay(p,''));
    return tile;
  }
  function openLibrary(p){
    app.showPage('library');el('librarySwitch').lastElementChild.click();
    if(p)showList(p);
  }
  function pinButton(p){
    const label=()=>pins().includes(p.id)?'Unpin':'Pin';
    const b=button(label(),()=>{
      const ids=pins();
      if(!ids.includes(p.id) && ids.length>=10){toast('Unpin a playlist first.');return;}
      lsSet('musicPins_'+account,ids.includes(p.id)?ids.filter(id=>id!==p.id):[p.id,...ids]);
      if(mode()==='Albums' && !ids.includes(p.id))lsSet('jumpView','All');
      b.textContent=label();app.renderHomeRows();
      toast(label()==='Unpin'?'Pinned to Jump back in on this device':'Unpinned');
    },'Pin or unpin '+p.name);
    return b;
  }
  const mine=p=>!!account && p.owner?.id===account;
  function listRow(p,click){
    const row=document.createElement('div');row.className='musicLine';
    const count=(p.items || p.tracks)?.total;
    const main=button('',click);
    main.className='musicLead';
    main.innerHTML=image(p)+'<span><b>'+esc(p.name)+'</b><small>'+esc(mine(p)?'By you':p.owner?.display_name || 'Playlist')+(count!=null?' · '+count+' items':'')+'</small></span>';
    row.append(main);return row;
  }
  async function showLibrary(force=false){
    const version=++libraryVersion;
    if(gate(library))return;
    empty(library,'Loading playlists…');
    try{
      await catalog(force);
      if(version!==libraryVersion)return;
      library.innerHTML='<div class="musicTools"></div><div class="musicGrid"></div>';
      const tools=library.firstChild;
      tools.append(button('＋ New playlist',()=>edit()),button('Build from favorites',favorites),button('Add Spotify link',addPlaylistLink),button('Refresh',()=>showLibrary(true)));
      const grid=library.lastChild;
      const available = libraryLists();
      if(!available.length)grid.textContent='No saved playlists yet.';
      for(const p of available){
        const row=listRow(p,()=>showList(p));
        row.append(pinButton(p));
        if(!p.linkOnly)row.append(playlistPlay(p,''));
        grid.append(row);
      }
    }catch(e){if(version===libraryVersion){empty(library,e.message+' ');library.append(button('Retry',()=>showLibrary(true)),button('Reconnect',connect));}}
  }
  function showList(p){
    const version=++libraryVersion;
    library.replaceChildren(button('‹ All playlists',()=>showLibrary()));
    const header=document.createElement('div');
    header.className='musicHero';
    header.innerHTML=image(p)+'<div><h2>'+esc(p.name)+'</h2>'+spotifyLink('playlist',p.id)+'</div>';
    const tools=document.createElement('div');tools.className='musicTools';
    if(!p.linkOnly)tools.append(playlistPlay(p,'Play playlist'));
    tools.append(pinButton(p));
    if(linked().some(link=>link.id===p.id))tools.append(button('Remove saved link',()=>{
      lsSet('musicLinks_'+account,linked().filter(link=>link.id!==p.id));
      if(p.linkOnly){
        playlists.delete(p.id);
        lsSet('musicPins_'+account,pins().filter(id=>id!==p.id));
      }
      showLibrary();
      app.renderHomeRows();
    }));
    if(mine(p))tools.append(button('Edit playlist',()=>edit(p)));
    const body=document.createElement('div');
    library.append(header,tools,body);
    if(p.linkOnly)body.textContent='Open this playlist in Spotify to see or play its tracks.';
    else tracks(p.id,body,()=>version===libraryVersion);
  }
  function wrapSong(list,row,song,albumId){
    const line=document.createElement('div');line.className='trackActions';
    line.append(row);
    const heart=app.trackHeart(song,albumId);
    if(heart)line.append(heart);
    if(!row.disabled)line.append(button('＋',()=>picker(song),'Add '+song.name+' to playlist'));
    list.append(line);
  }
  async function tracks(id,list,current,highlight){
    empty(list,'Loading playlist…');
    let count=0;
    try{
      await eachPage('/playlists/'+id+'/items',(items,offset)=>{
        if(!offset)list.replaceChildren();
        items.forEach((entry,i)=>{
          const t=entry?.item || entry?.track;
          if(!t?.id || t.type==='episode' || t.is_local)return;
          const pos=offset+i;
          const row=button('',()=>playList(id,pos));
          row.className='songRow';row.dataset.id=t.id;row.dataset.original=t.linked_from?.id || '';
          row.disabled=t.is_playable===false || !!t.restrictions;
          const seconds=Math.floor(t.duration_ms/1000);
          row.innerHTML='<span class="songNum">'+(pos+1)+'</span><span class="meters" aria-hidden="true"><i></i><i></i><i></i></span><span class="songName">'+esc(t.name)+'<small>'+esc(t.artists?.[0]?.name)+'</small></span><small>'+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+'</small>';
          wrapSong(list,row,t);count++;
        });
        if(highlight)highlight();
      },current);
      if(current() && !count)empty(list,'No playable songs here yet.');
    }catch(e){
      if(!current())return;
      if(!count)list.replaceChildren();
      const msg=document.createElement('p');
      msg.textContent=e.message+' ';
      msg.insertAdjacentHTML('beforeend',spotifyLink('playlist',id));
      list.append(msg,button('Retry',()=>tracks(id,list,current,highlight)));
    }
  }
  function modal(title){
    dialog.innerHTML='<header><h2 id="musicTitle">'+esc(title)+'</h2></header><div class="musicBody"></div><p role="status"></p>';
    dialog.setAttribute('aria-labelledby','musicTitle');
    dialog.firstChild.append(button('×',()=>dialog.close(),'Close'));
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    return dialog.children[1];
  }
  const status=text=>{dialog.lastElementChild.textContent=text;};
  function addPlaylistLink(){
    const body=modal('Add Spotify playlist');
    const form=document.createElement('form');
    form.innerHTML='<label>Spotify playlist link<input name="playlist" placeholder="https://open.spotify.com/playlist/…" required></label>'+
      '<label hidden>Playlist name<input name="playlistName" maxlength="100"></label><button type="submit">Save playlist</button>';
    body.append(form);
    const nameInput=form.elements.playlistName;
    const session=generation;
    form.onsubmit=async event=>{
      event.preventDefault();
      const id=playlistId(form.elements.playlist.value);
      if(!id){status('Paste an open.spotify.com playlist link or a Spotify playlist URI.');return;}
      const existing=libraryLists().find(p=>p.id===id);
      if(existing){dialog.close();showList(existing);return;}
      form.inert=true;
      status('Looking up playlist…');
      const found=await metadata(id);
      if(session!==generation || !dialog.open || !body.isConnected)return;
      const name=found?.name || nameInput.value.trim();
      if(!name){
        nameInput.parentElement.hidden=false;
        nameInput.required=true;
        form.inert=false;
        nameInput.focus();
        status('Spotify didn’t share the name. Enter it to save the link.');
        return;
      }
      lsSet('musicLinks_'+account,[{id,name},...linked()]);
      const added=found || {id,name,linkOnly:true};
      playlists.set(id,added);
      dialog.close();
      showList(added);
      app.renderHomeRows();
    };
  }
  function requireAccess(){
    if(active())return true;
    const panel=modal('Spotify playlists');
    gate(panel);
    panel.querySelector('button').onclick=()=>{dialog.close();connect();};
    return false;
  }
  async function picker(song){
    if(!requireAccess())return;
    const body=modal('Add to playlist');
    body.textContent='Loading playlists…';
    try{
      await catalog();
      if(!body.isConnected)return;
      body.replaceChildren(button('＋ New playlist',()=>edit(null,[song])));
      for(const p of lists.filter(p=>mine(p)||p.collaborative)){
        body.append(listRow(p,async()=>{
          if(body.inert)return;
          body.inert=true;
          status('Adding '+song.name+'…');
          try{
            await api('/playlists/'+p.id+'/items','POST',{uris:['spotify:track:'+song.id]});
            listTime=0;
            if(body.isConnected)dialog.close();
            toast('Added to '+p.name);
          }catch(e){if(body.isConnected){status(e.message);body.inert=false;}}
        }));
      }
    }catch(e){empty(body,e.message);}
  }
  async function jpeg(file){
    if(file.type!=='image/jpeg' || file.size>196608)throw Error('Choose a JPEG up to 192 KB for Spotify.');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=()=>reject(Error('Could not read image.'));
      reader.readAsDataURL(file);
    });
  }
  function edit(p,songs=[],defaultName=''){
    if(!requireAccess())return;
    const body=modal(p?'Edit playlist':'New private playlist');
    const form=document.createElement('form');
    form.innerHTML='<label>Name<input required maxlength="100" name="titleText"></label><label>Description<textarea maxlength="300" name="details"></textarea></label><label>Cover · JPEG up to 192 KB<input name="art" type="file" accept="image/jpeg"></label><button type="submit">'+(p?'Save changes':'Create on Spotify'+(songs.length?' · '+songs.length+' songs':''))+'</button>';
    body.append(form);
    form.elements.titleText.value=p?.name || defaultName;
    form.elements.details.value=p?.description || '';
    let target=p,offset=0;
    form.onsubmit=async event=>{
      event.preventDefault();
      const name=form.elements.titleText.value.trim();
      if(!name || body.inert)return;
      body.inert=true;
      status('Saving to Spotify…');
      try{
        const file=form.elements.art.files[0];
        const art=file?await jpeg(file):null;
        const details={name,description:form.elements.details.value};
        if(!target){
          target=await api('/me/playlists','POST',{...details,public:false});
          if(!target.id)throw Error('Spotify did not return a playlist ID.');
        }else await api('/playlists/'+target.id,'PUT',details);
        listTime=0;
        Object.assign(target,details);
        playlists.set(target.id,target);
        while(offset<songs.length){
          const uris=songs.slice(offset,offset+100).map(t=>'spotify:track:'+t.id);
          await api('/playlists/'+target.id+'/items','POST',{uris});
          offset+=uris.length;
        }
        if(art)await api('/playlists/'+target.id+'/images','PUT',art,true);
        if(body.isConnected)dialog.close();
        app.renderHomeRows();
        if(!library.hidden)showLibrary(true);
        toast('Saved '+name+' on Spotify');
      }catch(e){
        if(body.isConnected){
          body.inert=false;
          if(target)form.querySelector('button').textContent='Retry save';
          status((target && !p?'Created playlist · '+offset+' songs confirmed. ':'')+e.message);
        }
      }
    };
  }
  const matches=(a,b)=>artistKey(a||'')===artistKey(b||'');
  const playable=t=>t?.id && t.album?.id && !t.is_local && t.is_playable!==false && !t.restrictions;
  async function search(artist,title,album){
    const q='artist:"'+artist+'" track:"'+title+'"'+(album?' album:"'+album+'"':'');
    const result=await api('/search?type=track&limit=10&q='+encodeURIComponent(q));
    return (result.tracks?.items || []).filter(t=>playable(t) && matches(t.name,title) && t.artists.some(a=>matches(a.name,artist)));
  }
  async function favorites(){
    if(!requireAccess())return;
    const body=modal('Favorite tracks');
    const entries=new Map();
    for(const rec of app.catalog())for(const event of rec.events || []){
      for(const title of app.favoriteTitles(event.fav))entries.set(rec.key+'|'+title,{rec,title});
    }
    for(const x of app.heartedSongs())entries.set(x.rec.key+'|'+x.title,x);
    if(!entries.size){body.textContent='Pick favorite tracks when logging an album. Your selections will appear here.';return;}
    const chosen=new Map(), matched=new Set();
    const save=button('Create playlist',()=>edit(null,[...chosen.values()],'Spin Tracker Favorites'));
    save.disabled=true;body.append(save);
    function update(){
      save.disabled=!chosen.size;save.textContent='Create playlist · '+chosen.size;
    }
    let skipped=0;
    try{
      for(const {rec,title} of entries.values()){
        if(!dialog.open || !body.isConnected)return;
        status('Matching '+title+'…');
        const tracks=await search(rec.ar,title,rec.al);
        if(!dialog.open || !body.isConnected)return;
        const song=tracks.find(t=>t.album.id===rec.id) || tracks.find(t=>matches(t.album.name,rec.al));
        if(!song){skipped++;continue;}
        if(matched.has(song.id))continue;
        matched.add(song.id);
        chosen.set(song.id,song);
        const label=document.createElement('label');
        label.className='favoriteChoice';
        label.innerHTML='<input type="checkbox" checked> '+esc(title)+' · '+esc(rec.ar);
        label.firstChild.onchange=e=>{if(e.target.checked)chosen.set(song.id,song);else chosen.delete(song.id);update();};
        body.append(label);update();
      }
      if(body.isConnected)status(skipped?skipped+' unmatched favorites skipped.':'Review your selections before creating.');
    }catch(e){if(body.isConnected)status(e.message);}
  }

  // Source candidates from album ratings and public listening-session associations.
  // Search results are suggestions, never presented as a Spotify popularity ranking.
  const modes=['For You','New Artists','Deep Cuts'];
  let modeIndex=0,rotation=0;
  async function seeds(){
    const rated=new Map();
    for(const rec of app.catalog()){
      if(app.score(rec)>=85 && !app.excludedRelease(rec.al))rated.set(artistKey(rec.ar),rec.ar);
    }
    const familiar=Array.from(rated.values(),name=>({name,reason:'From your 85+ albums'}));
    const graph=modeIndex===2?null:await app.graph().catch(()=>null);
    const related=graph?app.matches(graph).map(a=>({name:a.name,reason:'Similar to '+a.sources.slice(0,2).join(' and ')})):[];
    if(graph){
      const seen=new Set([...app.catalog().map(r=>artistKey(r.ar)),...related.map(a=>artistKey(a.name))]);
      function add(a,b){
        if(!rated.has(artistKey(a)) || seen.has(artistKey(b)))return;
        seen.add(artistKey(b));related.push({name:b,reason:'Similar to '+a});
      }
      for(const [a,targets] of Object.entries(graph))for(const b of targets){add(a,b);add(b,a);}
    }
    if(modeIndex===1)return related;
    if(modeIndex===2)return familiar;
    const result=related.slice();
    familiar.forEach((a,i)=>result.splice(2+i*3,0,a));
    return result;
  }
  async function candidates(name){
    if(!appleCache.has(name)){
      const response=await fetch('https://itunes.apple.com/search?term='+encodeURIComponent(name)+'&entity=song&limit=10&country=US');
      if(!response.ok)throw Error('Song catalog unavailable.');
      const data=await response.json();
      appleCache.set(name,[...new Set(data.results.filter(t=>matches(name,t.artistName) && t.trackName &&
        !app.excludedRelease(t.trackName) && !app.excludedRelease(t.collectionName)).map(t=>t.trackName))]);
    }
    return appleCache.get(name);
  }
  function songCard(t,seed){
    const row=document.createElement('article');
    row.className='musicResult';
    const play=button('',()=>app.play({uris:['spotify:track:'+t.id]}),'Play '+t.name+' by '+seed.name);
    play.className='musicLead';
    play.innerHTML=image(t.album)+'<span><b>'+esc(t.name)+'</b><small>'+esc(seed.name)+' · '+esc(t.album.name)+'</small></span><strong aria-hidden="true"></strong>';
    const add=button('＋',()=>picker(t),'Add '+t.name+' to playlist');
    const more=button('•••',()=>{
      const body=modal(t.name);
      const rec=app.record(t.album);
      const act=(label,fn)=>button(label,()=>{dialog.close();fn();});
      if(app.fullAlbum(t.album)){
        body.append(act('View album',()=>app.view(rec)));
        if(!app.isSaved(rec))body.append(act('Add album to queue',()=>app.toggleSaved(rec)));
      }
      body.append(act('More from '+seed.name,()=>showSongs(seed)),act('Not interested',()=>{
        lsSet('hiddenSongs',[...new Set([...lsGet('hiddenSongs',[]),t.id])]);
        row.remove();toast('Song hidden');
      }));
      body.insertAdjacentHTML('beforeend',spotifyLink('track',t.id));
    },'More options for '+t.name);
    const controls=document.createElement('div');controls.className='musicLine';
    controls.append(play,add,more);
    const why=document.createElement('small');why.textContent=seed.reason;
    row.append(controls,why);return row;
  }
  async function showSongs(only){
    delete explore.dataset.interrupted;
    const version=++songVersion;
    if(gate(explore,false))return;
    explore.innerHTML='<h2>Explore songs</h2><div class="musicTools"></div><div class="musicGrid"></div><p role="status"></p>';
    const tools=explore.querySelector('.musicTools'), grid=tools.nextElementSibling, note=grid.nextElementSibling;
    modes.forEach((label,i)=>{
      const b=button(label,()=>{rotation=0;modeIndex=i;showSongs();});
      b.setAttribute('aria-pressed',String(!only && i===modeIndex));tools.append(b);
    });
    tools.append(button('↻ Surprise me',()=>{rotation++;showSongs();}));
    if(only)grid.before(button('‹ Back · '+only.name,()=>showSongs()));
    note.textContent='Finding songs…';
    const seen=new Set(lsGet('hiddenSongs',[]));
    const valid=()=>{
      if(version!==songVersion || !connected() || explore.hidden)return false;
      if(el('page-discover').classList.contains('active'))return true;
      explore.dataset.interrupted='yes';
      return false;
    };
    let failed=0;
    try{
      const artists=only?[only]:await seeds();
      for(let i=0;i<Math.min(artists.length,9) && grid.children.length<6;i++){
        if(!valid())return;
        const seed=artists[(i+rotation*5)%artists.length];
        let titles;
        try{titles=await candidates(seed.name);}catch(e){failed++;continue;}
        if(modeIndex===2 && !only)titles=titles.slice(3).reverse();
        for(let j=0;j<Math.min(only?10:2,titles.length);j++){
          if(!valid())return;
          const title=titles[(j+rotation)%titles.length];
          const tracks=await search(seed.name,title);
          if(!valid())return;
          const t=tracks.find(t=>app.fullAlbum(t.album) && !app.excludedRelease(t.album.name) &&
            !app.excludedRelease(t.name) && !app.albumIsDismissed(t.album) && !seen.has(t.id));
          if(!t)continue;
          seen.add(t.id);
          grid.append(songCard(t,seed));
          if(!only)break;
        }
      }
      note.textContent=grid.children.length?(modeIndex===2?'Later catalog matches from artists you rated highly.':'Selected from your ratings and ListenBrainz artist connections.') :
        failed?'Song search is unavailable. Try again shortly.':'No matches in this set. Try another mode or rate more albums.';
    }catch(e){note.textContent=e.message;}
  }
  switcher('librarySwitch','libraryAlbums',library,showLibrary);
  const discoverTabs = [...el('discoverSwitch').children];
  discoverTabs.forEach(tab => tab.onclick = () => {
    for (const button of discoverTabs) {
      const active = button === tab;
      button.setAttribute('aria-pressed',String(active));
      el(button.getAttribute('aria-controls')).hidden = !active;
    }
    app.refreshRadar();
    if (tab.getAttribute('aria-controls') === 'exploreSongs') showSongs();
  });
  function resume(){
    if(!explore.hidden && explore.dataset.interrupted)showSongs();
  }
  return {showArtists,resume,recent,observe,filter,mix,context,reset,tracks,wrapSong,cover,connect,name:id=>playlists.get(id)?.name || 'Playlist'};
};

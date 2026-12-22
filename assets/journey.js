(()=>{
  const eras={
    1950:['Birth of rock','#ffbc64'],1960:['The British Invasion','#b996ff'],
    1970:['The classic rock era','#ff9749'],1980:['Rock goes mainstream','#ff84c2'],
    1990:['The alternative decade','#6ee7b7'],2000:['Post-grunge and new sounds','#79baff'],
    2010:['Modern era','#cab1ff'],2020:['A new decade','#70e5e9']
  };
  const root=document.getElementById('journeyCards'), nav=document.getElementById('eraNav');
  const bin=document.getElementById('recordBin');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function node(parent,tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    parent.append(el);
    return el;
  }
  function image(parent,a,cls){
    if(!a.im)return;
    const img=node(parent,'img',cls);
    img.alt='';img.loading='lazy';img.src=a.im;
  }

  // Each ribbon meets the next at x=50. Leave room for keys as the strings narrow.
  function center(y,h){
    const t=(y-h+200)/200;
    return t<0 ? 50-12*Math.pow(Math.sin(Math.PI*y/(h-200)),2) : 50+17*Math.sin(t*Math.PI*2)*Math.sin(t*Math.PI);
  }
  function draw({rail,color,next,index}){
    const h=rail.clientHeight;
    if(h<220 || rail.dataset.height===String(h))return;
    rail.dataset.height=h;
    const id='stringFade'+index;
    const x=y=>center(y,h);
    const start=h-170, end=h-30;
    const width=y=>25-12*Math.max(0,1-Math.min(Math.abs(y-start),Math.abs(y-end))/36);
    function line(a,b,f){
      let d='M'+f(a)+' '+a;
      for(let y=a+4;y<b;y+=4)d+=' L'+f(y).toFixed(2)+' '+y;
      return d+' L'+f(b)+' '+b;
    }
    let svg='<svg viewBox="0 0 100 '+h+'" preserveAspectRatio="none" width="100%" height="100%">'+
      '<defs><linearGradient id="'+id+'" x1="0" x2="0" y1="0" y2="1" gradientUnits="userSpaceOnUse" gradientTransform="scale(1 '+h+')">'+
      '<stop offset="'+start/h+'" stop-color="'+color+'"/><stop offset="1" stop-color="'+next+'"/></linearGradient></defs>';
    const ink='url(#'+id+')';
    svg+='<path d="'+line(0,h,x)+'" stroke="'+ink+'" stroke-width="50" opacity=".13" fill="none"/>';
    for(const [a,b] of [[0,start],[end,h]]){
      for(let i=0;i<6;i++){
        const d=line(a,b,y=>x(y)+width(y)*(i/2.5-1));
        svg+='<path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="1.65"/>';
      }
    }
    for(let y=20;y<start-20;y+=38){
      svg+='<path d="M'+(x(y)-width(y)-2)+' '+y+'h'+(width(y)*2+4)+'" stroke="#e1e6ff" opacity=".75" stroke-width="2"/>';
      if(y%76===20 && y+36<start)svg+='<circle cx="'+x(y+19)+'" cy="'+(y+19)+'" r="4" fill="#fffaed"/>';
    }
    // Two octaves, with black keys in groups of two and three.
    for(const dark of [false,true])for(let i=0;i<14;i++){
      if(dark && [2,6].includes(i%7))continue;
      const y=start+i*10+(dark?7:0), z=y+(dark?6:10);
      const w=t=>13+15*Math.sin(Math.PI*(t-start)/140);
      const left=t=>x(t)-w(t),right=t=>x(t)+w(t)*(dark?.18:1);
      svg+='<path d="M'+left(y)+' '+y+' L'+right(y)+' '+y+' L'+right(z)+' '+z+' L'+left(z)+' '+z+'Z" fill="'+(dark?'#101224':'#e1def3')+'" stroke="#15192b" stroke-width=".8"/>';
    }
    rail.innerHTML=svg+'</svg>';
  }
  let chapters=[],source,frame;
  function follow(){
    frame=0;
    if(!root.offsetHeight || !chapters.length)return;
    const anchor=Math.min(innerHeight*.33,240);
    let current=chapters[0];
    for(const c of chapters){
      if(c.section.getBoundingClientRect().top<=anchor)current=c;
    }
    const {section,glow,color}=current;
    for(const c of chapters){
      if(c===current)c.tab.setAttribute('aria-current','true');
      else c.tab.removeAttribute('aria-current');
      c.glow.hidden=c!==current || reduced.matches;
    }
    nav.style.setProperty('--era',color);
    const h=section.offsetHeight,y=Math.max(0,Math.min(h,anchor-section.getBoundingClientRect().top));
    glow.style.top=y+'px';glow.style.left=center(y,h)+'%';
  }
  function update(){if(!frame)frame=requestAnimationFrame(follow)}
  const resize=new ResizeObserver(entries=>{
    for(const entry of entries){
      const chapter=chapters.find(c=>c.rail===entry.target);
      if(chapter)draw(chapter);
    }
    update();
  });
  window.addEventListener('scroll',update,{passive:true});
  reduced.addEventListener('change',update);
  window.spinJourney=(albums,scoreColor,open)=>{
    if(source===albums){update();return}
    source=albums;
    const expanded=new Set(chapters.filter(c=>c.more?.getAttribute('aria-expanded')==='true').map(c=>c.year));
    resize.disconnect();chapters=[];root.replaceChildren();nav.replaceChildren();bin.replaceChildren();
    const groups=new Map();
    for(const a of albums){
      const year=Math.floor(parseInt(a.yr,10)/10)*10 || 0;
      if(!groups.has(year))groups.set(year,[]);
      groups.get(year).push(a);
    }
    const years=[...groups.keys()].sort((a,b)=>a-b);
    years.forEach((year,index)=>{
      const [title,color]=eras[year] || ['Other releases','#bad0ec'];
      const next=eras[years[index+1]]?.[1] || color;
      const list=groups.get(year).sort((a,b)=>Number(b.sc)-Number(a.sc));
      const top=list[0];
      image(bin,top,'');
      const section=node(root,'section','chapter');
      section.style.setProperty('--era',color);
      section.id='decade-'+year;
      const tab=node(nav,'button','',year?String(year).slice(-2)+'s':'Other');
      tab.setAttribute('aria-label',year?year+'s':title);
      tab.onclick=()=>section.scrollIntoView({behavior:reduced.matches?'instant':'smooth'});
      const side=node(section,'div','instrument');
      side.setAttribute('aria-hidden','true');
      const rail=node(side,'div','strings'),glow=node(side,'i','traveler');
      const chapter={year,index,color,next,section,rail,glow,tab};
      chapters.push(chapter);resize.observe(rail);
      node(section,'h2','',year?year+'s':'Other');
      const sub=node(section,'div','eraLabel',title);
      node(sub,'span','',list.length+' album'+(list.length===1?'':'s'));
      function card(a,poster){
        const btn=node(poster?section:grid,'button',poster?'poster':'eraCover');
        btn.onclick=()=>open(a);
        btn.title=a.al+' — '+a.ar;
        btn.setAttribute('aria-label',btn.title+(a.sc!=null?', score '+a.sc:''));
        let label=btn;
        if(poster){
          image(btn,a,'posterScene');
          const sleeve=node(btn,'span','sleeve');
          image(sleeve,a,'');
          label=node(btn,'span','posterCopy');
          node(label,'small','','Highest rated');
          node(label,'strong','',a.al);
          node(label,'span','',a.ar);
        }else image(btn,a,'');
        if(!a.im && !poster)node(btn,'span','missingArt',a.al);
        if(a.sc!=null && a.sc!=='')node(label,'b','',a.sc).style.background=scoreColor(Number(a.sc));
      }
      const grid=document.createElement('div');
      grid.className='eraGrid';grid.id='covers-'+year;
      card(top,true);
      section.append(grid);
      const fill=all=>{
        grid.replaceChildren();
        list.slice(1,all?undefined:7).forEach(a=>card(a,false));
      };
      if(list.length>7){
        const more=chapter.more=node(section,'button','eraMore');
        more.setAttribute('aria-controls',grid.id);
        function toggle(all){
          fill(all);
          more.textContent=all?'Show less':'All '+list.length+' albums';
          more.setAttribute('aria-expanded',String(all));
        }
        more.onclick=()=>{
          const closing=more.getAttribute('aria-expanded')==='true';
          toggle(!closing);
          if(closing)section.scrollIntoView({behavior:'instant'});
        };
        toggle(expanded.has(year));
      }else fill(true);
    });
    update();
  };
})();

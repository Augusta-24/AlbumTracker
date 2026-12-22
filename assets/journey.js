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
    img.onerror=()=>{img.hidden=true;if(cls!=='posterScene' && parent!==bin)node(parent,'span','missingArt',a.al)};
    img.alt='';img.loading='lazy';img.src=a.im;
  }

  // Sample a shallow S in poster coordinates. Keys and frets share its cross sections.
  function point(t,v){
    const u=2*t-1;
    return [1000*t+v*(12-28*u*u),99-36*u-60*u*u*u+v*(31-6*u*u)];
  }
  function bridge(parent,keys,reverse){
    const rail=node(parent,'div','bridge'+(reverse?' reverse':''));
    rail.setAttribute('aria-hidden','true');
    const id=parent.id+'-ink';
    const gradient=(name,colors,vertical=false)=>'<linearGradient id="'+id+name+'" x2="'+(vertical?0:1)+'" y2="'+(vertical?1:0)+'">'+
      colors.map((c,i)=>'<stop offset="'+i/(colors.length-1)+'" stop-color="'+c+'"/>').join('')+'</linearGradient>';
    const paint=name=>'url(#'+id+name+')';
    const p=(t,v,z=0)=>{
      const [x,y]=point(t,v);
      return x.toFixed(2)+' '+(y+z).toFixed(2);
    };
    function line(a,b,v,z=0){
      const n=Math.ceil(Math.abs(b-a)*90);
      let d='';
      for(let i=0;i<=n;i++)d+=' L'+p(a+(b-a)*i/n,v,z);
      return d;
    }
    let svg='<svg viewBox="0 0 1000 205" preserveAspectRatio="none"><defs>'+
      gradient('edge',['#120d16','#895447','#32191b','#b06d47','#160e17'])+
      gradient('wood',['#211019','#6f3226','#28151c','#56231e','#291622'])+
      gradient('ivory',['#8f7791','#f5dfce','#fff4e1','#d6bdbe','#75627b'])+
      gradient('black',['#090915','#474254','#13111b','#050511'],true)+
      gradient('metal',['#bc7a46','#ffdf9c','#f6b86a','#fff4ca','#a35d36'])+'</defs>';
    const path=(d,fill,stroke='none',width=1)=>{svg+='<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'};
    const strip=(v,w)=>'M'+p(-.05,v)+line(-.05,1.05,v)+line(1.05,-.05,w)+'Z';
    path('M'+p(-.05,1)+line(-.05,1.05,1)+line(1.05,-.05,1,10)+'Z',paint('edge'));
    path(strip(-1,1),paint(keys?'ivory':'wood'));
    if(keys){
      const count=35;
      for(let i=-1;i<=count+1;i++){
        const t=i/count;
        path('M'+p(t,-1)+' L'+p(t,1)+' L'+p(t,1,10),'none','#362337',1.4);
        path('M'+p(t+.002,-1)+' L'+p(t+.002,1),'none','#ffffff85');
        if([0,3].includes((i+7)%7))continue;
        const a=t-.008,b=t+.008;
        path('M'+p(a,-1)+' L'+p(b,-1)+' L'+p(b,.22)+' L'+p(a,.22)+'Z','#080712');
        path('M'+p(a,-1)+' L'+p(b,-1)+' L'+p(b,.08)+' L'+p(a,.08)+'Z',paint('black'),'#645968',.7);
      }
    }else{
      for(let i=1;i<26;i++){
        const v=i/13-1;
        path('M'+p(-.05,v)+line(-.05,1.05,v),'none',i%2?'#0002':'#ffd29a14',.8);
      }
      for(let i=0;i<=20;i++){
        const t=i/20;
        path('M'+p(t,-1)+' L'+p(t,1),'none',paint('metal'),3);
        if(i%3===1){
          const [x,y]=point(t+.025,0);
          svg+='<ellipse cx="'+x+'" cy="'+y+'" rx="7" ry="5" fill="#fce5c7"/>';
        }
      }
      for(let i=0;i<6;i++){
        const v=i*.32-.8;
        path('M'+p(-.05,v)+line(-.05,1.05,v),'none',paint('metal'),1.7-i*.18);
      }
    }
    path('M'+p(-.05,-1)+line(-.05,1.05,-1),'none','currentColor',2);
    rail.innerHTML=svg+'</svg>';
    return node(rail,'i','traveler');
  }
  let chapters=[],source,frame;
  function follow(){
    frame=0;
    if(!root.offsetHeight || !chapters.length)return;
    const anchor=Math.min(innerHeight*.33,240);
    let current=chapters[0];
    for(const c of chapters){
      const rect=c.section.getBoundingClientRect();
      if(rect.top<=anchor)current=c;
      const t=Math.min(1,Math.max(0,(innerHeight*.84-rect.bottom)/(innerHeight*.71)));
      const [x,y]=point(1-t,-1);
      c.glow.style.left=x/10+'%';
      c.glow.style.top=y/2.05+'%';
      c.glow.hidden=reduced.matches || t===0 || t===1;
    }
    for(const c of chapters){
      if(c===current)c.tab.setAttribute('aria-current','true');
      else c.tab.removeAttribute('aria-current');
    }
    nav.style.setProperty('--era',current.color);
  }
  function update(){if(!frame)frame=requestAnimationFrame(follow)}
  window.addEventListener('resize',update);
  window.addEventListener('scroll',update,{passive:true});
  reduced.addEventListener('change',update);
  window.spinJourney=(albums,scoreColor,open)=>{
    if(source===albums){update();return}
    source=albums;
    chapters=[];root.replaceChildren();nav.replaceChildren();bin.replaceChildren();
    const groups=new Map();
    for(const a of albums){
      const year=Math.floor(parseInt(a.yr,10)/10)*10 || 0;
      if(!groups.has(year))groups.set(year,[]);
      groups.get(year).push(a);
    }
    const years=[...groups.keys()].sort((a,b)=>a-b);
    years.forEach((year,index)=>{
      const [title,color]=eras[year] || ['Other releases','#bad0ec'];

      const list=groups.get(year).sort((a,b)=>Number(b.sc)-Number(a.sc));
      const top=list[0];
      for(const a of list.slice(0,2)) image(bin,a,'');
      const section=node(root,'section','chapter');
      section.style.setProperty('--era',color);
      section.id='decade-'+year;
      const tab=node(nav,'button','',year?String(year).slice(-2)+'s':'Other');
      tab.setAttribute('aria-label',year?year+'s':title);
      tab.onclick=()=>section.scrollIntoView({behavior:reduced.matches?'instant':'smooth'});
      image(section,top,'posterScene');
      const intro=node(section,'div','eraIntro');
      node(intro,'h2','',year?year+'s':'Other');
      const sub=node(intro,'div','eraLabel',title);
      node(sub,'span','',list.length+' album'+(list.length===1?'':'s'));
      function card(a,poster){
        const btn=node(poster?section:grid,'button',poster?'poster':'eraCover');
        btn.onclick=()=>open(a);
        btn.title=a.al+' — '+a.ar;
        btn.setAttribute('aria-label',btn.title+(a.sc!=null?', score '+a.sc:''));
        let label=btn;
        if(poster){

          const sleeve=node(btn,'span','sleeve');
          image(sleeve,a,'');
          if(!a.im)node(sleeve,'span','missingArt',a.al);
          label=node(btn,'span','posterCopy');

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
      list.slice(1,7).forEach(a=>card(a,false));
      const glow=bridge(section,index%2===1,index%2===0);
      chapters.push({color,section,glow,tab});
    });
    update();
  };
})();

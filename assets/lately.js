(() => {
  const periods = {week: '7 days', month: '30 days', year: '12 months'};
  const fullDate = new Intl.DateTimeFormat(undefined, {weekday:'short', month:'short', day:'numeric', year:'numeric'});
  const shortDate = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'});
  const weekday = new Intl.DateTimeFormat(undefined, {weekday:'long'});
  const dayKey = date => [date.getFullYear(), date.getMonth()+1, date.getDate()].join('-');
  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()+days);
  }
  function yearEarlier(date) {
    const year = date.getFullYear()-1, month = date.getMonth();
    return new Date(year, month, Math.min(date.getDate(), new Date(year, month+1, 0).getDate()));
  }
  function startOfRange(end, period) {
    return period === 'year' ? yearEarlier(end) : addDays(end, period === 'week' ? -7 : -30);
  }
  function listenDay(event) {
    if (event.dated === false || !(event.date instanceof Date) || !Number.isFinite(+event.date)) return null;
    if (event.type === 'listen' && !Number.isFinite(Date.parse(event.ts))) return null;
    return addDays(event.date, 0);
  }
  function history(catalog, end) {
    const days = new Map(), first = new Map(), scores = [];
    for (const rec of catalog) {
      for (const event of rec.events || []) {
        const date = listenDay(event);
        if (!date || date >= end) continue;
        const key = dayKey(date);
        if (!days.has(key)) days.set(key, new Map());
        days.get(key).set(rec.key, rec);
        if (!first.has(rec.key) || date < first.get(rec.key).date) {
          first.set(rec.key, {date, isNew: !rec.heardBefore && event.type !== 'revisit' &&
            !event.revisitFlag && event.prevSc == null});
        }
        if (event.sc != null && event.sc !== '' && Number.isFinite(Number(event.sc))) {
          scores.push({rec, date, time: +event.date, score:Number(event.sc)});
        }
      }
    }
    return {days, first, scores};
  }
  const missingGenre = /^(?:n[\s./_-]*a\.?|not[\s_-]+available|unavailable|unknown(?: genre)?|none|null|undefined|unspecified|not[\s_-]+specified|unclassified|[-–—?]+)$/i;
  function primaryGenre(rec) {
    return rec.gn?.map(value => value.trim()).find(value => value && !missingGenre.test(value));
  }

  function listeningInsight(data, leading, label) {
    const {total, tagged, albumDays, repeat, newFinds} = data;
    const count = n => n + (n === 1 ? ' album' : ' albums');
    if (!total) return ['No listens logged', 'Last '+label];
    if (leading && leading.count >= 5 && tagged >= albumDays/2 && leading.count > tagged/2) {
      return [leading.genre+' is in rotation', Math.round(100*leading.count/tagged)+'% of your tagged album-days'];
    }
    if (newFinds.length >= 4 && newFinds.length >= total*.4) {
      return ['Making new discoveries', count(newFinds.length)+' logged for the first time'];
    }
    if (repeat.length >= 3 && repeat.length >= total/3) {
      return ['A steady rotation', 'You came back to '+count(repeat.length)+' on multiple days'];
    }
    if (total >= 12 && repeat.length <= total*.2) {
      return ['A wide rotation', count(total-repeat.length)+' logged on just one day each'];
    }
    return ['Your listening at a glance', 'Last '+label];
  }

  function summarize(log, start, end) {
    const calendar = [], albums = new Map(), genres = new Map(), weekdays = Array(7).fill(0);
    let active = 0, tagged = 0, albumDays = 0;
    for (let day = start; day < end; day = addDays(day, 1)) {
      const records = [...(log.days.get(dayKey(day))?.values() || [])];
      calendar.push({day, records});
      if (records.length) {
        active++;
        weekdays[day.getDay()]++;
      }
      albumDays += records.length;
      for (const rec of records) {
        const entry = albums.get(rec.key) || {rec, days:0, last:day};
        entry.days++;
        entry.last = day;
        albums.set(rec.key, entry);
        const genre = primaryGenre(rec);
        if (genre) {
          const key = genre.toLowerCase(), group = genres.get(key) || {genre, count:0};
          group.count++;
          tagged++;
          genres.set(key, group);
        }
      }
    }
    const picks = [...albums.values()];
    const repeat = picks.filter(entry => entry.days > 1).sort((a,b) => b.days-a.days || b.last-a.last);
    const newFinds = picks.filter(({rec}) => {
      const first = log.first.get(rec.key);
      return first?.isNew && first.date >= start;
    }).sort((a,b) => log.first.get(b.rec.key).date-log.first.get(a.rec.key).date);
    return {calendar, genres, tagged, albumDays, active, weekdays, repeat, newFinds, total:albums.size};
  }
  function ratingStats(entries, start) {
    const latest = new Map();
    for (const entry of entries) {
      if (entry.date >= start && (!latest.has(entry.rec.key) || entry.time >= latest.get(entry.rec.key).time)) {
        latest.set(entry.rec.key, entry);
      }
    }
    const scores = [...latest.values()].map(entry => entry.score);
    return scores.length ? [
      (scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(1),
      scores.length,
      Math.round(100*scores.filter(score=>score>=90).length/scores.length)+'%'
    ] : ['—', 0, '—'];
  }

  window.initLately = ({catalog, collectionRatings, details, esc}) => {
    const dialog = document.getElementById('latelyDialog');
    const content = document.getElementById('latelyContent');
    const buttons = [...dialog.querySelectorAll('[data-period]')];
    let period = 'month', log, end, selectedDay;
    const dayCount = n => n + (n === 1 ? ' day' : ' days');
    const albumCount = n => n + (n === 1 ? ' album' : ' albums');
    const share = (count,total) => total ? Math.round(100*count/total) : 0;

    function albumButton(rec, caption) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lately-album';
      const cover = document.createElement('img');
      cover.alt = '';
      cover.loading = 'lazy';
      if (/^https?:\/\//i.test(rec.im || '')) cover.src = rec.im;
      button.append(cover);
      button.insertAdjacentHTML('beforeend', '<span><b>'+esc(rec.al)+'</b><small>'+esc(rec.ar)+'</small></span>'+
        (caption ? '<small>'+esc(caption)+'</small>' : ''));
      button.onclick = () => { dialog.close(); details(rec); };
      return button;
    }

    function fillShelf(id, entries, caption) {
      const shelf = content.querySelector(id);
      if (!entries.length) {
        shelf.textContent = id === '#latelyRepeat' ? 'No albums logged on multiple days.' : 'No first listens in this period.';
        return;
      }
      shelf.append(...entries.slice(0, 3).map(entry => albumButton(entry.rec, caption(entry))));
    }

    function renderCalendar(calendar) {
      const grid = content.querySelector('.lately-calendar');
      const detail = content.querySelector('.lately-day');
      const albumList = content.querySelector('.lately-day-albums');
      const cells = calendar.map(({day, records}) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = day.getDate();
        button.dataset.level = Math.min(3, records.length);
        button.setAttribute('aria-label', fullDate.format(day)+', '+albumCount(records.length));
        button.setAttribute('aria-pressed', 'false');
        button.tabIndex = -1;
        return button;
      });
      const month = d => d.getFullYear()*12+d.getMonth();
      const months = [...new Set(calendar.map(x=>month(x.day)))];
      const heading = document.createElement('div');
      heading.className='lately-month';
      grid.before(heading);
      const caption = document.createElement('b');
      const label = m => new Date(Math.floor(m/12),m%12,1).toLocaleDateString(undefined,{month:'long',year:'numeric'});
      const paged = period==='year';
      let visible;
      const prev=document.createElement('button'), next=document.createElement('button');
      if(paged){
        prev.textContent='‹'; next.textContent='›';
        prev.setAttribute('aria-label','Previous month');
        next.setAttribute('aria-label','Next month');
        prev.onclick=()=>show(visible-1);
        next.onclick=()=>show(visible+1);
        heading.append(prev,caption,next);
      }else heading.append(caption);
      function show(m){
        visible=m;
        prev.disabled=m===months[0];
        next.disabled=m===months.at(-1);
        caption.textContent=paged ? label(m) : [label(months[0]),...(months.length>1?[label(months.at(-1))]:[])].join(' – ');
        grid.replaceChildren();
        for(const name of ['Mo','Tu','We','Th','Fr','Sa','Su']){
          const day=document.createElement('span');
          day.textContent=name;
          grid.append(day);
        }
        const indexes=calendar.map((_,i)=>i).filter(i=>!paged || month(calendar[i].day)===m);
        const first=calendar[indexes[0]].day, last=calendar[indexes.at(-1)].day;
        const start=paged ? new Date(first.getFullYear(),first.getMonth(),1) : first;
        const end=paged ? new Date(last.getFullYear(),last.getMonth()+1,0) : last;
        function outside(d){
          const span=document.createElement('span');
          span.textContent=d.getDate();
          span.className='outside';
          span.setAttribute('aria-hidden','true');
          grid.append(span);
        }
        for(let d=addDays(start,-((start.getDay()+6)%7));d<first;d=addDays(d,1))outside(d);
        for(const i of indexes){
          cells[i].tabIndex=i===(indexes.includes(selected)?selected:indexes[0])?0:-1;
          if(!paged && calendar[i].day.getDate()===1)cells[i].textContent=calendar[i].day.toLocaleDateString(undefined,{month:'short'})+' 1';
          grid.append(cells[i]);
        }
        for(let d=addDays(last,1);d<=addDays(end,(7-end.getDay())%7);d=addDays(d,1))outside(d);
      }
      let selected;
      function select(index) {
        if (selected != null) {
          cells[selected].setAttribute('aria-pressed','false');
          cells[selected].removeAttribute('aria-expanded');
          cells[selected].tabIndex = -1;
        }
        selected = index;
        selectedDay = dayKey(calendar[index].day);
        const cell = cells[index], {day,records} = calendar[index];
        if(visible===undefined || (paged && visible!==month(day)))show(month(day));
        grid.querySelectorAll('button').forEach(b=>b.tabIndex=-1);
        cell.setAttribute('aria-pressed','true');
        cell.tabIndex = 0;
        detail.firstElementChild.textContent = fullDate.format(day);
        detail.lastElementChild.textContent = records.length ? albumCount(records.length)+' logged' : 'No albums logged';
        if(records.length)cell.setAttribute('aria-expanded','true');
        albumList.replaceChildren(...records.map(rec => albumButton(rec)));
      }
      const offsets = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7};
      cells.forEach((button,i) => {
        button.onclick = () => {
          if(selected===i && button.getAttribute('aria-expanded')==='true'){
            button.setAttribute('aria-expanded','false');
            albumList.replaceChildren();
          }else select(i);
        };
        button.onkeydown = event => {
          const offset = offsets[event.key];
          if (offset === undefined || !cells[i+offset]) return;
          event.preventDefault();
          select(i+offset);
          cells[i+offset].focus();
        };
      });

      const last = calendar.findLastIndex(entry => entry.records.length > 0);
      const retained = calendar.findIndex(entry=>dayKey(entry.day)===selectedDay);
      select(retained>=0 ? retained : last < 0 ? calendar.length-1 : last);
    }

    function render() {
      buttons.forEach(button => button.setAttribute('aria-pressed',String(button.dataset.period === period)));
      const start = startOfRange(end,period);
      const now = summarize(log,start,end);
      const before = summarize(log,startOfRange(start,period),start);
      const genres = [...now.genres.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,3);
      const [headline, insight] = listeningInsight(now, genres[0]?.[1], periods[period]);
      const description = now.total
        ? albumCount(now.total)+' logged across '+dayCount(now.active)+
          (now.repeat.length ? ' · '+albumCount(now.repeat.length)+' played on multiple days.' : '.')
        : 'Albums will show up here when you log a listen.';
      const busiest = Math.max(...now.weekdays);
      const topDays = now.weekdays.filter(count => count === busiest).length;
      const rhythm = busiest > 1 && topDays === 1
        ? weekday.format(addDays(new Date(2026,0,4),now.weekdays.indexOf(busiest)))+' was your most active day of the week.'
        : dayCount(now.active)+' active out of '+now.calendar.length+'.';
      const annual = ratingStats(log.scores,startOfRange(end,'year'));
      const monthly = ratingStats(log.scores,startOfRange(end,'month'));
      const legend = genres.length ? genres.map(([key,{genre,count}]) => {
        const percent = share(count,now.tagged);
        const delta = before.tagged ? percent-share(before.genres.get(key)?.count || 0,before.tagged) : null;
        return '<div class="lately-genre"><b>'+esc(genre)+'</b><div class="lately-track" aria-hidden="true"><i style="--share:'+percent+
          '%"></i></div><span>'+percent+'%'+(delta == null ? '' : ' ('+(delta > 0 ? '+' : '')+delta+' pp)')+'</span></div>';
      }).join('') : '<p>No genre tags on the albums logged in this period.</p>';

      content.innerHTML = `<section class="lately-panel lately-hero">
          <div><h3>${esc(headline)}</h3><p>${insight}</p></div>
          <dl class="lately-metrics">
            <div><dt>Albums</dt><dd>${now.total}</dd></div>
            <div><dt>Active days</dt><dd>${now.active}</dd></div>
            <div><dt>New finds</dt><dd>${now.newFinds.length}</dd></div>
          </dl>
        </section>
        <section class="lately-panel"><h3>Listening footprint</h3>
          <div class="lately-footprint">
            <div class="lately-calendar-scroll"><div class="lately-calendar" role="group" aria-label="Logged listening days"></div></div>
            <div class="lately-day" aria-live="polite"><b></b><span></span></div>
          </div>
          <div class="lately-day-albums" role="group" aria-label="Albums on the selected day"></div>
        </section>
        <div class="lately-pair">
          <section class="lately-panel"><h3>Taste on the move</h3><p>Share of tagged album-days · change from the prior period</p>${legend}</section>
          <section class="lately-panel"><h3>Your listening rhythm</h3><p>${rhythm}</p>
            <div class="lately-track" aria-hidden="true"><i style="--share:${share(now.active,now.calendar.length)}%"></i></div>
            <h3 class="lately-subhead">New ground vs. familiar</h3><p>${now.newFinds.length} first listens · ${now.total-now.newFinds.length} familiar or previously heard</p>
            <div class="lately-track lately-mix" aria-hidden="true"><i style="--share:${share(now.newFinds.length,now.total)}%"></i></div>
          </section>
        </div>
        <div class="lately-pair">
          <section class="lately-panel"><div class="lately-shelf-head"><h3>On repeat</h3><button type="button" id="latelyCopy" ${now.total ? '' : 'disabled'}>Copy recap</button></div><div id="latelyRepeat"></div><p id="latelyStatus" role="status"></p></section>
          <section class="lately-panel"><h3>New finds</h3><div id="latelyNew"></div></section>
        </div>
        <section class="lately-panel"><h3>This week last year</h3><div id="latelyFlashback"></div></section>
        <details class="lately-ratings"><summary>Rating snapshot</summary>
          <table><thead><tr><th scope="col">Ratings</th><th scope="col">30 days</th><th scope="col">12 months</th></tr></thead>
          <tbody>${['Average rating','Albums rated','Share rated 90+'].map((label,i)=>'<tr><th scope="row">'+label+'</th><td>'+monthly[i]+'</td><td>'+annual[i]+'</td></tr>').join('')}</tbody></table>
        </details>`;
      const {visible,rated,percent}=collectionRatings();
      content.insertAdjacentHTML('beforeend', `<section class="lately-panel lately-rated" aria-label="Collection rating progress">
        <div class="ratingRing" style="--progress:${percent}%"><strong>${percent}%</strong><small>rated</small></div>
        <p>${rated.length} of ${visible.length} albums rated</p></section>`);
      renderCalendar(now.calendar);
      fillShelf('#latelyRepeat',now.repeat,entry => dayCount(entry.days)+' logged');
      fillShelf('#latelyNew',now.newFinds,entry => shortDate.format(log.first.get(entry.rec.key).date));
      const anniversary = yearEarlier(end);
      const flashback = summarize(log,addDays(anniversary,-7),anniversary).calendar
        .find(entry => entry.records.length);
      const throwback = content.querySelector('#latelyFlashback');
      if (flashback) throwback.append(albumButton(flashback.records[0], 'Revisit · '+shortDate.format(flashback.day)));
      else throwback.textContent = 'No logged albums from that week.';
      content.querySelector('#latelyCopy').onclick = async () => {
        const picks = [...new Set([...now.repeat.slice(0,2), ...now.newFinds.slice(0,2)].map(({rec}) => rec.al+' by '+rec.ar))];
        const recap = 'Last '+periods[period]+': '+description+(picks.length ? ' A few from the mix: '+picks.join('; ')+'.' : '');
        const status = content.querySelector('#latelyStatus');
        try {
          await navigator.clipboard.writeText(recap);
          status.textContent = 'Recap copied.';
        } catch {
          status.textContent = recap;
        }
      };
    }

    buttons.forEach(button => button.onclick = () => { period = button.dataset.period; render(); });
    document.getElementById('latelyOpen').onclick = () => {
      selectedDay = null;
      end = addDays(new Date(),1);
      log = history(catalog(),end);
      dialog.showModal();
      render();
    };
  };
})();

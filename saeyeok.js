/* 사역 화면 — 노션의 할 일·일정을 중계 서버를 거쳐 보고 고친다.
   가계부(index.html)와 자료도 코드도 섞지 않는다. 이 파일이 고장 나도 가계부는 그대로 열린다. */
(function(){
'use strict';
/* 중계 서버 주소. 비어 있으면 사역 단추 자체가 나오지 않는다 */
/* 맥용 설치 앱의 주소도 tauri://localhost 라서, 앱이 아닐 때만 시험 서버로 간다 */
const RELAY = location.hostname === 'localhost' && !window.__TAURI__ ? 'http://localhost:8787' : 'https://moneybook-relay.notion-ics.workers.dev';
if (!RELAY) return;

const K = { key:'srv-key', mode:'srv-mode', cache:'srv-cache', view:'srv-view' };
const store = {
  get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k,v); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} }
};

/* ── 도우미 ── */
function h(tag, attrs, ...kids){
  const n = document.createElement(tag);
  for (const [k,v] of Object.entries(attrs || {})){
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(Infinity).filter(x => x != null && x !== false));
  return n;
}
function icon(d){
  const s = document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 24 24'); s.setAttribute('aria-hidden','true');
  const p = document.createElementNS('http://www.w3.org/2000/svg','path');
  p.setAttribute('d', d); s.append(p); return s;
}
const I = { check:'M5 12.5l4.5 4.5L19 7.5', plus:'M12 5v14M5 12h14', list:'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  cal:'M4 8a3 3 0 013-3h10a3 3 0 013 3v9a3 3 0 01-3 3H7a3 3 0 01-3-3zM4 10h16M8 3v4M16 3v4',
  redo:'M20 11a8 8 0 10-2.3 6.3M20 5v6h-6' };

/* ── 날짜: 모두 한국 시간 ── */
const WD = ['일','월','화','수','목','금','토'];
const fD = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
const fT = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const today = () => fD.format(new Date());
const utc = k => new Date(k + 'T00:00:00Z');
const add = (k,n) => new Date(+utc(k) + n*864e5).toISOString().slice(0,10);
const dow = k => utc(k).getUTCDay();
const md = k => (+k.slice(5,7)) + '월 ' + (+k.slice(8)) + '일';
const mdw = k => md(k) + ' (' + WD[dow(k)] + ')';
function point(s){
  if (!s) return { day:null, time:'' };
  if (s.length <= 10) return { day:s, time:'' };
  const d = new Date(s);
  return { day:fD.format(d), time:fT.format(d) };
}
function prep(x){
  const a = point(x.start), b = point(x.end);
  return Object.assign({}, x, { day:a.day, time:a.time, last:b.day && b.day > a.day ? b.day : a.day, endTime:b.time });
}
const byTime = (a,b) => (a.day||'9').localeCompare(b.day||'9') || (a.time||'').localeCompare(b.time||'') || a.title.localeCompare(b.title);
const covers = (x,k) => x.day && x.day <= k && k <= x.last;

/* ── 상태 ── */
let key = store.get(K.key) || '';
let view = store.get(K.view) === 'cal' ? 'cal' : 'today';
let opts = null, home = null, months = {};         /* home = 오늘 화면 자료, months['2026-12'] = 달력 자료 */
let ym = today().slice(0,7), picked = today(), showDone = false;
let error = '', loading = 0, gen = 0;
const patches = {};                                /* 방금 고친 값: 노션이 늦게 따라와도 되돌아가 보이지 않게 */

(function(){
  try {
    const c = JSON.parse(store.get(K.cache) || 'null');
    if (key && c){ home = c.home || null; months = c.months || {}; opts = c.opts || null; }
  } catch(e){}
})();
function keep(){
  const m = {}; const now = today().slice(0,7);
  if (months[now]) m[now] = months[now];
  store.set(K.cache, JSON.stringify({ home, months:m, opts }));
}
function forget(){
  gen++; key = ''; home = null; months = {}; opts = null;
  for (const id of Object.keys(patches)) delete patches[id];
  store.del(K.key); store.del(K.cache);
}

/* ── 중계 서버와 말하기 ── */
const SAY = {
  offline:'인터넷에 연결되어 있지 않아요.', timeout:'응답이 너무 늦어요. 잠시 뒤 다시 해 주세요.',
  bad_key:'접속 암호가 맞지 않아요.', busy:'노션이 바빠요. 잠시 뒤 다시 해 주세요.',
  notion_down:'노션이 응답하지 않아요. 잠시 뒤 다시 해 주세요.', notion_auth:'노션 열쇠가 만료됐거나 표에 연결되어 있지 않아요.',
  not_found:'노션에서 이 항목을 찾지 못했어요. 지워졌을 수 있어요.', not_ready:'중계 서버 설정이 아직 끝나지 않았어요.',
  bad_option:'노션에 없는 선택지예요. 새로고침한 뒤 다시 골라 주세요.', bad_title:'이름을 200자 안으로 적어 주세요.',
  bad_date:'날짜와 시간을 확인해 주세요.', bad_text:'내용이 너무 길어요. 2000자 안으로 적어 주세요.'
};
function say(e){
  if (e.code === 'notion_shape') return '노션 표의 칸이 바뀌었어요' + (e.detail && e.detail.length ? ': ' + e.detail.join(', ') : '') + '.';
  return SAY[e.code] || '문제가 생겼어요. 잠시 뒤 다시 해 주세요.';
}
async function ask(method, path, body, useKey){
  const ctl = new AbortController(), timer = setTimeout(()=>ctl.abort(), 20000);
  let res, data;
  try {
    res = await fetch(RELAY + path, { method, signal:ctl.signal, cache:'no-store',
      headers:Object.assign({ Authorization:'Bearer ' + (useKey || key) }, body ? {'Content-Type':'application/json'} : {}),
      body:body ? JSON.stringify(body) : undefined });
    data = await res.json();
  } catch(e){ throw { code:ctl.signal.aborted ? 'timeout' : res ? 'broken' : navigator.onLine ? 'notion_down' : 'offline' }; }
  finally { clearTimeout(timer); }
  if (!res.ok) throw { code:data.error, detail:data.detail };
  return data;
}

/* 받은 자료에 방금 고친 값을 얹고, 방금 지운 것은 뺀다 */
const gone = {};
function lay(list){
  return list.filter(x => !(Date.now() - gone[x.id] < 60000)).map(x=>{
    const p = patches[x.id];
    if (!p) return x;
    const same = Object.entries(p.fields).every(([k,v]) => x[k] === v);
    if (!p.sending && (same || Date.now() - p.at > 60000)){ delete patches[x.id]; return x; }
    return Object.assign({}, x, p.fields);
  });
}
function put(id, fields){
  const fix = d => { if (d) for (const k of ['tasks','events']) d[k] = d[k].map(x => x.id === id ? Object.assign({}, x, fields) : x); };
  fix(home); Object.values(months).forEach(fix);
}
function drop(id){
  gone[id] = Date.now(); delete patches[id];
  for (const d of [home, ...Object.values(months)]) if (d) for (const k of ['tasks','events']) d[k] = d[k].filter(x => x.id !== id);
}
const grid = m => { const a = m + '-01', s = add(a, -dow(a)); return { from:s, to:add(s,41) }; };
function week(){ const t = today(), s = add(t, -dow(t)); return { from:s, to:add(s,6) }; }

async function load(what, fresh){
  if (!key) return;
  const g = gen, m = ym;
  loading++; error = ''; stamp();
  try {
    /* 여러 날 이어지는 일정이 빠지지 않게 한 달 앞부터 받는다 */
    const r = what === 'cal' ? grid(m) : week();
    const jobs = [ask('GET', '/v1/data?from=' + add(r.from,-31) + '&to=' + add(r.to,1) + (what === 'cal' ? '' : '&open=1'))];
    if (!opts || fresh) jobs.push(ask('GET','/v1/options'));
    const [d, o] = await Promise.all(jobs);
    if (g !== gen) return;
    if (o) opts = o;
    const got = { tasks:lay(d.tasks), events:lay(d.events), more:d.more, at:Date.now() };
    if (what === 'cal') months[m] = got; else home = got;
    keep();
  } catch(e){
    if (g !== gen) return;
    if (e.code === 'bad_key'){ forget(); }
    error = say(e);
  } finally { loading--; if (g === gen || !key) paint(); }
}
function refresh(){ return load(view, true); }
function stale(){ const d = view === 'cal' ? months[ym] : home; return !d || Date.now() - d.at > 60000 || (view === 'today' && fD.format(d.at) !== today()); }

/* ── 쓰기 ── */
async function toggle(x){
  if (patches[x.id] && patches[x.id].sending) return;
  if (!navigator.onLine) return toast(SAY.offline, true);
  const done = !x.done, g = gen;
  const p = patches[x.id] = { fields:{ done }, at:Date.now(), sending:true };
  put(x.id, { done }); paint();
  try { await ask('PATCH', '/v1/tasks/' + x.id, { done }); p.sending = false; p.at = Date.now(); if (g === gen) keep(); }
  catch(e){
    delete patches[x.id];
    if (g !== gen) return;
    put(x.id, { done:!done }); paint();
    toast('「' + x.title + '」 저장이 안 돼 되돌렸어요. ' + say(e), true);
  }
}

/* ── 그리기 ── */
const root = h('div', { id:'srv' });
const bar = h('div', { id:'srv-switch', role:'group', 'aria-label':'화면 고르기' },
  h('button', { type:'button', 'data-m':'money', onclick:()=>setMode('money') }, '가계부'),
  h('button', { type:'button', 'data-m':'sy', onclick:()=>setMode('sy') }, '사역'));
const toastEl = h('div', { id:'srv-toast', role:'status', 'aria-live':'polite' });
let toastT;
function toast(t, bad){
  toastEl.textContent = t; toastEl.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(()=>{ toastEl.className = ''; }, bad ? 6000 : 3000);
}

function stampText(){
  if (loading) return '받는 중…';
  const d = view === 'cal' ? months[ym] : home;
  if (!d) return '';
  const p = point(new Date(d.at).toISOString());
  return (p.day === today() ? '' : md(p.day) + ' ') + p.time + ' 기준';
}
function stamp(){ const s = root.querySelector('.srv-stamp'); if (s) s.textContent = stampText(); }

function row(x, o){
  o = o || {};
  const isTask = x.kind === 'tasks';
  const bits = [];
  if (o.date && x.day) bits.push(md(x.day) + (x.last !== x.day ? '~' + md(x.last) : ''));
  if (isTask){ if (x.time) bits.push(x.time); if (x.cat) bits.push(x.cat); if (x.area === 'LIFE' && x.cat !== '개인') bits.push('개인'); }
  else { if (x.type) bits.push(x.type); if (x.place) bits.push(x.place);
    if (!o.date && x.last !== x.day) bits.push(md(x.last) + '까지'); }
  if (x.memo) bits.push(x.memo);
  const open = h('button', { type:'button', class:'srv-open', onclick:()=>edit(x) },
    h('span', { class:'srv-t' }, x.title || '(이름 없음)'),
    (bits.length || (isTask && x.prio === '1순위')) && h('span', { class:'srv-m' },
      isTask && x.prio === '1순위' && h('b', {}, '1순위'), bits.join(' · ')));
  return h('div', { class:'srv-row' + (x.done ? ' done' : '') },
    isTask
      ? h('button', { type:'button', class:'srv-check', role:'checkbox', 'aria-checked':String(!!x.done), 'data-id':x.id,
          'aria-label':x.title + ' 완료', onclick:()=>toggle(x) }, h('span', {}, icon(I.check)))
      : h('span', { class:'srv-time' }, x.time ? h('b', {}, x.time) : '종일', x.time && x.endTime && x.last === x.day && h('small', {}, '~' + x.endTime)),
    open);
}
const card = (title, count, ...kids) => h('section', { class:'srv-card' },
  h('div', { class:'srv-ch' }, h('h2', {}, title), count != null && h('span', {}, count)), kids);
const none = t => h('p', { class:'srv-none' }, t);

function viewToday(){
  const t = today(), w = week(), d = home;
  if (!d) return [card('오늘', null, none(loading ? '노션에서 받아오고 있어요.' : '아직 받은 내용이 없어요.'))];
  const tasks = d.tasks.map(prep).sort(byTime), events = d.events.map(prep).sort(byTime);
  const mine = tasks.filter(x => covers(x,t)), left = mine.filter(x => !x.done), done = mine.filter(x => x.done);
  const rank = x => x.prio === '1순위' ? 0 : x.prio === '2순위' ? 1 : 2;
  left.sort((a,b) => rank(a) - rank(b) || byTime(a,b));
  const late = tasks.filter(x => !x.done && x.day && x.last < t), loose = tasks.filter(x => !x.done && !x.day);
  const next = events.filter(x => x.day === t && x.time > fT.format(new Date()))[0];
  const pct = mine.length ? Math.round(done.length / mine.length * 100) : 0;
  const out = [];
  out.push(h('section', { class:'srv-hero' },
    h('div', {}, h('p', {}, mdw(t)), h('strong', {}, left.length ? '남은 할 일 ' + left.length + '건' : mine.length ? '오늘 할 일을 마쳤어요' : '오늘 할 일이 없어요'),
      h('p', {}, next ? '다음 일정 ' + next.time + ' ' + next.title : late.length ? '밀린 일 ' + late.length + '건' : '남은 일정이 없어요')),
    mine.length > 0 && h('div', { class:'srv-ring', style:'--p:' + pct, role:'img', 'aria-label':'오늘 할 일 ' + pct + '% 완료' }, h('span', {}, h('b', {}, pct + '%'), '끝냄'))));
  const cols = [h('div', {}), h('div', {})];
  cols[0].append(card('오늘 할 일', mine.length ? done.length + '/' + mine.length : null,
    left.length ? left.map(x=>row(x)) : none(mine.length ? '모두 끝냈어요.' : '오늘 날짜로 잡힌 할 일이 없어요.'),
    showDone && done.map(x=>row(x)),
    done.length > 0 && h('button', { type:'button', class:'srv-more', 'aria-expanded':String(showDone), onclick:()=>{ showDone = !showDone; paint(); } },
      showDone ? '끝낸 일 접기' : '끝낸 일 ' + done.length + '건 보기')));
  if (late.length) cols[0].append(card('밀린 일', late.length + '건', late.map(x=>row(x,{date:true}))));
  if (loose.length) cols[0].append(card('날짜 없는 일', loose.length + '건', loose.map(x=>row(x))));
  const list = [];
  let n = 0;
  for (let k = w.from; k <= w.to; k = add(k,1)){
    const of = events.filter(x => k === x.day || (k === w.from && covers(x,k)));
    if (!of.length) continue;
    n += of.length;
    list.push(h('h3', { class:k === t ? 'now' : k < t ? 'past' : '' }, mdw(k) + (k === t ? ' 오늘' : '')), ...of.map(x=>row(x)));
  }
  cols[1].append(card('이번 주 일정', n ? n + '건' : null, n ? list : none('이번 주 일정이 없어요.')));
  out.push(h('div', { class:'srv-cols' }, cols));
  return out;
}

function viewCal(){
  const d = months[ym], r = grid(ym), t = today();
  const items = d ? d.events.concat(d.tasks).map(prep).sort((a,b) => (a.kind === b.kind ? (!!a.done - !!b.done) || byTime(a,b) : a.kind === 'events' ? -1 : 1)) : [];
  const move = n => { const [y,m] = ym.split('-').map(Number); goMonth(new Date(Date.UTC(y, m-1+n, 1)).toISOString().slice(0,7)); };
  const cells = [];
  for (let i = 0; i < 42; i++){
    const k = add(r.from,i);
    if (i >= 35 && k.slice(0,7) !== ym && add(r.from,35).slice(0,7) !== ym) break;
    const of = items.filter(x => covers(x,k)), ev = of.filter(x => x.kind === 'events').length, tk = of.filter(x => x.kind === 'tasks' && !x.done).length;
    cells.push(h('button', { type:'button', 'data-day':k,
      class:'srv-day' + (k.slice(0,7) !== ym ? ' out' : '') + (k === t ? ' today' : '') + (k === picked ? ' sel' : '') + (dow(k) === 0 ? ' sun' : ''),
      'aria-pressed':String(k === picked), 'aria-label':mdw(k) + (k === t ? ', 오늘' : '') + ', 일정 ' + ev + '건, 남은 할 일 ' + tk + '건',
      onclick:()=>{ picked = k; if (k.slice(0,7) !== ym) goMonth(k.slice(0,7), k); else paint(); } },
      h('span', { class:'n' }, String(+k.slice(8))),
      h('span', { class:'srv-dots' }, ev > 0 && h('i', { class:'e' }, String(ev)), tk > 0 && h('i', { class:'t' }, String(tk))),
      h('span', { class:'srv-chips' }, of.slice(0,3).map(x => h('i', { class:(x.kind === 'events' ? 'e' : 't') + (x.done ? ' done' : '') }, x.title)),
        of.length > 3 && h('em', {}, '+' + (of.length - 3)))));
  }
  const of = items.filter(x => covers(x,picked));
  return [h('div', { class:'srv-cols srv-month' },
    h('section', { class:'srv-card' },
      h('div', { class:'srv-mo' },
        h('button', { type:'button', 'aria-label':'이전 달', onclick:()=>move(-1) }, '‹'),
        h('h2', { 'aria-live':'polite' }, (+ym.slice(0,4)) + '년 ' + (+ym.slice(5)) + '월'),
        h('button', { type:'button', 'aria-label':'다음 달', onclick:()=>move(1) }, '›'),
        h('button', { type:'button', class:'now', onclick:()=>goMonth(today().slice(0,7), today()) }, '오늘')),
      h('div', { class:'srv-wd', 'aria-hidden':'true' }, WD.map(x => h('span', {}, x))),
      h('div', { class:'srv-grid' + (d ? '' : ' wait') }, cells),
      h('p', { class:'srv-key' }, h('i', { class:'e' }), '일정', h('i', { class:'t' }), '남은 할 일')),
    h('div', {}, card(mdw(picked), of.length ? of.length + '건' : null,
      of.length ? of.map(x=>row(x)) : none(d ? '이날은 비어 있어요.' : loading ? '받아오고 있어요.' : '아직 받은 내용이 없어요.'))))];
}
function goMonth(m, day){
  ym = m; picked = day || (m === today().slice(0,7) ? today() : m + '-01');
  paint(); if (stale()) load('cal');
}

function viewConnect(){
  const inp = h('input', { type:'password', id:'srv-pw', autocomplete:'off', autocapitalize:'off', spellcheck:'false', required:true });
  const msg = h('p', { class:'srv-err', role:'alert' }, error);
  const btn = h('button', { class:'srv-primary', type:'submit' }, '연결하기');
  return h('form', { class:'srv-card srv-connect', onsubmit:async ev=>{
    ev.preventDefault();
    const v = inp.value.trim(); if (!v) return;
    btn.disabled = true; msg.textContent = '';
    try { opts = await ask('GET','/v1/options',null,v); key = v; store.set(K.key,v); error = ''; paint(); load(view); }
    catch(e){ msg.textContent = say(e); btn.disabled = false; inp.focus(); }
  } }, h('h2', {}, '이 기기에서 사역 화면 열기'),
    h('p', {}, '접속 암호를 한 번만 넣으면 다음부터는 바로 열려요.'),
    h('label', { for:'srv-pw' }, '접속 암호'), inp, msg, btn);
}

let leaving = 0;
function paint(){
  if (mode !== 'sy') return;
  /* 다시 그려도 누르던 자리와 스크롤을 지킨다 */
  const a = document.activeElement, at = a && root.contains(a) ? (a.dataset.id ? '[data-id="' + a.dataset.id + '"]' : a.dataset.day ? '[data-day="' + a.dataset.day + '"]' : '') : '';
  if (!key){ if (!root.querySelector('.srv-connect') || error) root.replaceChildren(h('main', {}, viewConnect())); return; }
  const d = view === 'cal' ? months[ym] : home;
  const tab = (v,t,i) => h('button', { type:'button', class:view === v ? 'on' : '', 'aria-current':view === v ? 'page' : null, onclick:()=>setView(v) }, icon(i), t);
  root.replaceChildren(
    h('div', { class:'srv-top' }, h('h1', {}, view === 'cal' ? '달력' : '오늘의 사역'), h('span', { class:'srv-stamp' }, stampText()),
      h('button', { type:'button', class:'srv-redo', 'aria-label':'새로고침', onclick:refresh }, icon(I.redo))),
    h('main', {},
      error && h('div', { class:'srv-note', role:'alert' }, h('span', {}, error + (d ? ' 마지막으로 받은 내용을 보여 드려요.' : '')), h('button', { type:'button', onclick:refresh }, '다시 받기')),
      d && d.more && h('div', { class:'srv-note' }, '항목이 너무 많아 일부만 보여요.'),
      view === 'cal' ? viewCal() : viewToday(),
      h('button', { type:'button', class:'srv-leave', onclick:ev=>{
        if (Date.now() - leaving < 4000){ forget(); error = ''; paint(); }
        else { leaving = Date.now(); ev.currentTarget.textContent = '한 번 더 누르면 연결을 끊어요'; }
      } }, '이 기기 연결 끊기')),
    h('div', { class:'srv-nav', role:'navigation', 'aria-label':'사역 메뉴' }, tab('today','오늘',I.list),
      h('button', { type:'button', class:'add', onclick:()=>edit(null) }, icon(I.plus), '등록'), tab('cal','달력',I.cal)));
  if (at){ const n = root.querySelector(at); if (n) n.focus({ preventScroll:true }); }
}
function setView(v){ if (view !== v) window.scrollTo(0,0); view = v; error = ''; store.set(K.view,v); paint(); if (stale()) load(v); }

/* ── 등록·수정 창 ── */
function edit(x0){
  if (!opts) { toast(navigator.onLine ? '선택지를 받고 있어요. 잠시 뒤 다시 눌러 주세요.' : SAY.offline, true); if (!loading) load(view); return; }
  const x = x0 ? prep(x0) : null;
  let kind = x ? x.kind : 'tasks', busy = false;
  const was = x ? { title:x.title, date:x.day || '', time:x.time, area:x.area || '', cat:x.cat || '', prio:x.prio || '', type:x.type || '', place:x.place || '', memo:x.memo || '' }
                : { title:'', date:view === 'cal' ? picked : today(), time:'', area:'WORK', cat:'', prio:'', type:'', place:'', memo:'' };
  const f = {};
  const field = (name, label, input, cls) => { f[name] = input; input.id = 'srv-f-' + name; input.value = was[name]; return h('div', { class:'srv-f ' + (cls || '') }, h('label', { for:input.id }, label), input); };
  const pick = (k, a) => { const list = opts[k][a].slice(); if (was[a] && !list.includes(was[a])) list.push(was[a]);
    return h('select', {}, h('option', { value:'' }, '선택 안 함'), list.map(v => h('option', { value:v }, v))); };
  const forTask = h('div', { class:'srv-fs' }, field('cat','분류',pick('tasks','cat')), field('prio','우선순위',pick('tasks','prio')), field('area','영역',pick('tasks','area'),'wide'));
  const forEvent = h('div', { class:'srv-fs' }, field('type','종류',pick('events','type')), field('place','장소',h('input', { type:'text', maxlength:'200' })));
  if (!x && !opts.tasks.area.includes('WORK')) f.area.value = '';
  const seg = h('div', { class:'srv-seg', role:'group', 'aria-label':'종류' }, ['tasks','events'].map(k =>
    h('button', { type:'button', 'data-k':k, onclick:()=>{ kind = k; sync(); } }, k === 'tasks' ? '할 일' : '일정')));
  const msg = h('p', { class:'srv-err', role:'alert' });
  const save = h('button', { class:'srv-primary', type:'submit' }, x ? '저장' : '등록');
  /* 지우기: 두 번 눌러야 지워지고, 노션 휴지통으로 간다 */
  let armed = 0;
  const calm = () => { armed = 0; del.classList.remove('armed'); del.textContent = '삭제'; };
  const del = x && h('button', { type:'button', class:'srv-del', onclick:async ()=>{
    if (busy) return;
    msg.textContent = '';
    if (!armed){ armed = setTimeout(calm, 4000); del.classList.add('armed'); del.textContent = '한 번 더 누르면 삭제해요'; return; }
    clearTimeout(armed); calm();
    if (!navigator.onLine){ msg.textContent = SAY.offline; return; }
    busy = true; save.disabled = del.disabled = true; del.textContent = '삭제하는 중…';
    const g = gen;
    let already = false;
    try {
      try { await ask('DELETE', '/v1/' + kind + '/' + x.id); }
      catch(e){ if (e.code !== 'not_found') throw e; already = true; }
      busy = false; shut();
      if (g !== gen) return;
      drop(x.id); keep(); paint(); toast(already ? '이미 지워진 항목이에요.' : '삭제했어요. 노션 휴지통에서 되살릴 수 있어요.');
    } catch(e){
      busy = false; save.disabled = del.disabled = false; calm();
      if (e.code === 'bad_key'){ shut(); forget(); error = say(e); paint(); return; }
      msg.textContent = '삭제하지 못했어요. ' + say(e);
    }
  } }, '삭제');
  const shut = () => { dlg.close(); dlg.remove(); };
  const close = () => { if (!busy) shut(); };
  const sync = () => { forTask.hidden = kind !== 'tasks'; forEvent.hidden = kind !== 'events';
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === kind))); };
  const form = h('form', { novalidate:true, onsubmit:async ev=>{
    ev.preventDefault();
    if (busy) return;
    msg.textContent = '';
    const names = ['title','date','time','memo'].concat(kind === 'tasks' ? ['cat','prio','area'] : ['type','place']);
    const now = {}; names.forEach(n => { now[n] = f[n].value.trim(); });
    if (!now.title){ msg.textContent = '이름을 적어 주세요.'; f.title.focus(); return; }
    if (now.time && !now.date){ msg.textContent = '시간을 넣으려면 날짜도 골라 주세요.'; f.date.focus(); return; }
    if (kind === 'events' && !now.date){ msg.textContent = '일정은 날짜가 있어야 해요.'; f.date.focus(); return; }
    const body = {};
    for (const n of names) if (x ? now[n] !== was[n] : now[n]) body[n] = now[n];
    if ('date' in body || 'time' in body){ body.date = now.date; body.time = now.time; }
    if (!Object.keys(body).length){ shut(); return; }
    if (!navigator.onLine){ msg.textContent = SAY.offline + ' 적은 내용은 그대로 있어요.'; return; }
    busy = true; save.disabled = true; save.textContent = '저장하는 중…';
    const g = gen;
    try {
      const got = await ask(x ? 'PATCH' : 'POST', '/v1/' + kind + (x ? '/' + x.id : ''), body);
      busy = false; shut();
      if (g !== gen) return;
      if (x){ patches[got.id] = { fields:got, at:Date.now() }; put(got.id, got); }
      else [home, ...Object.values(months)].forEach(d => { if (d) d[kind] = d[kind].concat(got); });
      keep(); paint(); toast(x ? '고쳤어요.' : '노션에 등록했어요.');
      if (!x) setTimeout(()=>load(view), 1500);
    } catch(e){
      busy = false; save.disabled = false; save.textContent = x ? '저장' : '등록';
      if (e.code === 'bad_key'){ shut(); forget(); error = say(e); paint(); return; }
      msg.textContent = say(e) + (!x && ['timeout','notion_down','broken'].includes(e.code) ? ' 다시 누르기 전에 이미 들어갔는지 확인해 주세요.' : '');
      if (!x) load(view);
    }
  } },
    h('div', { class:'srv-dh' }, h('h2', { id:'srv-dt' }, x ? (kind === 'tasks' ? '할 일 수정' : '일정 수정') : '새로 등록'),
      h('button', { type:'button', 'aria-label':'닫기', onclick:close }, '✕')),
    !x && seg,
    field('title','이름',h('input', { type:'text', maxlength:'200', autocomplete:'off' })),
    h('div', { class:'srv-fs' }, field('date','날짜',h('input', { type:'date' })), field('time','시간 (비우면 종일)',h('input', { type:'time' }))),
    x && x.end && h('p', { class:'srv-hint' }, '끝: ' + (x.last !== x.day ? mdw(x.last) + ' ' : '') + x.endTime + ' — 시작을 옮기면 끝도 같이 옮겨져요.'),
    forTask, forEvent,
    field('memo','메모',h('textarea', { rows:'2', maxlength:'2000' })),
    msg,
    h('div', { class:'srv-df' }, x && x.url && /^https:\/\/([\w-]+\.)*notion\.(so|com)\//.test(x.url) && h('a', { href:x.url, target:'_blank', rel:'noopener noreferrer' }, '노션에서 열기'), save), del);
  const dlg = h('dialog', { class:'srv-dlg', 'aria-labelledby':'srv-dt' }, form);
  dlg.addEventListener('cancel', ev => { if (busy) ev.preventDefault(); });
  dlg.addEventListener('close', () => dlg.remove());
  sync(); document.body.append(dlg); dlg.showModal();
  if (!x && matchMedia('(min-width:900px)').matches) f.title.focus();
}

/* ── 가계부 | 사역 ── */
let mode = 'money', scroll = { money:0, sy:0 };
function setMode(m){
  scroll[mode] = window.scrollY;
  mode = m; store.set(K.mode,m);
  document.body.classList.toggle('srv-on', m === 'sy');
  bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === m)));
  if (m === 'sy'){ paint(); if (key && stale()) load(view); }
  window.scrollTo(0, scroll[m]);
}
const app = document.querySelector('.app');
app.prepend(bar); app.append(root); document.body.append(toastEl);
document.body.classList.add('srv-ready');
setMode(store.get(K.mode) === 'sy' ? 'sy' : 'money');

/* 날이 바뀌었거나 오래됐으면 다시 받는다. 창을 연 동안에는 건드리지 않는다 */
function wake(){ if (mode === 'sy' && key && !loading && document.visibilityState === 'visible' && !document.querySelector('.srv-dlg') && stale()) load(view); }
document.addEventListener('visibilitychange', wake);
window.addEventListener('online', wake);
setInterval(wake, 300000);
})();

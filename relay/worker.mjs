/* 머니수첩 사역 화면 ↔ 노션 중계 서버 (Cloudflare Workers)
   설정값(코드에 적지 않는다):
     NOTION_TOKEN  노션 열쇠            (비밀값)
     APP_KEY       기기에 넣는 접속 암호 (비밀값, 32자 이상)
     DS_TASKS      할 일 표 번호         (비밀값으로 넣는다)
     DS_EVENTS     일정 표 번호          (비밀값으로 넣는다)
     ALLOWED_ORIGIN 앱 주소. 여럿이면 쉼표로 잇는다 (웹, 맥 설치용 앱, 윈도우 설치용 앱)
   지우기는 노션 휴지통으로 옮기기만 한다. 노션에서 되살릴 수 있다. */

const API = 'https://api.notion.com/v1';
const VERSION = '2026-03-11';
const MAX_PAGES = 10;                 /* 한 번에 최대 1000건 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/* 앱에서 쓰는 이름 → 노션 칸. 여기 없는 칸은 읽지도 고치지도 않는다 */
const KINDS = {
  tasks: {
    ds: 'DS_TASKS', title: '이름', date: '날짜',
    select: { area: '영역', cat: '분류', prio: '우선순위' },
    text: { memo: '메모' }, check: { done: '완료' }
  },
  events: {
    ds: 'DS_EVENTS', title: '일정명', date: '일시',
    select: { type: '종류' },
    text: { place: '장소', memo: '메모' }, check: {}
  }
};

class Fail extends Error {
  constructor(status, code, detail){ super(code); this.status = status; this.code = code; this.detail = detail; }
}

async function sameKey(a, b){
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(v))));
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function notion(env, method, path, body){
  const call = env.NOTION_FETCH || fetch;          /* 시험 때만 가짜 노션으로 바꾼다 */
  for (let tried = 0; ; tried++){
    let res;
    try {
      res = await call(API + path, {
        method,
        headers: { 'Authorization': 'Bearer ' + env.NOTION_TOKEN, 'Notion-Version': VERSION,
                   'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) { throw new Fail(502, 'notion_down'); }
    if (res.ok) return res.json();
    const wait = Number(res.headers.get('Retry-After')) || 1;
    if ((res.status === 429 || res.status === 529) && tried < 2 && wait <= 3){ await sleep(wait * 1000); continue; }
    if (res.status === 429 || res.status === 529) throw new Fail(503, 'busy');
    if (res.status === 401 || res.status === 403) throw new Fail(502, 'notion_auth');
    if (res.status === 404) throw new Fail(404, 'not_found');
    if (res.status === 400) throw new Fail(502, 'notion_shape');
    throw new Fail(502, 'notion_down');
  }
}

/* ── 읽기 ── */
const plain = a => (a || []).map(t => t.plain_text != null ? t.plain_text : (t.text && t.text.content) || '').join('');

function toItem(kind, page){
  const k = KINDS[kind], p = page.properties || {};
  const need = [k.title, k.date, ...Object.values(k.select), ...Object.values(k.text), ...Object.values(k.check)];
  const missing = need.filter(n => !p[n]);
  if (missing.length) throw new Fail(502, 'notion_shape', missing);
  const d = p[k.date].date;
  const out = { id: page.id.replace(/-/g, ''), kind, url: page.url || '',
                title: plain(p[k.title].title), start: d ? d.start : null, end: d ? d.end || null : null };
  for (const [a, n] of Object.entries(k.select)) out[a] = p[n].select ? p[n].select.name : '';
  for (const [a, n] of Object.entries(k.text)) out[a] = plain(p[n].rich_text);
  for (const [a, n] of Object.entries(k.check)) out[a] = !!p[n].checkbox;
  return out;
}

async function query(env, kind, filter){
  const k = KINDS[kind];
  const names = [k.title, k.date, ...Object.values(k.select), ...Object.values(k.text), ...Object.values(k.check)];
  const qs = names.map(n => 'filter_properties=' + encodeURIComponent(n)).join('&');
  const items = [];
  let cursor;
  for (let i = 0; i < MAX_PAGES; i++){
    const body = { filter, page_size: 100, result_type: 'page', sorts: [{ property: k.date, direction: 'descending' }] };
    if (cursor) body.start_cursor = cursor;
    const r = await notion(env, 'POST', '/data_sources/' + env[k.ds] + '/query?' + qs, body);
    for (const pg of r.results || []) if (!pg.in_trash) items.push(toItem(kind, pg));
    if (!r.has_more || !r.next_cursor) return { items, more: false };
    cursor = r.next_cursor;
  }
  return { items, more: true };
}

const isDay = s => {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
};

async function getData(env, url){
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!isDay(from) || !isDay(to) || from > to) throw new Fail(400, 'bad_date');
  if ((new Date(to) - new Date(from)) / 864e5 > 120) throw new Fail(400, 'bad_date');
  const range = p => ({ and: [ { property: p, date: { on_or_after: from } }, { property: p, date: { on_or_before: to } } ] });
  /* 밀린 일·날짜 없는 일도 함께: 아직 못 끝낸 것은 기간과 상관없이 가져온다 */
  const open = { property: '완료', checkbox: { equals: false } };
  const tf = url.searchParams.get('open') === '1'
    ? { or: [ range('날짜'), { and: [ open, { property: '날짜', date: { before: from } } ] },
                             { and: [ open, { property: '날짜', date: { is_empty: true } } ] } ] }
    : range('날짜');
  const [t, e] = await Promise.all([ query(env, 'tasks', tf), query(env, 'events', range('일시')) ]);
  return { tasks: t.items, events: e.items, more: t.more || e.more };
}

let optCache = null, optAt = 0, optFor = '';
async function options(env){
  const who = env.DS_TASKS + env.DS_EVENTS;
  if (optCache && optFor === who && Date.now() - optAt < 300000) return optCache;
  const out = {};
  await Promise.all(Object.entries(KINDS).map(async ([kind, k]) => {
    const ds = await notion(env, 'GET', '/data_sources/' + env[k.ds]);
    out[kind] = {};
    for (const [a, n] of Object.entries(k.select)){
      const p = ds.properties && ds.properties[n];
      if (!p || !p.select) throw new Fail(502, 'notion_shape', [n]);
      out[kind][a] = p.select.options.map(o => o.name);
    }
  }));
  optCache = out; optAt = Date.now(); optFor = who;
  return out;
}

/* ── 쓰기 ── */
const KST = 9 * 3600e3;
const dayMs = s => Date.parse(s + 'T00:00:00Z');
const kst = ms => new Date(ms + KST).toISOString();
const abs = s => s.length <= 10 ? dayMs(s) - KST : Date.parse(s);      /* 종일은 한국시간 0시로 본다 */

/* 시작을 옮기면 끝도 같은 만큼 옮긴다 — 끝나는 시간이 사라지지 않게 */
export function moveDate(day, time, old){
  if (!day) return null;
  const start = time ? day + 'T' + time + ':00+09:00' : day;
  if (!old || !old.end) return { start };
  const wasAll = old.start.length <= 10;
  let end;
  if (time){
    end = abs(start) + (abs(old.end) - abs(old.start));
    if (end <= abs(start)) return { start };
    return { start, end: kst(end).slice(0, 19) + '+09:00' };
  }
  const a = wasAll ? old.start : kst(Date.parse(old.start)).slice(0, 10);
  const b = wasAll ? old.end : kst(Date.parse(old.end)).slice(0, 10);
  end = new Date(dayMs(day) + dayMs(b) - dayMs(a)).toISOString().slice(0, 10);
  return end > day ? { start, end } : { start };
}

const rich = s => s ? [{ type: 'text', text: { content: s } }] : [];

async function buildProps(env, kind, b, oldDate, creating){
  const k = KINDS[kind], out = {};
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail(400, 'bad_body');
  const known = new Set(['title', 'date', 'time', ...Object.keys(k.select), ...Object.keys(k.text), ...Object.keys(k.check)]);
  for (const key of Object.keys(b)) if (!known.has(key)) throw new Fail(400, 'bad_field');
  if (creating || 'title' in b){
    const t = typeof b.title === 'string' ? b.title.trim() : '';
    if (!t || t.length > 200) throw new Fail(400, 'bad_title');
    out[k.title] = { title: rich(t) };
  }
  if ('date' in b || 'time' in b){
    const day = b.date || '', time = b.time || '';
    if ((day && !isDay(day)) || (time && (typeof time !== 'string' || !TIME.test(time))) || (time && !day)) throw new Fail(400, 'bad_date');
    out[k.date] = { date: moveDate(day, time, oldDate) };
  }
  const picks = Object.keys(k.select).filter(a => a in b);
  if (picks.length){
    const opt = (await options(env))[kind];
    for (const a of picks){
      if (b[a] && !opt[a].includes(b[a])) throw new Fail(400, 'bad_option');
      out[k.select[a]] = { select: b[a] ? { name: b[a] } : null };
    }
  }
  for (const [a, n] of Object.entries(k.text)) if (a in b){
    if (typeof b[a] !== 'string' || b[a].length > 2000) throw new Fail(400, 'bad_text');
    out[n] = { rich_text: rich(b[a].trim()) };
  }
  for (const [a, n] of Object.entries(k.check)) if (a in b){
    if (typeof b[a] !== 'boolean') throw new Fail(400, 'bad_body');
    out[n] = { checkbox: b[a] };
  }
  if (!Object.keys(out).length) throw new Fail(400, 'bad_body');
  return out;
}

const bare = s => String(s || '').replace(/-/g, '').toLowerCase();

async function readBody(req){
  const t = await req.text();
  if (t.length > 20000) throw new Fail(413, 'too_big');
  try { return JSON.parse(t); } catch (e) { throw new Fail(400, 'bad_body'); }
}

async function create(env, kind, req){
  const props = await buildProps(env, kind, await readBody(req), null, true);
  const pg = await notion(env, 'POST', '/pages',
    { parent: { type: 'data_source_id', data_source_id: env[KINDS[kind].ds] }, properties: props });
  return toItem(kind, pg);
}

/* 다른 표의 글은 건드리지 못하게, 고치거나 지우기 전에 어느 표 것인지 본다 */
async function own(env, kind, id){
  if (!ID.test(id)) throw new Fail(400, 'bad_id');
  const now = await notion(env, 'GET', '/pages/' + id);
  const par = now.parent || {};
  if (bare(par.data_source_id) !== bare(env[KINDS[kind].ds]) || now.in_trash) throw new Fail(404, 'not_found');
  return now;
}

async function trash(env, kind, id){
  await own(env, kind, id);
  await notion(env, 'PATCH', '/pages/' + id, { in_trash: true });
  return { id: bare(id), gone: true };
}

async function change(env, kind, id, req){
  if (!ID.test(id)) throw new Fail(400, 'bad_id');
  const body = await readBody(req);
  const now = await own(env, kind, id);
  const old = now.properties[KINDS[kind].date];
  const props = await buildProps(env, kind, body, old && old.date, false);
  return toItem(kind, await notion(env, 'PATCH', '/pages/' + id, { properties: props }));
}

/* ── 문 앞 ── */
async function route(req, env){
  const url = new URL(req.url);
  if (!env.APP_KEY || env.APP_KEY.length < 32 || !env.NOTION_TOKEN || !env.DS_TASKS || !env.DS_EVENTS) throw new Fail(500, 'not_ready');
  const m = /^Bearer (.+)$/.exec(req.headers.get('Authorization') || '');
  if (!m || !(await sameKey(m[1], env.APP_KEY))) throw new Fail(401, 'bad_key');
  const path = url.pathname;
  if (req.method === 'GET' && path === '/v1/data') return getData(env, url);
  if (req.method === 'GET' && path === '/v1/options') return options(env);
  const w = /^\/v1\/(tasks|events)(?:\/([^/]+))?$/.exec(path);
  if (w && req.method === 'POST' && !w[2]) return create(env, w[1], req);
  if (w && req.method === 'PATCH' && w[2]) return change(env, w[1], w[2], req);
  if (w && req.method === 'DELETE' && w[2]) return trash(env, w[1], w[2]);
  throw new Fail(404, 'no_route');
}

export default {
  async fetch(req, env){
    const origin = req.headers.get('Origin');
    const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
                   'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' };
    const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    if (origin && !allowed.includes(origin))
      return new Response('{"error":"bad_origin"}', { status: 403, headers: head });
    if (origin) head['Access-Control-Allow-Origin'] = origin;
    if (req.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: { ...head,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400' } });
    try {
      return new Response(JSON.stringify(await route(req, env)), { status: 200, headers: head });
    } catch (e) {
      const f = e instanceof Fail ? e : new Fail(500, 'broken');
      if (!(e instanceof Fail)) console.error('broken:', e && e.name);     /* 내용은 기록하지 않는다 */
      return new Response(JSON.stringify({ error: f.code, detail: f.detail }), { status: f.status, headers: head });
    }
  }
};

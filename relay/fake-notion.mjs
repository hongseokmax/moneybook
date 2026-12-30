/* 시험용 가짜 노션 — 지어낸 자료만 들어 있다. 실제 노션에는 닿지 않는다. */
export const T = 'aaaaaaaa-0000-4000-8000-000000000001', E = 'bbbbbbbb-0000-4000-8000-000000000002';
const uid = n => 'cccccccc-0000-4000-8000-' + String(n).padStart(12, '0');
const sel = v => ({ type: 'select', select: v ? { name: v } : null });
const txt = v => ({ type: 'rich_text', rich_text: v ? [{ plain_text: v }] : [] });
export const kday = n => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

export function fakeNotion(){
  let n = 0;
  const pages = [], log = [];
  const add = (ds, properties) => { const p = { object: 'page', id: uid(++n), url: 'https://www.notion.so/test' + n,
    in_trash: false, parent: { type: 'data_source_id', data_source_id: ds }, properties }; pages.push(p); return p; };
  const task = (t, start, o = {}) => add(T, { 이름: { title: [{ plain_text: t }] }, 날짜: { date: start ? { start, end: o.end || null } : null },
    영역: sel(o.area || 'WORK'), 분류: sel(o.cat), 우선순위: sel(o.prio), 메모: txt(o.memo), 완료: { checkbox: !!o.done }, 함께: { multi_select: [] } });
  const event = (t, start, o = {}) => add(E, { 일정명: { title: [{ plain_text: t }] }, 일시: { date: { start, end: o.end || null } },
    종류: sel(o.type), 장소: txt(o.place), 메모: txt(o.memo), 참석: { multi_select: [] } });
  const at = (d, h) => kday(d) + 'T' + h + ':00.000+09:00';
  task('주보 원고 확인', kday(0), { cat: '주보', prio: '1순위' });
  task('회의실 예약하기', at(0, '15:30'), { cat: '행정', prio: '2순위', memo: '10명 앉을 자리' });
  task('영상 자막 넣기', kday(0), { cat: '미디어', done: true });
  task('의자 수리 맡기기', kday(-3), { cat: '비품·시설' });
  task('아주 길어서 두 줄로 넘어가는 할 일 이름이 화면에서 잘리지 않는지 보기', kday(-40), { cat: '행정' });
  task('책 정리', null, { area: 'LIFE', cat: '개인' });
  task('간식 주문', kday(1), { cat: '구매' });
  event('팀 회의', at(0, '10:00'), { end: at(0, '11:30'), type: '미팅', place: '2층 회의실' });
  event('저녁 모임', at(0, '19:00'), { type: '예배', place: '본당' });
  event('봄 수련회', kday(2), { end: kday(4), type: '행사', place: '수련원' });
  for (let i = 0; i < 5; i++) event('행사 준비 ' + (i + 1), at(6, '1' + i + ':00'), { type: '교육' });

  const opts = a => ({ select: { options: a.map(name => ({ name })) } });
  const schema = { [T]: { 영역: opts(['WORK', 'LIFE']), 분류: opts(['재정', '주보', '미디어', '예배·행사', '비품·시설', '행정', '개인', '구매']), 우선순위: opts(['1순위', '2순위', '나중에']) },
                   [E]: { 종류: opts(['예배', '미팅', '교육', '행사', '개인']) } };
  const match = (p, f) => {
    if (f.and) return f.and.every(x => match(p, x));
    if (f.or) return f.or.some(x => match(p, x));
    const v = p.properties[f.property];
    if (f.checkbox) return v.checkbox === f.checkbox.equals;
    const d = v.date && v.date.start.slice(0, 10);
    if (f.date.is_empty) return !d;
    if (!d) return false;
    return f.date.on_or_after ? d >= f.date.on_or_after : f.date.on_or_before ? d <= f.date.on_or_before : d < f.date.before;
  };
  const norm = props => { const o = {}; for (const [k, v] of Object.entries(props)){ o[k] = v;
    for (const t of ['title', 'rich_text']) if (v[t]) o[k] = { [t]: v[t].map(x => ({ plain_text: x.text.content })) }; } return o; };
  const ctl = { fail: null, pageSize: 100 };
  const J = (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: h });
  async function call(url, o){
    const u = new URL(url), path = u.pathname.replace('/v1', ''), body = o.body && JSON.parse(o.body);
    log.push({ method: o.method, path, body, headers: o.headers });
    if (ctl.fail){ const f = ctl.fail; if (--f.times <= 0) ctl.fail = null; return J({ message: '비밀 내용' }, f.status, f.headers || {}); }
    let m;
    if ((m = /^\/data_sources\/([^/]+)\/query$/.exec(path))){
      const all = pages.filter(p => !p.in_trash && p.parent.data_source_id === m[1] && match(p, body.filter));
      const s = Number(body.start_cursor || 0), e = s + ctl.pageSize;
      return J({ results: all.slice(s, e), has_more: e < all.length, next_cursor: e < all.length ? String(e) : null });
    }
    if ((m = /^\/data_sources\/([^/]+)$/.exec(path))) return J({ properties: schema[m[1]] });
    if (path === '/pages'){
      const blank = body.parent.data_source_id === T
        ? { 이름: { title: [] }, 날짜: { date: null }, 영역: sel(), 분류: sel(), 우선순위: sel(), 메모: txt(), 완료: { checkbox: false } }
        : { 일정명: { title: [] }, 일시: { date: null }, 종류: sel(), 장소: txt(), 메모: txt() };
      return J(add(body.parent.data_source_id, { ...blank, ...norm(body.properties) }));
    }
    if ((m = /^\/pages\/([^/]+)$/.exec(path))){
      const p = pages.find(x => x.id.replace(/-/g, '') === m[1].replace(/-/g, ''));
      if (!p) return J({}, 404);
      if (o.method === 'PATCH'){ if ('in_trash' in body) p.in_trash = body.in_trash; if (body.properties) Object.assign(p.properties, norm(body.properties)); }
      return J(p);
    }
    return J({}, 404);
  }
  return { call, pages, log, ctl, add };
}

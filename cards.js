/* 카드 알림 읽기 — 글에서 금액·가게·카드를 뽑고, 같은 결제를 하나로 합치고, 취소된 내역을 찾는다.
   화면도 통신도 없는 계산만 둔다 (시험: node --test cards.test.mjs).
   이 파일이 없거나 고장 나도 가계부는 그대로 돈다. */
(function(g){
'use strict';
const ISS = [
  ['카카오뱅크', '카카오\\s?뱅크|kakaobank', 1], ['카카오페이', '카카오\\s?페이|kakaopay', 1], ['네이버페이', '네이버\\s?페이|npay', 1],
  ['케이뱅크', '케이\\s?뱅크|k\\s?bank', 1], ['토스', '토스\\s?뱅크|토스|toss', 1],
  ['국민', 'kb\\s?국민|국민|kb'], ['신한', '신한'], ['삼성', '삼성'], ['현대', '현대'], ['롯데', '롯데'], ['우리', '우리'],
  ['하나', '하나'], ['농협', 'nh\\s?농협|농협|nh'], ['BC', 'bc|비씨'], ['기업', 'ibk\\s?기업|기업|ibk'], ['씨티', '씨티'],
  ['SC', 'sc\\s?제일|sc'], ['수협', '수협'], ['우체국', '우체국'], ['새마을', 'mg\\s?새마을|새마을'], ['신협', '신협'],
  ['부산', '부산'], ['대구', '대구|im'], ['경남', '경남'], ['광주', '광주'], ['전북', '전북'], ['제주', '제주']];
const CHAT = /talk|mms|messag|sms/i;               /* 개인 대화도 함께 오는 앱 */
const pad = n=>String(n).padStart(2, '0');
const dayOf = d=>d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const stamp = d=>dayOf(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
const ms = at=>new Date(at).getTime();
const DAY = 864e5;

function issuer(t){
  let best = null;
  for (const [name, re, alone] of ISS){
    const m = new RegExp('(?<![가-힣a-z])(?:' + re + ')(\\s*(?:카드|체크카드|체크|신용|페이|pay))*' +
      '\\s*(?:\\(?([\\d*x]{4})\\)?(?![\\d,/.:원-]))?(\\s*(?:승인|취소|결제))?', 'i').exec(t);
    if (!m || !(alone || m[1] || m[2] || m[3])) continue;
    if (!best || m.index < best.i) best = { name, tail: (m[2] || '').replace(/x/gi, '*'), i: m.index, len: m[0].length - (m[3] || '').length };
  }
  return best;
}
function issuerOfName(s){
  const x = ISS.find(([, re])=>new RegExp('^\\s*(?:' + re + ')(?!로마트|백화점|홈쇼핑|마트|면세|닷컴|해상|화재|생명|증권)', 'i').test(s || ''));
  return x ? x[0] : '';
}

/* 돌려주는 값: null(카드 결제가 아님) / {k:'unread'}(카드 글 같은데 못 읽음) / 읽은 결과 */
function parse(raw, meta){
  meta = meta || {};
  const got = new Date(meta.at || Date.now());
  let t = String(raw || '').normalize('NFC').replace(/[\u00a0\u3000]/g, ' ').replace(/，/g, ',').replace(/\r/g, '').slice(0, 1000);
  if (/[([]\s*광고\s*[)\]]/.test(t)) return null;
  if (/거절|승인\s*실패|결제\s*실패|승인\s*불가|한도\s*초과|잔액\s*부족|미승인|인증\s*번호/.test(t)) return null;
  const okWord = /승인/.test(t);
  if (!okWord && /결제\s*예정|결제\s*일|청구|명세서|납부|자동\s*이체|이벤트|응모|쿠폰|결제\s*대금|미결제|연체/.test(t)) return null;
  const cancel = /취소(?!\s*(?:하[려시면고]|를|은|시|문의|가능|방법|수수료|불가))/.test(t);
  if (!cancel && !/승인|결제|사용|이용/.test(t)) return null;

  t = t.replace(/\[?\s*web\s*발신\s*\]?/gi, '\n').replace(/\b(?:0\d{1,2}-\d{3,4}|1\d{3})-\d{4}\b/g, '\n');
  const iss = issuer(t), chat = CHAT.test(meta.pkg || '');
  const time = /(오전|오후)?\s*(?<!\d)(\d{1,2})(?::(\d{2})(?::\d{2})?|시\s*(\d{1,2})분)(?!\d)/.exec(t);
  if (chat ? !(iss && (time || okWord)) : !(iss || time || okWord || issuerOfName(meta.label) || /카드|페이|뱅크|은행/.test(meta.label || ''))) return null;

  const rec = { k: cancel ? 'cancel' : 'pay' };
  rec.iss = iss ? iss.name : issuerOfName(meta.label);
  rec.tail = iss ? iss.tail : '';
  if (iss) t = t.slice(0, iss.i) + '\n' + t.slice(iss.i + iss.len);

  /* 언제 */
  const T = '\u0001';
  let day = null, hh = null, mm = null;
  t = t.replace(/(오전|오후)?\s*(?<!\d)(\d{1,2})(?::(\d{2})(?::\d{2})?|시\s*(\d{1,2})분)(?!\d)/, (all, ap, h, m1, m2)=>{
    h = +h; const m = +(m1 || m2);
    if (h > 23 || m > 59) return all;
    if (ap === '오후' && h < 12) h += 12; if (ap === '오전' && h === 12) h = 0;
    hh = h; mm = m; return T;
  });
  t = t.replace(/(?<![\d*\/.,-])(?:(20\d{2})\s*[\/.-]\s*)?(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?![\d,원])\.?|(?:(20\d{2})년\s*)?(\d{1,2})월\s*(\d{1,2})일/, (all, y, a, b, y2, a2, b2)=>{
    const mo = +(a || a2), d = +(b || b2), yy = +(y || y2 || got.getFullYear());
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return all;
    day = new Date(yy, mo - 1, d);
    if (!(y || y2) && day - got > 2 * DAY) day = new Date(yy - 1, mo - 1, d);    /* 1월에 온 12월 결제 */
    return T;
  });
  let at = got;
  if (hh !== null){
    at = new Date(day || got); at.setHours(hh, mm, 0, 0);
    if (!day && at - got > 10 * 6e4) at = new Date(+at - DAY);
  } else if (day && dayOf(day) !== dayOf(got)) at = new Date(+day + 12 * 36e5);
  rec.at = stamp(at); rec.x = hh !== null ? 1 : 0;

  /* 얼마 */
  t = t.replace(/(?:총\s*)?(?:누적|잔액|잔여|한도|이용\s*가능|포인트|적립|캐시백|할인)[^\d\n|]{0,10}[\d,]+\s*(?:원|p|점)?/gi, '\n');
  const inst = /(?:할부\s*)?(?<!\d)(\d{1,2})\s*개월(?:\s*할부)?/.exec(t);
  rec.inst = inst && +inst[1] > 1 ? +inst[1] : 0;
  if (inst) t = t.replace(inst[0], '\n');
  const WON = /-?\s*(?<![\d,])(\d{1,3}(?:,\d{3})+|\d+)\s*원/g;
  const nums = [...new Set([...t.matchAll(WON)].map(m=>+m[1].replace(/,/g, '')).filter(n=>n > 0))];
  if (!nums.length) return okWord || /USD|EUR|JPY|CNY|GBP|[$€¥]|달러/i.test(t) ? { k: 'unread' } : null;
  rec.amt = nums[0]; rec.chk = nums.length > 1 || nums[0] > 1e9 ? 1 : 0;

  /* 어디서 */
  t = t.replace(WON, '\n').replace(/[가-힣]\*+[가-힣]?\s*님?/g, '\n').replace(/(?<![가-힣])[가-힣]{2,4}\s*(?:고객)?님/g, '\n');
  const W = '(?:승인|매출|결제|이용|사용|출금|전체|부분)?\\s*취소(?:\\s*(?:완료|접수|승인|안내|되었습니다|됐습니다|됐어요|되었어요))?|(?:카드\\s*)?(?:승인|결제|이용|사용)\\s*(?:완료|내역|안내|알림|금액|되었습니다|됐습니다|되었어요|됐어요|했어요|하였습니다|했습니다)?' +
    '|일시불|할부|체크\\s*카드|신용\\s*카드|카드|체크|신용|가맹점명?|사용처|이용처|결제처|국내|온라인|본인|금액|일시|고객님|정상|처리';
  t = t.replace(new RegExp('(?<![가-힣a-z0-9])(?:' + W + ')(?![가-힣a-z0-9])', 'gi'), '\n');
  const own = [meta.label, rec.iss].filter(Boolean).map(norm);
  const pick = s=>s.split(/[\n|]/).map(x=>x.replace(/\(\s*\)/g, ' ').replace(/^[\s:·,.\-)\]>/]+|[\s:·,\-(\[</]+$/g, '').replace(/\s*에서$/, '').replace(/\s+/g, ' ').trim())
    .filter(x=>/[가-힣a-z]/i.test(x) && x.length > 1 && !own.includes(norm(x)));
  const cut = t.lastIndexOf(T);
  const after = cut >= 0 ? pick(t.slice(cut + 1)) : [], all = pick(t.split(T).join('\n'));
  rec.shop = (after[0] || all[0] || '').slice(0, 40);
  return rec;
}

function norm(s){ return String(s || '').toLowerCase().replace(/\(주\)|㈜|주식회사/g, '').replace(/[^a-z0-9가-힣]/g, ''); }
/* 같은 가게를 부르는 말인가. 카드사마다 '스타벅스강남', '스타벅스코리아'처럼 다르게 적는다 */
function shopLike(a, b, strict){
  a = norm(a); b = norm(b);
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (s.length >= (strict ? 3 : 2) && l.includes(s)) return true;
  let n = 0; while (n < s.length && s[n] === l[n]) n++;
  return n >= (strict ? 4 : 3);
}
function tailLike(a, b){
  if (!a || !b || a.length !== b.length) return true;      /* 모르면 다르다고 하지 않는다 */
  return [...a].every((c, i)=>c === '*' || b[i] === '*' || c === b[i]);
}
function cardLike(a, b){ return !(a.iss && b.iss && a.iss !== b.iss) && tailLike(a.tail, b.tail); }

/* 같은 결제가 앱·문자·카톡, 휴대폰·패드로 여러 번 온 것인가 */
function same(a, b){
  if (a.k !== b.k || a.amt !== b.amt || !cardLike(a, b)) return false;
  const gap = Math.abs(ms(a.at) - ms(b.at)) / 6e4;
  if (a.x && b.x){
    if (gap > 1) return false;
    return (a.iss && a.iss === b.iss) || !a.shop || !b.shop || shopLike(a.shop, b.shop);
  }
  if (gap > 10) return false;
  return !a.shop || !b.shop || shopLike(a.shop, b.shop);
}

/* 장부의 알림 목록에 하나를 얹는다. 두 번 얹어도, 순서가 바뀌어도 결과가 같다.
   st: new(확인할 것) drop(버림) done(넣음·처리함) cx(취소됨) */
const RANK = { new: 0, drop: 1, done: 2, cx: 3 };
function put(state, rec){
  const list = Array.isArray(state.alerts) ? state.alerts : (state.alerts = []);
  const i = list.findIndex(x=>x.id === rec.id);
  if (i >= 0){
    const c = list[i];
    if (rec.v > c.v || (rec.v === c.v && RANK[rec.st] > RANK[c.st])) list[i] = { ...rec };
    return list[i];
  }
  /* 취소한 뒤에 다시 결제한 것은 취소된 결제와 다른 것이다 */
  const again = x=>x.st === 'cx' && list.some(y=>y.of === x.id && ms(rec.at) > ms(y.at));
  const c = list.find(x=>same(x, rec) && !again(x));
  if (!c){ list.push({ ...rec }); return list[list.length - 1]; }
  for (const f of ['shop', 'iss', 'tail', 'inst']) if (!c[f] && rec[f]) c[f] = rec[f];
  if (!c.x && rec.x){ c.at = rec.at; c.x = 1; }
  if (rec.st === 'new' || c.id === rec.id) return c;
  /* 두 기기에서 따로 처리한 경우 */
  if (c.st === 'new' || (c.st === 'drop' && rec.st === 'done')){ c.st = rec.st; c.e = rec.e; c.of = rec.of; c.was = rec.was; c.v++; }
  else if (rec.k === 'pay' && rec.e && rec.e !== c.e) state.entries = state.entries.filter(e=>e.id !== rec.e);
  return c;
}
/* 오래된 기록은 덜어 낸다. 아직 확인하지 않은 것은 남긴다 */
function prune(state, now){
  const old = (now || Date.now()) - 120 * DAY;
  if (Array.isArray(state.alerts)) state.alerts = state.alerts.filter(a=>a.st === 'new' || !(ms(a.at) < old));
}

/* 취소 알림의 원래 결제를 찾는다. 하나로 분명할 때만 돌려준다 */
function findPaid(state, c){
  if (c.chk) return null;
  const upto = ms(c.at) + (c.x ? 6e4 : 10 * 6e4), from = ms(c.at) - 95 * DAY;
  const pays = (state.alerts || []).filter(a=>a.k === 'pay' && a.st !== 'cx' && a.amt === c.amt && cardLike(a, c)
    && ms(a.at) <= upto && ms(a.at) >= from && !(a.shop && c.shop && !shopLike(a.shop, c.shop, true)))
    .sort((a, b)=>ms(b.at) - ms(a.at));
  const sure = pays.filter(a=>shopLike(a.shop, c.shop, true));
  if (sure.length) return { a: sure[0] };
  if (pays.length) return pays.length === 1 && pays[0].iss && pays[0].iss === c.iss ? { a: pays[0] } : null;
  /* 손으로 적은 내역 */
  const linked = new Set((state.alerts || []).map(a=>a.e).filter(Boolean)), day = c.at.slice(0, 10), first = dayOf(new Date(from));
  const hand = state.entries.filter(e=>e.type === 'expense' && +e.amount === c.amt && !e.fixedRef && !linked.has(e.id)
    && e.date <= day && e.date >= first && shopLike(e.title, c.shop, true) && methodFits(e.method, c.iss));
  return hand.length ? { e: hand.reduce((x, y)=>y.date >= x.date ? y : x) } : null;
}
function methodFits(m, iss){ const x = issuerOfName(m); return !iss || !x || x === iss; }

/* 확인할 취소 알림을 처리한다. 바뀐 것을 돌려준다: [{c, a, del}] */
function settle(state){
  const out = [];
  for (const c of state.alerts || []){
    if (c.k !== 'cancel' || c.st !== 'new') continue;
    const hit = findPaid(state, c);
    if (!hit) continue;
    let e = hit.e || null;
    if (hit.a && hit.a.e) e = state.entries.find(x=>x.id === hit.a.e) || null;
    if (e && +e.amount !== c.amt) continue;         /* 넣은 뒤 금액을 고쳤다 — 마음대로 지우지 않는다 */
    if (e){ state.entries = state.entries.filter(x=>x.id !== e.id); c.was = e; }
    if (hit.a){ hit.a.st = 'cx'; hit.a.v++; c.of = hit.a.id; }
    c.st = 'done'; c.v++;
    out.push({ c, a: hit.a || null, del: e });
  }
  return out;
}
/* 취소로 지운 것을 되돌린다 */
function undo(state, c){
  const a = c.of ? (state.alerts || []).find(x=>x.id === c.of) : null, e = c.was || null;
  if (e && !state.entries.some(x=>x.id === e.id)) state.entries.push(e);
  if (a){ a.st = a.e && e ? 'done' : 'new'; a.v++; }
  c.st = 'drop'; c.v++; delete c.was;
  return { a, e };
}

/* 전에 적은 것을 보고 분류와 결제수단을 짐작한다 */
function guess(state, r){
  const g = {}, es = state.entries.filter(e=>e.type === 'expense' && e.title);
  let hit = null;
  if (r.shop) hit = es.findLast(e=>norm(e.title) === norm(r.shop)) || es.findLast(e=>shopLike(e.title, r.shop, true));
  if (hit){ g.category = hit.category; g.sub = hit.sub || ''; }
  const prev = (state.alerts || []).filter(a=>a.k === 'pay' && a.st === 'done' && a.e && r.iss && a.iss === r.iss && tailLike(a.tail, r.tail))
    .sort((a, b)=>ms(b.at) - ms(a.at));
  for (const a of prev){
    const e = state.entries.find(x=>x.id === a.e);
    if (e){ g.method = e.method; g.methodGroup = e.methodGroup; break; }
  }
  if (!g.method && r.iss){
    const all = (state.methodGroups || []).flatMap(x=>x.items.map(m=>({ m, g: x.name }))).filter(x=>issuerOfName(x.m) === r.iss);
    if (all.length === 1){ g.method = all[0].m; g.methodGroup = all[0].g; }
  }
  return g;
}
/* 이미 손으로 적은 것 같은 내역 */
function already(state, r){
  const linked = new Set((state.alerts || []).map(a=>a.e).filter(Boolean)), day = r.at.slice(0, 10);
  return state.entries.find(e=>e.type === 'expense' && e.date === day && +e.amount === r.amt && !linked.has(e.id)
    && (!e.title || !r.shop || shopLike(e.title, r.shop) || (r.iss && issuerOfName(e.method) === r.iss))) || null;
}
g.chagokCards = { parse, same, put, prune, settle, undo, guess, already, shopLike };
})(typeof window === 'undefined' ? globalThis : window);

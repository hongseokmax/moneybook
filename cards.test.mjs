/* node --test cards.test.mjs — 지어낸 알림만 쓴다 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './cards.js';
const C = globalThis.chagokCards, at = new Date(2026, 11, 30, 14, 6).getTime();
const p = (s, m)=>C.parse(s, { at, ...m });
const has = (r, w)=>{ for (const k in w) assert.equal(r && r[k], w[k], k + ' ← ' + JSON.stringify(r)); };
const paid = { k:'pay', amt:12500, shop:'스타벅스강남점', at:'2026-12-30T14:05', x:1, chk:0 };
let n = 0;
const rec = (o)=>({ id:'r' + (++n), v:1, st:'new', k:'pay', at:'2026-12-30T14:05', x:1, amt:12500, shop:'스타벅스강남점', iss:'국민', tail:'', inst:0, chk:0, ...o });
const book = (entries = [])=>({ entries, alerts:[], methodGroups:[{ name:'신용카드', items:['국민 노리','신한카드'] }] });
const ent = o=>({ id:'e' + (++n), type:'expense', date:'2026-12-30', amount:12500, category:'식비', sub:'카페', method:'국민 노리', methodGroup:'신용카드', title:'스타벅스', ...o });

test('카드사 문자 모양', ()=>{
  has(p('[Web발신]\nKB국민카드1234승인\n홍*동님\n12,500원 일시불\n12/30 14:05\n스타벅스강남점\n누적123,456원'), { ...paid, iss:'국민', tail:'1234' });
  has(p('[Web발신]\n신한카드(1234)승인 홍*동 12,500원(일시불)12/30 14:05 스타벅스강남점 누적1,234,567원'), { ...paid, iss:'신한' });
  has(p('[Web발신]\n삼성1234승인 홍*동\n12,500원 일시불\n12/30 14:05 스타벅스강남점\n누적1,000,000원'), { ...paid, iss:'삼성' });
  has(p('현대카드 M 승인\n홍*동\n12,500원 일시불\n12/30 14:05\n스타벅스강남점\n누적500,000원'), { ...paid, iss:'현대' });
  has(p('롯데1*2* 승인\n홍*동\n12,500원 일시불\n12/30 14:05\n스타벅스강남점'), { ...paid, iss:'롯데', tail:'1*2*' });
  has(p('우리(1234)승인\n홍*동님\n12,500원 일시불\n12/30 14:05\n스타벅스강남점'), { ...paid, iss:'우리' });
  has(p('하나1*2* 홍*동 승인 12,500원 일시불 12/30 14:05 스타벅스강남점'), { ...paid, iss:'하나' });
  has(p('NH카드1*2*승인\n홍*동\n12,500원 일시불\n12/30 14:05\n스타벅스강남점\n총누적1,000원'), { ...paid, iss:'농협' });
});
test('앱 알림 모양', ()=>{
  has(p('체크카드 결제\n12,500원 | 스타벅스강남점', { label:'카카오뱅크' }), { k:'pay', amt:12500, shop:'스타벅스강남점', iss:'카카오뱅크', x:0 });
  has(p('12,500원 결제\n스타벅스강남점\n잔액 300,000원', { label:'토스' }), { amt:12500, shop:'스타벅스강남점', iss:'토스', chk:0 });
  has(p('신한카드\n스타벅스강남점에서 12,500원 결제되었습니다', { label:'신한카드' }), { amt:12500, shop:'스타벅스강남점', iss:'신한' });
  has(p('카드 승인\n가맹점명: 스타벅스강남점\n승인금액: 12,500원\n승인일시: 2026.12.30 14:05', { label:'KB Pay' }), { ...paid, iss:'국민' });
});
test('할부, 날짜, 헷갈리는 가게', ()=>{
  has(p('삼성1234승인 홍*동\n300,000원 3개월\n12/30 14:05 현대백화점'), { amt:300000, inst:3, shop:'현대백화점', iss:'삼성' });
  has(p('신한카드(1234)승인 홍*동 9,000원(일시불)12/31 23:58 삼성전자', { at:new Date(2027, 0, 1, 0, 3).getTime() }), { at:'2026-12-31T23:58', shop:'삼성전자', iss:'신한' });
  has(p('국민카드1234승인\n5,000원 일시불\n12/30 14:05\nGS25 역삼점'), { shop:'GS25 역삼점' });
  has(p('국민카드1234승인\n5,000원 일시불\n12/30 14:05\n11번가'), { shop:'11번가' });
});
test('취소', ()=>{
  has(p('[Web발신]\nKB국민카드1234승인취소\n홍*동님\n12,500원 일시불\n12/30 14:05\n스타벅스강남점'), { ...paid, k:'cancel' });
  has(p('신한카드(1234)취소 홍*동 12,500원(일시불)12/30 14:05 스타벅스강남점'), { ...paid, k:'cancel' });
  has(p('결제 취소\n-12,500원 | 스타벅스강남점', { label:'카카오뱅크' }), { k:'cancel', amt:12500, shop:'스타벅스강남점' });
});
test('담지 않을 글', ()=>{
  for (const s of ['(광고) 국민카드 12,500원 결제하면 할인', '국민카드 승인거절 12,500원 잔액부족', '국민카드 12월 결제예정금액 300,000원', '신한카드 인증번호 123456 결제 12,500원',
    '내일 봐요', '국민카드 이벤트 5,000원 결제 시 쿠폰', '삼성카드 1월 청구금액 300,000원']) assert.equal(p(s), null, s);
  const talk = { pkg:'com.kakao.talk', label:'카카오톡' };
  for (const s of ['엄마\n어제 12,000원 결제했어', '친구\n국민카드로 12,000원 결제했어', '친구\n3:30에 만나 5,000원 사용'])  assert.equal(p(s, talk), null, s);
  has(p('국민카드\nKB국민카드1234승인\n12,500원 일시불\n12/30 14:05\n스타벅스강남점', talk), paid);
});
test('못 읽은 것은 버리지 않는다', ()=>{
  assert.equal(p('신한카드(1234)해외승인 홍*동 USD 12.00 12/30 14:05 AMAZON').k, 'unread');
  assert.equal(p('국민카드1234승인\n12,500원\n봉사료 1,000원\n12/30 14:05\n식당').chk, 1);
});
test('같은 결제는 한 번만', ()=>{
  const b = book();
  C.put(b, rec({ shop:'스타벅스강남점', tail:'1234' }));
  C.put(b, rec({ shop:'스타벅스코리아', at:'2026-12-30T14:06' }));             /* 다른 길, 1분 차이 */
  C.put(b, rec({ shop:'스타벅스강남', x:0, at:'2026-12-30T14:09', iss:'' }));   /* 시각이 안 적힌 앱 알림 */
  assert.equal(b.alerts.length, 1);
  C.put(b, rec({ at:'2026-12-30T14:20' })); C.put(b, rec({ amt:12600 })); C.put(b, rec({ iss:'신한' })); C.put(b, rec({ tail:'9999' })); C.put(b, rec({ k:'cancel' }));
  assert.equal(b.alerts.length, 6);
});
test('두 기기에서 따로 넣어도 장부에는 하나', ()=>{
  const e1 = ent(), e2 = ent(), b = book([e1, e2]);
  C.put(b, rec({ st:'done', v:2, e:e1.id })); C.put(b, rec({ st:'done', v:2, e:e2.id }));
  assert.deepEqual(b.entries.map(e=>e.id), [e1.id]); assert.equal(b.alerts.length, 1);
});
test('이미 넣었거나 버린 것은 늦게 와도 다시 뜨지 않는다', ()=>{
  for (const st of ['done', 'drop', 'cx']){ const b = book(); C.put(b, rec({ st, v:2 })); C.put(b, rec()); assert.equal(b.alerts.length, 1); assert.equal(b.alerts[0].st, st); }
});
test('같은 기록을 두 번, 거꾸로 얹어도 같다', ()=>{
  const a = rec(), d = { ...a, st:'done', v:2, e:'z' }, b = book();
  C.put(b, d); C.put(b, a); C.put(b, d); assert.equal(b.alerts.length, 1); assert.equal(b.alerts[0].st, 'done');
});
test('취소: 넣은 내역을 묻지 않고 지우고, 되돌릴 수 있다', ()=>{
  const e = ent({ title:'스타벅스강남점' }), keep = ent({ amount:9000 }), b = book([e, keep]);
  C.put(b, rec({ st:'done', v:2, e:e.id })); const c = C.put(b, rec({ k:'cancel', at:'2026-12-30T18:00' }));
  assert.equal(C.settle(b).length, 1); assert.deepEqual(b.entries, [keep]); assert.equal(b.alerts[0].st, 'cx');
  C.put(b, rec({ k:'cancel', at:'2026-12-30T18:00' })); assert.equal(C.settle(b).length, 0);   /* 취소 글이 또 와도 */
  C.undo(b, c); assert.equal(b.entries.length, 2); assert.equal(b.alerts[0].st, 'done'); assert.equal(C.settle(b).length, 0);
});
test('취소: 아직 확인 전이면 목록에서 빠진다', ()=>{
  const b = book(); C.put(b, rec()); C.put(b, rec({ k:'cancel', at:'2026-12-30T14:30' })); C.settle(b);
  assert.equal(b.alerts.filter(a=>a.st === 'new').length, 0);
});
test('취소: 같은 결제가 둘이면 나중 것 하나만', ()=>{
  const e1 = ent({ date:'2026-12-28' }), e2 = ent(), b = book([e1, e2]);
  C.put(b, rec({ st:'done', v:2, e:e1.id, at:'2026-12-28T10:00' })); C.put(b, rec({ st:'done', v:2, e:e2.id })); C.put(b, rec({ k:'cancel', at:'2026-12-30T18:00' }));
  C.settle(b); assert.deepEqual(b.entries, [e1]);
});
test('취소한 뒤 바로 다시 결제하면 새 내역으로 뜬다', ()=>{
  const b = book(), one = { x:0, iss:'토스' };
  C.put(b, rec({ ...one, at:'2026-12-30T14:00' })); C.put(b, rec({ ...one, k:'cancel', at:'2026-12-30T14:02' })); C.settle(b);
  C.put(b, rec({ ...one, at:'2026-12-30T14:01' }));                                  /* 취소 전 결제가 늦게 또 온 것 */
  assert.equal(b.alerts.filter(a=>a.st === 'new').length, 0);
  C.put(b, rec({ ...one, at:'2026-12-30T14:04' }));
  assert.equal(b.alerts.filter(a=>a.st === 'new').length, 1);
});
test('이름이 비슷한 가게 앱은 카드사로 보지 않는다', ()=>{
  has(p('12,500원 결제 완료\n12/30 14:05 양재점', { label:'하나로마트' }), { iss:'', amt:12500 });
  has(p('스타벅스강남점 12,500원 결제', { label:'하나카드' }), { iss:'하나' });
});
test('긴 글에도 멈추지 않는다', ()=>{
  for (const s of ['신한카드 '.repeat(200), '1,000,'.repeat(200) + '원 승인', '승인 취소 '.repeat(200) + '1원', '가*'.repeat(500) + ' 승인 5원', ' '.repeat(900) + '승인 1원 12:00']){
    const t0 = performance.now(); p(s); assert.ok(performance.now() - t0 < 200, s.slice(0, 10));
  }
});
test('취소: 분명하지 않으면 지우지 않는다', ()=>{
  const t = (e, a, c)=>{ const b = book([e]); C.put(b, rec({ st:'done', v:2, e:e.id, ...a })); C.put(b, rec({ k:'cancel', at:'2026-12-30T18:00', ...c })); C.settle(b); assert.equal(b.entries.length, 1); };
  t(ent(), {}, { amt:5000 });                    /* 일부 취소 */
  t(ent(), {}, { shop:'올리브영' });              /* 다른 가게 */
  t(ent(), {}, { iss:'신한' });                   /* 다른 카드 */
  t(ent({ amount:6000 }), {}, {});               /* 금액을 고쳐 둔 내역 */
  t(ent(), {}, { chk:1 });                       /* 금액이 불확실 */
  t(ent(), {}, { at:'2026-12-29T10:00' });       /* 결제보다 앞선 취소 */
  const f = book([ent({ fixedRef:'f1' })]); C.put(f, rec({ k:'cancel' })); C.settle(f); assert.equal(f.entries.length, 1);
});
test('취소: 손으로 적은 내역도 가게가 같으면 지운다', ()=>{
  const b = book([ent({ title:'스타벅스 강남점' }), ent({ title:'점심' })]); C.put(b, rec({ k:'cancel' })); C.settle(b);
  assert.deepEqual(b.entries.map(e=>e.title), ['점심']);
});
test('분류와 결제수단 짐작, 이미 적은 것 표시', ()=>{
  const b = book([ent({ date:'2026-12-01' })]);
  assert.deepEqual(C.guess(b, rec()), { category:'식비', sub:'카페', method:'국민 노리', methodGroup:'신용카드' });
  assert.equal(C.guess(b, rec({ iss:'', shop:'처음 가게' })).category, undefined);
  assert.equal(C.already(b, rec()), null); b.entries.push(ent()); assert.ok(C.already(b, rec()));
});
test('오래된 기록 덜기', ()=>{ const b = book(); C.put(b, rec({ st:'done', at:'2026-01-01T10:00' })); C.put(b, rec({ at:'2026-01-02T10:00' })); C.prune(b, at); assert.equal(b.alerts.length, 1); });

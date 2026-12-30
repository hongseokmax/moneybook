import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { moveDate } from './worker.mjs';
import { fakeNotion, T, E, kday } from './fake-notion.mjs';

const KEY = 'k'.repeat(40), ORIGIN = 'https://app.test';
function setup(){
  const n = fakeNotion();
  const env = { NOTION_TOKEN: 'secret-token', APP_KEY: KEY, DS_TASKS: T, DS_EVENTS: E, ALLOWED_ORIGIN: ORIGIN, NOTION_FETCH: n.call };
  const go = async (method, path, body, h = {}) => {
    const r = await worker.fetch(new Request('https://relay.test' + path, { method,
      headers: { Origin: ORIGIN, Authorization: 'Bearer ' + KEY, ...h }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env);
    const text = await r.text();
    return { status: r.status, headers: r.headers, text, json: text ? JSON.parse(text) : null };
  };
  return { n, env, go };
}
const range = `/v1/data?from=${kday(-10)}&to=${kday(20)}`;

test('암호가 없거나 틀리면 노션에 닿지 않는다', async () => {
  const { n, go } = setup();
  for (const a of ['', 'Bearer x', 'Bearer ' + KEY + 'x', KEY]) assert.equal((await go('GET', range, undefined, { Authorization: a })).status, 401);
  assert.equal(n.log.length, 0);
});
test('짧은 암호로는 서버가 열리지 않는다', async () => {
  const { env, go } = setup(); env.APP_KEY = 'short';
  assert.equal((await go('GET', range, undefined, { Authorization: 'Bearer short' })).status, 500);
});
test('다른 사이트는 거절, 앱 주소의 사전 확인은 통과', async () => {
  const { go, n } = setup();
  const bad = await go('GET', range, undefined, { Origin: 'https://evil.test' });
  assert.equal(bad.status, 403); assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(n.log.length, 0);
  const pre = await go('OPTIONS', '/v1/data', undefined, { Authorization: '' });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});
test('웹과 설치용 앱 주소만 받고, 비슷한 주소는 거절', async () => {
  const { go, n, env } = setup();
  const three = ['https://hongseokmax.github.io', 'tauri://localhost', 'http://tauri.localhost'];
  /* 실제 서버에 올라가는 설정 그대로 시험한다 */
  env.ALLOWED_ORIGIN = readFileSync(new URL('./wrangler.toml', import.meta.url), 'utf8').match(/^ALLOWED_ORIGIN = "(.*)"$/m)[1];
  for (const o of three) {
    const pre = await go('OPTIONS', '/v1/data', undefined, { Origin: o, Authorization: '' });
    assert.equal(pre.status, 204); assert.equal(pre.headers.get('Access-Control-Allow-Origin'), o);
    const r = await go('GET', range, undefined, { Origin: o });
    assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), o);
    assert.equal((await go('GET', range, undefined, { Origin: o, Authorization: 'Bearer wrong' })).status, 401);
  }
  const before = n.log.length;
  for (const o of ['https://tauri.localhost', 'http://localhost', 'http://localhost:8765', 'tauri://evil', 'http://tauri.localhost.evil.test',
    'https://hongseokmax.github.io.evil.test', 'null', env.ALLOWED_ORIGIN]) {
    const r = await go('GET', range, undefined, { Origin: o });
    assert.equal(r.status, 403, o); assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
  }
  env.ALLOWED_ORIGIN = ''; assert.equal((await go('GET', range)).status, 403);
  assert.equal(n.log.length, before);
});
test('밀린 일과 날짜 없는 일은 open=1 일 때만', async () => {
  const { go } = setup();
  const a = (await go('GET', range)).json, b = (await go('GET', range + '&open=1')).json;
  assert.equal(a.tasks.some(t => t.title === '책 정리' || t.title.startsWith('아주')), false);
  assert.equal(b.tasks.filter(t => t.title === '책 정리' || t.title.startsWith('아주')).length, 2);
  assert.equal(b.events.length, 8);
});
test('여러 쪽을 끝까지 읽는다', async () => {
  const { go, n } = setup(); n.ctl.pageSize = 2;
  const r = (await go('GET', range + '&open=1')).json;
  assert.equal(r.tasks.length, 7); assert.equal(r.events.length, 8); assert.equal(r.more, false);
});
test('엉뚱한 날짜는 거절', async () => {
  const { go } = setup();
  for (const q of ['', '?from=2026-02-30&to=2026-03-01', '?from=2026-03-02&to=2026-03-01', '?from=2020-01-01&to=2026-01-01'])
    assert.equal((await go('GET', '/v1/data' + q)).status, 400);
});
test('체크하면 완료 칸만 보낸다', async () => {
  const { go, n } = setup(); const p = n.pages[0];
  const r = await go('PATCH', '/v1/tasks/' + p.id, { done: true });
  assert.equal(r.json.done, true);
  assert.deepEqual(n.log.at(-1).body, { properties: { 완료: { checkbox: true } } });
});
test('다른 표의 글은 고칠 수 없다', async () => {
  const { go, n } = setup();
  const other = n.add('dddddddd-0000-4000-8000-000000000009', {});
  for (const [k, id] of [['tasks', other.id], ['events', n.pages[0].id], ['tasks', n.pages.find(p => p.parent.data_source_id === E).id]])
    assert.equal((await go('PATCH', `/v1/${k}/${id}`, { title: 'x' })).status, 404);
  assert.equal(n.log.some(l => l.method === 'PATCH'), false);
});
test('휴지통 글, 이상한 번호는 거절', async () => {
  const { go, n } = setup(); n.pages[0].in_trash = true;
  assert.equal((await go('PATCH', '/v1/tasks/' + n.pages[0].id, { done: true })).status, 404);
  assert.equal((await go('PATCH', '/v1/tasks/..%2Fusers', { done: true })).status, 400);
});
test('지우면 그 글 하나만 휴지통으로 가고, 나머지는 그대로다', async () => {
  const { go, n } = setup();
  for (const [k, ds] of [['tasks', T], ['events', E]]){
    const p = n.pages.find(x => x.parent.data_source_id === ds), kept = n.pages.filter(x => !x.in_trash).length;
    const props = JSON.stringify(p.properties);
    assert.equal((await go('DELETE', `/v1/${k}/${p.id}`)).status, 200);
    assert.deepEqual(n.log.at(-1).body, { in_trash: true });
    assert.equal(p.in_trash, true); assert.equal(JSON.stringify(p.properties), props);
    assert.equal(n.pages.filter(x => !x.in_trash).length, kept - 1);
    assert.equal((await go('GET', range + '&open=1')).json[k].some(x => x.id === p.id.replace(/-/g, '')), false);
    assert.equal((await go('DELETE', `/v1/${k}/${p.id}`)).status, 404);
  }
});
test('다른 표의 글, 이상한 번호, 번호 없는 지우기, 틀린 암호는 지우지 못한다', async () => {
  const { go, n } = setup();
  const other = n.add('dddddddd-0000-4000-8000-000000000009', {});
  assert.equal((await go('DELETE', '/v1/events/' + other.id)).status, 404);
  assert.equal((await go('DELETE', '/v1/events/' + n.pages[0].id)).status, 404);
  assert.equal((await go('DELETE', '/v1/tasks/..%2Fusers')).status, 400);
  for (const p of ['/v1/tasks', '/v1/tasks/', '/v1/data']) assert.equal((await go('DELETE', p)).status, 404);
  assert.equal((await go('DELETE', '/v1/tasks/' + n.pages[0].id, undefined, { Authorization: 'Bearer x' })).status, 401);
  assert.equal(n.log.some(l => l.method === 'PATCH'), false);
  assert.match((await go('OPTIONS', '/v1/tasks/x')).headers.get('Access-Control-Allow-Methods'), /DELETE/);
});
test('등록하고 모르는 칸·선택지·빈 이름은 거절', async () => {
  const { go, n } = setup(); const c = n.pages.length;
  for (const b of [{ title: '' }, { title: 'a', 함께: 'x' }, { title: 'a', cat: '없는분류' }, { title: 'a', time: '10:00' }, { title: 'a', date: '2026-13-01' }, { title: 'a', done: 'yes' }, [], '{'])
    assert.equal((await go('POST', '/v1/tasks', b)).status, 400);
  assert.equal(n.pages.length, c);
  const r = await go('POST', '/v1/events', { title: ' 새 일정 ', date: '2026-12-24', time: '09:30', type: '미팅', place: '사무실' });
  assert.equal(r.json.title, '새 일정'); assert.equal(r.json.start, '2026-12-24T09:30:00+09:00'); assert.equal(n.pages.length, c + 1);
});
test('일정 시작을 옮기면 끝도 같이 옮긴다', async () => {
  const { go, n } = setup(); const p = n.pages.find(x => x.properties.일정명?.title[0].plain_text === '팀 회의');
  const r = await go('PATCH', '/v1/events/' + p.id, { date: '2026-12-31', time: '23:00' });
  assert.equal(r.json.end, '2027-01-01T00:30:00+09:00');
});
test('날짜 옮기기 경우들', () => {
  assert.equal(moveDate('', '', { start: '2026-01-01' }), null);
  assert.deepEqual(moveDate('2026-01-10', '', { start: '2026-01-01', end: '2026-01-03' }), { start: '2026-01-10', end: '2026-01-12' });
  assert.deepEqual(moveDate('2026-01-10', '', { start: '2026-01-01T10:00:00.000+09:00', end: '2026-01-01T11:00:00.000+09:00' }), { start: '2026-01-10' });
  assert.deepEqual(moveDate('2026-01-10', '08:00', { start: '2026-01-01T01:00:00.000Z', end: '2026-01-01T02:00:00.000Z' }), { start: '2026-01-10T08:00:00+09:00', end: '2026-01-10T09:00:00+09:00' });
});
test('노션 오류: 내용은 새지 않고, 잠깐 바쁘면 다시 해 본다', async () => {
  const { go, n } = setup();
  n.ctl.fail = { status: 401, times: 9 };
  const r = await go('GET', range); assert.equal(r.status, 502); assert.equal(r.json.error, 'notion_auth');
  assert.equal(/비밀|secret/.test(r.text), false);
  n.ctl.fail = { status: 429, times: 1, headers: { 'Retry-After': '1' } };
  assert.equal((await go('GET', range)).status, 200);
  n.ctl.fail = { status: 429, times: 9, headers: { 'Retry-After': '60' } };
  assert.equal((await go('GET', range)).json.error, 'busy');
});
test('노션 칸 이름이 바뀌면 알려 준다', async () => {
  const { go, n } = setup(); delete n.pages[0].properties.분류;
  const r = await go('GET', range); assert.equal(r.json.error, 'notion_shape'); assert.deepEqual(r.json.detail, ['분류']);
});

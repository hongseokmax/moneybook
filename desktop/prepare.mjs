/* 웹용 차곡의 화면 파일을 앱 안에 넣을 폴더(dist)로 가져온다.
   화면을 두 벌 두지 않으려고, 만들 때마다 새로 복사한다. sw.js 는 앱에서 쓰지 않아 뺀다.
   --test 를 붙이면 사역 화면이 이 맥의 가짜 노션(relay/dev.mjs)으로만 가고, 자동 점검이 들어간다. */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const web = new URL('../', import.meta.url), test = process.argv.includes('--test');
/* 시험용 화면이 실제 앱에 섞이지 않게 폴더를 나눈다 */
const dist = new URL(test ? './dist-test/' : './dist/', import.meta.url);
const FILES = ['index.html', 'cards.js', 'saeyeok.js', 'saeyeok.css', 'manifest.webmanifest',
  'pret-r.woff2', 'pret-b.woff2', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
for (const f of FILES) await cp(new URL(f, web), new URL(f, dist));
if (test) {
  const p = new URL('saeyeok.js', dist), real = /https:\/\/moneybook-relay\.[\w.-]+/g;
  const t = await readFile(p, 'utf8');
  if ((t.match(real) || []).length !== 1) throw new Error('사역 서버 주소를 한 곳에서 찾지 못했어요');
  await writeFile(p, t.replace(real, 'http://localhost:8787'));
  await cp(new URL('./selftest.js', import.meta.url), new URL('selftest.js', dist));
  const h = new URL('index.html', dist), html = await readFile(h, 'utf8');
  await writeFile(h, html.replace('</body>', '<script src="selftest.js" defer></script></body>'));
}
console.log(FILES.length + '개 파일 준비: ' + fileURLToPath(dist));

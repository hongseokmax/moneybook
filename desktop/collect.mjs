/* 만든 파일을 영어 이름으로 out/ 에 모은다 — 깃허브는 파일 이름의 한글을 지운다.
   node collect.mjs <target> <이름> */
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
const [target, name] = process.argv.slice(2);
const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
const bundle = new URL(`./src-tauri/target/${target}/release/bundle/`, import.meta.url), out = new URL('./out/', import.meta.url);
const WANT = name === 'windows'
  ? [['nsis', '-setup.exe', '.exe'], ['nsis', '-setup.exe.sig', '.exe.sig']]
  : [['dmg', '.dmg', '.dmg'], ['macos', '.app.tar.gz', '.app.tar.gz'], ['macos', '.app.tar.gz.sig', '.app.tar.gz.sig']];
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const [dir, tail, ext] of WANT) {
  const hits = (await readdir(new URL(dir + '/', bundle))).filter(f => f.endsWith(tail));
  if (hits.length !== 1) throw new Error(`${dir} 에서 *${tail} 를 하나 찾아야 하는데 ${hits.length}개예요`);
  const to = `chagok-${version}-${name}${ext}`;
  await cp(new URL(`${dir}/${encodeURIComponent(hits[0])}`, bundle), new URL(to, out));
  console.log(to);
}

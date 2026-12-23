/* 설치된 앱이 새 버전을 알아보는 latest.json 을 만든다. 세 가지가 다 있어야 한다.
   node latest.mjs <폴더> [내려받는 주소]  — 주소는 시험할 때만 넣는다 */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const dir = process.argv[2];
const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
const base = process.argv[3] || `https://github.com/hongseokmax/moneybook/releases/download/desktop-v${version}`;
const FILES = { 'darwin-aarch64': 'mac-silicon.app.tar.gz', 'darwin-x86_64': 'mac-intel.app.tar.gz', 'windows-x86_64': 'windows.exe' };
const platforms = {};
for (const [key, tail] of Object.entries(FILES)) {
  const f = `chagok-${version}-${tail}`;
  if (!(await stat(join(dir, f))).size) throw new Error(f + ' 이 비어 있어요');
  platforms[key] = { signature: (await readFile(join(dir, f + '.sig'), 'utf8')).trim(), url: `${base}/${f}` };
}
await writeFile(join(dir, 'latest.json'), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2));
console.log('latest.json ' + version);

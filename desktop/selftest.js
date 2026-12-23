/* 시험용 앱에만 들어가는 자동 점검 (prepare.mjs --test). 지어낸 자료만 쓴다.
   결과는 화면 맨 위 상자에 적는다. 처음 열면 적고, 다시 열면 남아 있는지 본다. */
(async ()=>{
  const out = [], bad = [];
  addEventListener('error', e=>bad.push('오류 ' + e.message));
  addEventListener('unhandledrejection', e=>bad.push('오류 ' + e.reason));
  document.addEventListener('securitypolicyviolation', e=>bad.push('막힘 ' + e.violatedDirective + ' ' + e.blockedURI));
  const wait = ms=>new Promise(r=>setTimeout(r, ms)), $ = id=>document.getElementById(id);
  const until = async f=>{ for (let i = 0; i < 60; i++){ const v = f(); if (v) return v; await wait(100); } return null; };
  const ok = (n, v)=>out.push((v ? 'OK ' : 'NG ') + n);
  const put = (el, v)=>{ el.focus(); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  const tab = async t=>{ document.querySelector('nav [data-tab="' + t + '"]').click(); await wait(250); };
  const mode = async m=>{ [...document.querySelectorAll('#srv-switch button')].find(b=>b.textContent === m).click(); await wait(400); };
  const sy = ()=>document.body.innerText;
  await wait(1200);
  const again = localStorage.getItem('st-run') === '1';
  await mode('가계부'); await tab('input');
  if (!again){
    $('cal-today').click(); await wait(400);
    put($('f-amount'), '12300'); ok('천 단위 쉼표', $('f-amount').value === '12,300');
    put($('f-title'), '시험 점심');
    for (const id of ['f-cat-sel','f-mgrp-sel']){ const s = $(id), o = [...s.options].find(x=>x.value); put(s, o.value); await wait(150); }
    $('f-save').click(); await wait(700);
  }
  await tab('list'); ok(again ? '다시 열어도 내역이 남음' : '지출 저장', $('tab-list').innerText.includes('시험 점심') && $('tab-list').innerText.includes('12,300'));
  for (const t of ['input','list','stats','assets','report','manage']){
    await tab(t); ok('탭 ' + t, !$('tab-' + t).classList.contains('hidden') && $('tab-' + t).textContent.trim().length > 20
      && document.documentElement.scrollWidth <= innerWidth);
  }
  ok('앱 버전 표시', await until(()=>/설치용 차곡 \d+\.\d+/.test($('install-box').textContent)));
  await document.fonts.ready; ok('글꼴', [...document.fonts].some(f=>f.status === 'loaded'));
  ok('오프라인 담아두기 안 씀', !('serviceWorker' in navigator) || !(await navigator.serviceWorker.getRegistrations().catch(()=>[])).length);
  await mode('사역');
  if (!again){
    const pw = await until(()=>$('srv-pw')); ok('암호 전에는 내용 안 보임', pw && !sy().includes('주보 원고 확인'));
    put(pw, 'wrong-key'); pw.form.requestSubmit(); ok('틀린 암호 거절', await until(()=>sy().includes('접속 암호가 맞지 않아요')));
    const p2 = await until(()=>$('srv-pw')); put(p2, 'test-only-key-for-local-preview-0000'); p2.form.requestSubmit();
  }
  ok('사역 할 일 보임', await until(()=>sy().includes('주보 원고 확인')));
  await wait(1500); const line = document.querySelector('.srv-note, .srv-stamp'); out.push('사역 상태: ' + (line ? line.textContent : '-'));
  await mode('가계부'); await tab('manage');
  ok('화면 오류 없음', !bad.length); localStorage.setItem('st-run', '1');
  const box = document.createElement('section'); box.setAttribute('aria-label', '점검 결과');
  box.style.cssText = 'position:fixed;inset:0 0 auto 0;z-index:9999;background:#fff;padding:8px;font-size:11px;max-height:45vh;overflow:auto';
  for (const t of ['점검 끝 ' + (again ? '2회째' : '1회째'), ...out, ...bad]){ const d = document.createElement('p'); d.textContent = t; box.append(d); }
  box.onclick = ()=>box.remove(); document.body.append(box);
})();

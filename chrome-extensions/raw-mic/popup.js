import { DEFAULT_CUT, getSites, saveSite, originOf } from './sites.js';
const $ = id => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const origin = originOf(tab?.url);

async function readPage() {
  try {
    const r = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true }, world: 'MAIN',
      func: () => { const s = window[Symbol.for('raw-mic')]; return s ? { cut: s.cut, last: s.last } : null; },
    });
    const all = r.map(x => x.result).filter(Boolean);
    return { top: r.find(x => x.frameId === 0)?.result, last: all.map(x => x.last).filter(Boolean).sort((a, b) => b.at - a.at)[0] };
  } catch { return {}; }
}
function show(site, page) {
  $('on').checked = site.on;
  $('cuts').disabled = !site.on;
  for (const k of ['ec', 'ns', 'agc']) $(k).checked = !!site.cut[k];
  const active = ['ec', 'ns', 'agc'].map(k => !!page.top?.cut?.[k]);
  const want = ['ec', 'ns', 'agc'].map(k => site.on && !!site.cut[k]);
  const stale = active.join() !== want.join();
  $('reload').hidden = !stale;
  const st = $('state'); st.textContent = ''; st.className = '';
  if (stale) st.textContent = '設定はまだこのページに反映されていません。';
  else if (!site.on) st.textContent = 'このサイトではオフです。';
  else if (!page.last) st.textContent = '準備できています。録音や通話を始めると、ここに結果が出ます。';
  else {
    const left = [['ns', 'ノイズ抑制'], ['agc', '自動音量調整'], ['ec', 'エコー除去']].filter(([k]) => site.cut[k] && page.last[k] !== false).map(x => x[1]);
    st.className = left.length ? 'ng' : 'ok';
    st.textContent = left.length ? `外せていません: ${left.join('、')}` : '選んだ加工は外れています。';
    const mic = document.createElement('small'); mic.textContent = `マイク: ${page.last.label}`; st.append(mic);
  }
}
if (!origin) {
  $('site').textContent = 'このページでは使えません'; $('on').disabled = $('cuts').disabled = true;
} else {
  $('site').textContent = new URL(origin).host + ' で加工を外す';
  let site = (await getSites())[origin] || { on: false, cut: { ...DEFAULT_CUT } };
  if (site.on && !await chrome.permissions.contains({ origins: [`${origin}/*`] })) site = { ...site, on: false };
  const page = await readPage();
  show(site, page);
  document.addEventListener('change', async () => {
    const next = { on: $('on').checked, cut: { ec: $('ec').checked, ns: $('ns').checked, agc: $('agc').checked } };
    // 許可の確認でポップアップが閉じても設定が残るよう、依頼と保存を同時に行う
    const asked = next.on && !site.on ? chrome.permissions.request({ origins: [`${origin}/*`] }) : Promise.resolve(true);
    await saveSite(origin, next);
    if (!await asked) { next.on = false; await saveSite(origin, next); }
    site = next;
    await chrome.runtime.sendMessage('sync');
    show(site, page);
  });
  $('reload').addEventListener('click', async () => { await chrome.tabs.reload(tab.id); window.close(); });
}

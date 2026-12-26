import { getSites, originOf } from './sites.js';

async function sync() {
  const sites = await getSites();
  const scripts = [];
  for (const [origin, { on, cut }] of Object.entries(sites)) {
    const flags = ['ec', 'ns', 'agc'].filter(k => cut[k]);
    if (!on || !flags.length) continue;
    if (!await chrome.permissions.contains({ origins: [`${origin}/*`] })) continue;
    scripts.push({
      id: origin, matches: [`${origin}/*`],
      js: [...flags.map(f => `flags/${f}.js`), 'patch.js'],
      world: 'MAIN', runAt: 'document_start',
      allFrames: true, matchOriginAsFallback: true, persistAcrossSessions: true,
    });
  }
  const old = await chrome.scripting.getRegisteredContentScripts();
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old.map(s => s.id) });
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}
// 同時に走ると登録がぶつかるので、必ず1つずつ順番に行う
let queue = Promise.resolve();
const enqueue = () => (queue = queue.then(sync, sync).catch(e => console.error('生マイク:', e)));

async function badge(tabId, url) {
  const origin = originOf(url);
  const site = origin && (await getSites())[origin];
  const on = site?.on && await chrome.permissions.contains({ origins: [`${origin}/*`] });
  await chrome.action.setBadgeText({ tabId, text: on ? 'ON' : '' }).catch(() => {});
}

chrome.action.setBadgeBackgroundColor({ color: '#1a7f4b' });
chrome.runtime.onInstalled.addListener(enqueue);
chrome.runtime.onStartup.addListener(enqueue);
chrome.permissions.onAdded.addListener(enqueue);
chrome.permissions.onRemoved.addListener(enqueue);
chrome.storage.onChanged.addListener(c => { if (c.sites) enqueue(); });
chrome.tabs.onUpdated.addListener((id, info, tab) => { if (info.status && tab.url) badge(id, tab.url); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m === 'sync') { enqueue().then(() => reply(true)); return true; }
});

export const DEFAULT_CUT = { ec: true, ns: true, agc: true };
const DEFAULT_SITES = {
  'https://x.com': { on: true, cut: { ...DEFAULT_CUT } },
  'https://nisemono-ai.pages.dev': { on: true, cut: { ...DEFAULT_CUT } },
};
export async function getSites() {
  return (await chrome.storage.local.get({ sites: DEFAULT_SITES })).sites;
}
export async function saveSite(origin, site) {
  await chrome.storage.local.set({ sites: { ...(await getSites()), [origin]: site } });
}
export function originOf(url) {
  try { const u = new URL(url); return u.protocol === 'https:' ? u.origin : null; } catch { return null; }
}

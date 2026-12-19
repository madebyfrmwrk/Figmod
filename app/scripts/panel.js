// Open Figma's own shortcut panel (a view action), and read each tab's rows: the action each row is for and its label.
const wait = (ms) => new Promise(r => setTimeout(r, ms)); const out = { tabs: {} };
let req = null; window.rspackChunk_figma_web_bundler.push([[Symbol('probe')], {}, (r) => { req = r; }]); let run = null;
for (const id of Object.keys(req.m)) { if (!String(req.m[id]).includes('reportUnregisteredTrigger')) continue; const ex = req(id); for (const k of Object.keys(ex)) { const f = ex[k]; if (typeof f === 'function' && /^function \w+\((\w+),(\w+)\)\{\w+\(\1,\2\)\}$/.test(String(f))) run = f; } }
const tabsNow = () => [...document.querySelectorAll('[role="tab"]')].filter(t => /^(Essential|Tools|View|Zoom|Text|Shape|Selection|Cursor|Edit|Transform|Arrange|Components|Layout)$/.test(t.textContent.trim()));
if (!tabsNow().length) { run('open-shortcuts', { source: 'toolbar' }); await wait(1500); }
const tabs = tabsNow(); out.tabNames = tabs.map(t => t.textContent.trim()); if (!tabs.length) return out;
const fiberOf = (el) => el[Object.keys(el).find(k => k.startsWith('__reactFiber$'))];
const rowProps = (el) => { let f = fiberOf(el), n = 0; while (f && n++ < 12) { const p = f.memoizedProps; if (p && typeof p.shortcutKey === 'string') return p; if (p && p.shortcut && typeof p.shortcut.shortcutKey === 'string') return p.shortcut; f = f.return; } return null; };
for (const tab of tabs) { const name = tab.textContent.trim(); if (name === 'Layout') continue;
  const props = tab[Object.keys(tab).find(k => k.startsWith('__reactProps$'))]; const ev = { preventDefault() {}, stopPropagation() {}, currentTarget: tab, target: tab, button: 0, detail: 1, nativeEvent: {} };
  if (props.onClick) props.onClick(ev); else if (props.onMouseDown) props.onMouseDown(ev); else tab.click(); await wait(450);
  const panel = tab.closest('[role="tablist"]').parentElement.parentElement; const rows = []; const seen = new Set();
  for (const el of panel.querySelectorAll('*')) { if (el.children.length > 6) continue; const p = rowProps(el); if (!p) continue; const text = el.textContent.trim(); const key = p.shortcutKey + '|' + (p.displayName || ''); if (seen.has(key) || !text || text.length > 80) continue; seen.add(key); rows.push({ action: p.shortcutKey, displayName: p.displayName || null, text }); }
  out.tabs[name] = rows; }
return out;

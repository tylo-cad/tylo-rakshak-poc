#!/usr/bin/env node
/*
 * बटन-जाँच: ऐप का हर बटन एक-एक करके दबाकर देखना कि वही हुआ जो होना चाहिए।
 * नतीजा results/button_check.md में (हर बटन: क्या होना चाहिए, क्या हुआ, सही या गलत)।
 *
 *   node tools/button_check.js            वेब-ऐप: कंप्यूटर के Edge या Chrome में (headless), फोन के आकार (360 पिक्सल) में
 *   node tools/button_check.js --android  Android ऐप: चालू emulator या USB से जुड़े फोन में (adb), debug APK, परीक्षण मोड चालू
 *
 * कोई npm पैकेज नहीं: Node 22 या नया (fetch और WebSocket अंदर से), और Chrome DevTools Protocol।
 * सावधानी: कोई असली SMS या कॉल नहीं जाती। वेब में sms: और tel: लिंक केवल पकड़े जाते हैं, खुलते नहीं।
 * OpenStreetMap पर कोई अनुरोध नहीं जाता: Nominatim और Overpass के जवाब नकली (बाँदा, NH 35) दिए जाते हैं।
 * Android में केवल नकली नंबर 9000000001 सहेजा जाता है; emulator का SMS और कॉल emulator के अंदर ही रहता है।
 */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { spawn, execFileSync } = require('child_process');
const I = require('../src/i18n.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'results', 'button_check.md');
const ANDROID = process.argv.includes('--android');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (k, v) => I.t('hi', k, v);
const FAKE = '9000000001';

// ---------- नतीजे ----------
const rows = [];
let lastScreen = '';
async function check(screen, button, expect, fn) {
  let ok = false, got = '';
  try { const r = await fn(); ok = !!r.ok; got = r.got; } catch (e) { ok = false; got = 'गलती: ' + (e && e.message ? e.message : String(e)); }
  rows.push({ screen, button, expect, got, ok });
  if (screen !== lastScreen) { console.log('\n# ' + screen); lastScreen = screen; }
  console.log((ok ? 'PASS  ' : 'FAIL  ') + button + ' → ' + got);
  return ok;
}
const R = (ok, got) => ({ ok: !!ok, got: String(got) });

// ---------- नकली OpenStreetMap जवाब (असली सर्वर पर बोझ नहीं) और कंप्यूटर पर नकली गति-सेंसर ----------
const NOM = {
  category: 'highway', type: 'trunk', name: 'बाँदा-कानपुर मार्ग',
  address: { road: 'बाँदा-कानपुर मार्ग', suburb: 'अतर्रा चुंगी', city: 'बाँदा', state_district: 'बाँदा', state: 'उत्तर प्रदेश' },
  namedetails: { name: 'बाँदा-कानपुर मार्ग', ref: 'NH35' }, extratags: {},
};
const OVP = { elements: [
  { type: 'node', lat: 25.4790, lon: 80.3359, tags: { amenity: 'hospital', name: 'परीक्षण अस्पताल', phone: '+91 5192 000000', emergency: 'yes' } },
  { type: 'node', lat: 25.4850, lon: 80.3359, tags: { amenity: 'hospital', name: 'दूसरा परीक्षण अस्पताल' } },
] };
const INJECT = `(() => {
  window.__mockOff = /[?&]mockoff=1/.test(location.search); window.__blobs = 0;
  const of = window.fetch.bind(window);
  window.fetch = function (u, o) {
    const s = String(u && u.url ? u.url : u);
    const j = (x) => Promise.resolve(new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } }));
    if (/nominatim|overpass/.test(s)) {
      if (window.__mockOff) return Promise.reject(new TypeError('Failed to fetch')); // "इंटरनेट नहीं"
      return /nominatim/.test(s) ? j(${JSON.stringify(NOM)}) : j(${JSON.stringify(OVP)});
    }
    return of(u, o);
  };
  const cu = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs++; return cu(b); };
  window.open = ((wo) => function (u) { window.__opened = (window.__opened || []).concat(String(u)); return null; })(window.open);
  ${ANDROID ? '' : `if (typeof DeviceMotionEvent !== 'undefined') setInterval(() => { try { window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0.1, y: 0.2, z: 9.8 }, interval: 20 })); } catch (e) {} }, 40);`}
})();`;

// ---------- Chrome DevTools Protocol ----------
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = {}; const errs = []; const navs = []; const listeners = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
    if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Page.frameRequestedNavigation') navs.push(d.params.url);
    listeners.forEach((f) => f(d));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result ? r.result.result.value : undefined;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { ws, send, ev, errs, navs, listeners, close: () => { try { ws.close(); } catch (e) {} } };
}

// ---------- वेब: छोटा सर्वर और headless ब्राउज़र ----------
function serve() {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}
function findBrowser() {
  const c = [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p));
}
async function openBrowser(port) {
  const exe = findBrowser();
  if (!exe) throw new Error('Edge या Chrome नहीं मिला (BROWSER में रास्ता दें)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tylo-btn-'));
  const p = spawn(exe, ['--headless=new', '--disable-gpu', '--use-fake-device-for-media-stream', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--window-size=400,900', 'about:blank'], { stdio: 'ignore' });
  let tabs = [];
  for (let i = 0; i < 80; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.find((t) => t.type === 'page')) break; } catch (e) {} await sleep(250); }
  const tab = tabs.find((t) => t.type === 'page');
  const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  return { proc: p, dir, pageWs: tab.webSocketDebuggerUrl, browserWs: ver.webSocketDebuggerUrl };
}

// ---------- Android: adb ----------
const ADB = (() => {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : path.join(os.homedir(), 'Android', 'Sdk'));
  const exe = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return fs.existsSync(exe) ? exe : 'adb';
})();
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 });
const PKG = 'in.tylo.rakshak';
const topAct = () => { const m = /(?:topResumedActivity|mResumedActivity)[^\n]*?\s([\w.]+)\/([\w.$]+)/.exec(adb('shell', 'dumpsys', 'activity', 'activities')); return m ? m[1] + '/' + m[2] : ''; };
async function waitTop(re, ms) { const t0 = Date.now(); let a = ''; while (Date.now() - t0 < ms) { a = topAct(); if (re.test(a)) return a; await sleep(500); } return a; }
function uiNodes() {
  let x = '';
  for (let i = 0; i < 3 && !x.includes('<node'); i++) { try { adb('shell', 'uiautomator', 'dump', '/sdcard/tylo_ui.xml'); x = adb('shell', 'cat', '/sdcard/tylo_ui.xml'); } catch (e) {} }
  const out = []; const re = /<node [^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g; let m;
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
  while ((m = re.exec(x))) out.push({ text: un(m[1]), x: (+m[2] + +m[4]) >> 1, y: (+m[3] + +m[5]) >> 1 });
  return out;
}
async function tapText(text, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const n = uiNodes().find((z) => z.text === text || z.text.startsWith(text));
    if (n) { adb('shell', 'input', 'tap', String(n.x), String(n.y)); return true; }
    await sleep(700);
  }
  return false;
}
/**
 * चलती गिनती वाली स्क्रीन पर (Android 9) uiautomator पढ़ ही नहीं पाता ("could not get idle state"):
 * तब `dumpsys activity top` के view-पेड़ से उस स्क्रीन का n-वाँ बटन ढूँढकर दबाना।
 */
function tapNthButton(act, n) {
  const lines = adb('shell', 'dumpsys', 'activity', 'top').split('\n');
  const a = lines.findIndex((l) => l.includes('ACTIVITY ' + PKG + '/.' + act)); if (a < 0) return false;
  const stack = []; let seen = 0;
  for (let i = a + 1; i < lines.length && !/^\s*ACTIVITY /.test(lines[i]); i++) {
    const m = /^(\s*)([\w.$]+)\{[^}]*?\s(-?\d+),(-?\d+)-(-?\d+),(-?\d+)/.exec(lines[i]); if (!m) continue;
    const ind = m[1].length; while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
    const px = stack.length ? stack[stack.length - 1].x : 0, py = stack.length ? stack[stack.length - 1].y : 0;
    const x = px + +m[3], y = py + +m[4];
    stack.push({ ind, x, y });
    if (/widget\.Button$/.test(m[2]) && seen++ === n) {
      adb('shell', 'input', 'tap', String(x + ((+m[5] - +m[3]) >> 1)), String(y + ((+m[6] - +m[4]) >> 1)));
      return true;
    }
  }
  return false;
}
/** emulator में चल रही कॉल काटना (परीक्षण मोड में परिवार के नकली नंबर पर कॉल जाती है) */
function endEmuCalls() {
  try { const l = adb('emu', 'gsm', 'list'); (l.match(/[+\d]{6,}/g) || []).forEach((num) => { try { adb('emu', 'gsm', 'cancel', num); } catch (e) {} }); } catch (e) {}
}
async function androidPage() {
  const pid = adb('shell', 'pidof', PKG).trim().split(/\s+/)[0];
  if (!pid) throw new Error('ऐप चालू नहीं');
  const sock = adb('shell', 'cat', '/proc/net/unix').split('\n').map((l) => (/@(webview_devtools_remote_\d+)/.exec(l) || [])[1]).filter(Boolean);
  const name = sock.find((s) => s.endsWith('_' + pid)) || sock[0];
  if (!name) throw new Error('WebView की जाँच-कड़ी नहीं मिली (debug APK चाहिए)');
  adb('forward', 'tcp:9339', 'localabstract:' + name);
  let tabs = [];
  for (let i = 0; i < 40; i++) { try { tabs = await (await fetch('http://127.0.0.1:9339/json')).json(); if (tabs.length) break; } catch (e) {} await sleep(300); }
  const tab = tabs.find((t) => t.type === 'page') || tabs[0];
  return tab.webSocketDebuggerUrl;
}

// ---------- पेज पर छोटे काम ----------
function helpers(P) {
  const q = (s) => JSON.stringify(s);
  return {
    click: (sel) => P.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return 'missing'; el.click(); return 'ok'; })()`),
    visible: (sel) => P.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); return !!(el.offsetParent || el.getClientRects().length) && r.width > 0 && r.height > 0; })()`),
    text: (sel) => P.ev(`(() => { const el = document.querySelector(${q(sel)}); return el ? el.textContent.trim() : null; })()`),
    st: () => P.ev('TYLO_APP.state()'),
    toast: () => P.ev(`(() => { const el = document.getElementById('toast'); return el.hidden ? '' : el.textContent; })()`),
    logKeys: () => P.ev(`JSON.parse(localStorage.getItem('tylo_events') || '[]').map((e) => e.k)`),
    set: (sel, v) => P.ev(`(() => { const el = document.querySelector(${q(sel)}); el.value = ${q(v)}; el.dispatchEvent(new Event('input')); return true; })()`),
    brand5: async () => { for (let i = 0; i < 5; i++) await P.ev(`document.getElementById('brandBtn').click()`); },
    waitFor: async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await P.ev(expr)) return true; await sleep(150); } return false; },
  };
}

// ---------- जाँचें, जो वेब और Android, दोनों में एक जैसी हैं ----------
async function commonChecks(P, H, ext) {
  const S = 'ऊपर की पट्टी';
  await check(S, '"भाषा" बटन', 'भाषा की सूची खुले', async () => { await H.click('#langBtn'); return R(!(await P.ev(`document.getElementById('langMenu').hidden`)), 'सूची खुली'); });
  await check(S, 'भाषा-सूची में "English"', 'पूरा ऐप तुरंत English में', async () => { await H.click('#langMenu [data-lang="en"]'); const s = await H.st(); return R(s.lang === 'en' && (await H.text('#tabs [data-tab="home"] span')) === I.t('en', 'tab_home'), 'भाषा ' + s.lang + ', होम टैब "' + (await H.text('#tabs [data-tab="home"] span')) + '"'); });
  for (const c of ['bn', 'mr', 'ta', 'hi']) {
    await check(S, 'भाषा-सूची में ' + I.LANGS.find((l) => l.code === c).name, 'ऐप ' + c + ' में', async () => { await H.click('#langBtn'); await H.click(`#langMenu [data-lang="${c}"]`); const s = await H.st(); return R(s.lang === c && (await H.text('#tabs [data-tab="home"] span')) === I.t(c, 'tab_home'), 'भाषा ' + s.lang); });
  }
  for (const [tab, name] of [['home', 'होम'], ['guard', 'यात्रा'], ['setup', 'संपर्क'], ['rv', 'राहवीर'], ['log', 'लॉग']]) {
    await check('नीचे के टैब', 'टैब "' + name + '"', '"' + name + '" स्क्रीन खुले', async () => { await H.click(`#tabs [data-tab="${tab}"]`); const s = await H.st(); return R(s.cur === tab, 'खुली: ' + s.cur); });
  }

  // संपर्क: जाँच और सहेजना
  await H.click('#tabs [data-tab="setup"]');
  await check('संपर्क', '"सहेजें" (कोई नंबर नहीं)', 'गलती: कम से कम एक नंबर', async () => {
    for (let i = 0; i < 5; i++) { await H.set('#cn' + i, ''); await H.set('#cp' + i, ''); }
    await H.click('#saveSetup'); const e = await H.text('#setupErr'); return R(e.includes(T('err_need_one')), e);
  });
  await check('संपर्क', '"सहेजें" (गलत नंबर 12345)', 'गलती: नंबर 1 गलत', async () => { await H.set('#cp0', '12345'); await H.click('#saveSetup'); const e = await H.text('#setupErr'); return R(e.includes(T('err_phone', { i: 1 })), e); });
  await check('संपर्क', '"सहेजें" (नकली नंबर ' + FAKE + ')', 'सहेजा जाए, सूचना, होम खुले', async () => {
    await H.set('#cn0', 'परीक्षण'); await H.set('#cp0', FAKE); await H.click('#saveSetup');
    const s = await H.st(); const saved = await P.ev(`(JSON.parse(localStorage.getItem('tylo_profile')||'{}').contacts||[]).map((c) => c.p)[0]`);
    return R(s.cur === 'home' && saved === FAKE, 'खुली: ' + s.cur + ', सहेजा नंबर: ' + saved);
  });
  await H.click('#tabs [data-tab="setup"]');
  await check('संपर्क', '"परीक्षण SMS"', 'पहले नंबर पर SMS ऐप खुले (परीक्षण शब्द भरे)', async () => ext('#testSms', 'sms'));

  // गति की सेटिंग
  await check('संपर्क', '"गति की सेटिंग सहेजें" (बाइक 10)', 'गलती: 20 से 150 के बीच', async () => { await H.set('#spBike', '10'); await H.click('#spSave'); const e = await H.text('#spErr'); return R(e === T('sp_bad'), e); });
  await check('संपर्क', '"गति की सेटिंग सहेजें" (बाइक 55)', 'सहेजी जाए', async () => { await H.set('#spBike', '55'); await H.click('#spSave'); const c = await P.ev('TYLO_APP.speedCfg()'); return R(c.bike === 55 && (await H.text('#spErr')) === '', 'बाइक सीमा ' + c.bike); });
  await check('संपर्क', '"गति की चेतावनी चालू" (बंद करना)', 'चेतावनी बंद, लॉग में दर्ज', async () => { await H.click('#spOn'); const c = await P.ev('TYLO_APP.speedCfg()'); return R(c.on === false, 'चालू: ' + c.on); });
  await check('संपर्क', '"गति की चेतावनी चालू" (फिर चालू, बाइक 60)', 'चेतावनी चालू', async () => { await H.set('#spBike', '60'); await H.click('#spOn'); const c = await P.ev('TYLO_APP.speedCfg()'); return R(c.on === true && c.bike === 60, 'चालू: ' + c.on + ', बाइक ' + c.bike); });

  // राहवीर कार्ड (दुर्घटना नहीं हुई)
  await check('राहवीर', 'टैब "राहवीर" (दुर्घटना नहीं)', 'ऊपर "यह आपका राहवीर कार्ड है…", और परिवार के कॉल-बटन', async () => {
    await H.click('#tabs [data-tab="rv"]');
    const note = await H.visible('#rvCardNote'); const n = await P.ev(`document.querySelectorAll('#rvContacts a[href^="tel:"]').length`);
    return R(note && n >= 1, 'सूचना ' + (note ? 'दिखी' : 'नहीं') + ', कॉल-बटन ' + n);
  });
  await check('राहवीर', '"परिवार को कॉल" बटन', 'उस नंबर का फोन/डायलर खुले', async () => ext('#rvContacts a', 'tel'));

  // लॉग
  await check('लॉग', '"सारे परीक्षण चलाएँ"', 'तालिका: दुर्घटना और गड्ढा, दोनों ✅', async () => { await H.click('#tabs [data-tab="log"]'); await P.ev(`document.body.classList.add('tour')`); await H.click('#runAll'); const t = await H.text('#resT'); await P.ev(`document.body.classList.remove('tour')`); return R((t.match(/✅/g) || []).length === 2, (t.match(/✅/g) || []).length + ' ✅'); });
  await check('लॉग', '"लॉग सहेजें"', 'JSON फ़ाइल बने', async () => { const b0 = await P.ev('window.__blobs'); await H.click('#logSave'); const b1 = await P.ev('window.__blobs'); return R(b1 === b0 + 1, 'फ़ाइल ' + (b1 - b0)); });
}

// ---------- वेब ----------
async function runWeb() {
  const srv = await serve(); const port = srv.address().port;
  const B = await openBrowser(9400 + Math.floor(Math.random() * 300));
  const browser = await connect(B.browserWs);
  const P = await connect(B.pageWs); const H = helpers(P);
  const origin = `http://127.0.0.1:${port}`;
  await P.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
  await browser.send('Browser.setPermission', { origin, permission: { name: 'geolocation' }, setting: 'granted' });
  await browser.send('Browser.setPermission', { origin, permission: { name: 'notifications' }, setting: 'denied' });
  await P.send('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
  await P.send('Emulation.setGeolocationOverride', { latitude: 25.4762, longitude: 80.3359, accuracy: 8 });
  await P.send('Page.navigate', { url: origin + '/index.html' });
  await H.waitFor(`!!window.TYLO_APP`, 10000);
  const ext = async (sel, scheme) => {
    const n0 = P.navs.length; const o0 = await P.ev('(window.__opened||[]).length');
    const r = await H.click(sel); await sleep(400);
    const nav = P.navs.slice(n0).concat((await P.ev('(window.__opened||[])')).slice(o0));
    const hit = nav.find((u) => u.startsWith(scheme + ':') || (scheme === 'https' && u.startsWith('https:')));
    return R(r === 'ok' && hit, r !== 'ok' ? 'बटन नहीं मिला' : hit ? 'खुला: ' + hit.slice(0, 70) + (hit.length > 70 ? '…' : '') : 'कुछ नहीं खुला');
  };

  // स्प्लैश, भाषा, अनुमति-कार्ड
  await check('शुरुआत', 'स्प्लैश (छूना)', 'स्प्लैश तुरंत हटे', async () => { await H.click('#splash'); await sleep(200); return R(!(await P.ev(`!!document.getElementById('splash')`)), 'हटा'); });
  await check('भाषा चुनें', '"English"', 'बटन चुना जाए, स्क्रीन English में', async () => { await H.click('#langList [data-lang="en"]'); return R((await H.st()).lang === 'en', (await H.text('#s-lang h2'))); });
  await check('भाषा चुनें', '"हिंदी"', 'स्क्रीन हिंदी में', async () => { await H.click('#langList [data-lang="hi"]'); return R((await H.st()).lang === 'hi', (await H.text('#s-lang h2'))); });
  await check('भाषा चुनें', '"आगे बढ़ें"', 'होम खुले, फिर अनुमति-कार्ड', async () => { await H.click('#langGo'); await H.waitFor(`!document.getElementById('permModal').hidden`, 6000); const s = await H.st(); return R(s.cur === 'home' && s.flow, 'होम, कार्ड: ' + (s.flow ? s.flow.k : 'नहीं')); });
  await check('अनुमति-कार्ड', '"अनुमति दें" (माइक)', 'माइक माँगा जाए; मना होने पर रास्ता और "आगे बढ़ें"', async () => {
    await H.click('#pmAllow'); await H.waitFor(`TYLO_APP.state().flow && TYLO_APP.state().flow.mode !== 'busy'`, 6000);
    const s = await H.st(); return R(s.flow && (s.flow.mode === 'denied' || s.flow.mode === 'na' || s.flow.k === 'notif'), 'स्थिति: ' + JSON.stringify(s.flow) + ', माइक ' + s.perm.mic);
  });
  await check('अनुमति-कार्ड', '"आगे बढ़ें" (वैकल्पिक अनुमति)', 'अगला कार्ड; सूचना पहले से मना हो तो कार्ड बंद और होम पर पीली चेतावनी', async () => {
    const pre = (await H.st()).perm.notif; await H.click('#pmContinue'); await sleep(300); const s = await H.st();
    const w = await P.ev(`document.querySelectorAll('#homeWarn .warn').length`);
    if (s.flow && s.flow.k === 'notif') { await H.click('#pmContinue'); await sleep(300); }
    return R((s.flow && s.flow.k === 'notif') || (!s.flow && pre !== 'wait' && w >= 1), s.flow ? 'कार्ड: ' + s.flow.k : 'कार्ड बंद (सूचना पहले से: ' + pre + '), चेतावनियाँ ' + w);
  });
  await check('होम', 'पीली चेतावनी का "ठीक करें" (सूचना)', 'उसी अनुमति का कार्ड खुले, "बंद करें" दिखे', async () => { await H.click('#homeWarn [data-warn="notif"]'); await sleep(200); const s = await H.st(); return R(s.flow && s.flow.k === 'notif' && (await H.visible('#pmClose')), 'कार्ड: ' + (s.flow ? s.flow.k : 'नहीं')); });
  await check('अनुमति-कार्ड', '"अनुमति दें" (सूचना, मना)', 'मना होने पर कारण और सेटिंग का रास्ता', async () => { await H.click('#pmAllow'); await H.waitFor(`TYLO_APP.state().flow && TYLO_APP.state().flow.mode === 'denied'`, 6000); return R(await H.visible('#pmDenied'), 'स्थिति: ' + JSON.stringify((await H.st()).flow)); });
  await check('अनुमति-कार्ड', '"फिर जाँचें"', 'फिर से जाँच; अब भी मना', async () => { await H.click('#pmRecheck'); await H.waitFor(`TYLO_APP.state().flow && TYLO_APP.state().flow.mode === 'denied'`, 6000); const s = await H.st(); return R(s.flow && s.flow.mode === 'denied', 'स्थिति: ' + (s.flow ? s.flow.mode : 'बंद')); });
  await check('अनुमति-कार्ड', '"बंद करें"', 'कार्ड बंद', async () => { await H.click('#pmClose'); return R(!(await H.st()).flow, 'बंद'); });
  await check('होम', 'पीली चेतावनी "संपर्क जोड़ें"', 'संपर्क स्क्रीन खुले', async () => { await H.click('#homeWarn [data-warn="setup"]'); return R((await H.st()).cur === 'setup', 'खुली: ' + (await H.st()).cur); });

  // "डेमो देखें": बिना संपर्क के भी कहीं न अटके
  await H.click('#tabs [data-tab="home"]');
  await check('डेमो देखें (टूर)', '"डेमो देखें"', 'क्रम-पट्टी और "अगला"; पहली स्क्रीन अनुमति', async () => { await H.click('#tourBtn'); const s = await H.st(); return R(s.cur === 'perm' && (await H.visible('#nextBtn')), 'स्क्रीन: ' + s.cur); });
  await check('डेमो देखें (टूर)', 'अनुमति स्क्रीन: "ठीक करें" (लोकेशन)', 'लोकेशन का कार्ड खुले; मिली हो तो बंद हो जाए', async () => { await H.click('[data-fix="gps"]'); await sleep(200); await H.click('#pmAllow'); await H.waitFor(`!TYLO_APP.state().flow`, 6000); return R(!(await H.st()).flow, 'कार्ड बंद, लोकेशन ' + (await H.st()).perm.gps); });
  const seq = [];
  await check('डेमो देखें (टूर)', '"अगला" हर स्क्रीन पर (बिना संपर्क; पहरे पर दो बार)', 'अनुमति → होम → संपर्क → यात्रा → (एक बार दुर्घटना-नमूना) → अलार्म → मदद → राहवीर → लॉग → होम; कहीं न अटके', async () => {
    await P.ev(`localStorage.setItem('tylo_profile_bak', localStorage.getItem('tylo_profile'))`);
    const crash0 = (await H.logKeys()).filter((k) => k === 'ev_crash').length;
    for (let i = 0; i < 30 && !(seq.includes('log') && seq[seq.length - 1] === 'home'); i++) {
      const s = await H.st(); if (seq[seq.length - 1] !== s.cur) seq.push(s.cur);
      if (seq.includes('log') && s.cur === 'home') break;
      await H.click('#nextBtn'); if (s.cur === 'guard') await H.click('#nextBtn'); // पहरे पर दो बार जल्दी-जल्दी: नमूना फिर भी एक ही बार
      await sleep(s.cur === 'guard' ? 3600 : 400);
    }
    const crashes = (await H.logKeys()).filter((k) => k === 'ev_crash').length - crash0;
    const want = 'perm,home,setup,guard,alarm,help,rv,log,home';
    return R(seq.join(',') === want && crashes === 1, seq.join(' → ') + '; दुर्घटना-नमूना ' + crashes + ' बार');
  });
  await check('डेमो देखें (टूर)', 'संपर्क स्क्रीन: "सहेजें" (नकली नंबर ' + FAKE + ')', 'सहेजा जाए और यात्रा-पहरा स्क्रीन खुले', async () => {
    await H.click('#steps [data-id="setup"]'); await H.set('#cn0', 'परीक्षण'); await H.set('#cp0', FAKE); await H.click('#saveSetup');
    return R((await H.st()).cur === 'guard', 'खुली: ' + (await H.st()).cur);
  });
  await check('डेमो देखें (टूर)', '"पिछला"', 'पिछली स्क्रीन', async () => { await H.click('#steps [data-id="guard"]'); await H.click('#prevBtn'); return R((await H.st()).cur === 'setup', 'खुली: ' + (await H.st()).cur); });
  await check('डेमो देखें (टूर)', 'क्रम-पट्टी का बटन "6. मदद"', 'वही स्क्रीन', async () => { await H.click('#steps [data-id="help"]'); return R((await H.st()).cur === 'help', 'खुली: ' + (await H.st()).cur); });
  await check('यात्रा (टूर में)', '"गड्ढा: नमूना चलाएँ"', 'असली इंजन: अलार्म नहीं, कारण दिखे', async () => { await H.click('#steps [data-id="guard"]'); await H.click('[data-replay="bike_pothole"]'); await sleep(3800); const s = await H.st(); return R(!s.alarm && (await H.text('#replayS')).length > 0, await H.text('#replayS')); });
  await check('यात्रा (टूर में)', '"दुर्घटना: नमूना चलाएँ"', 'अलार्म और 15 की गिनती', async () => { await H.click('[data-replay="bike_crash_freefall"]'); await H.waitFor('TYLO_APP.state().alarm', 6000); return R((await H.st()).cur === 'alarm', 'स्क्रीन: ' + (await H.st()).cur + ', गिनती ' + (await H.text('#count'))); });
  await check('अलार्म', '"मैं ठीक हूँ — रद्द करें"', 'अलार्म रुके, यात्रा स्क्रीन, लॉग में "रद्द"', async () => { await H.click('#cancelBtn'); const s = await H.st(); return R(!s.alarm && s.cur === 'guard' && (await H.logKeys())[0] === 'ev_cancel', 'स्क्रीन: ' + s.cur + ', लॉग: ' + (await H.logKeys())[0]); });
  await check('अलार्म', '"अभी मदद भेजें"', 'गिनती रोककर तुरंत मदद: राहवीर पूरी स्क्रीन', async () => { await H.click('[data-replay="bike_crash_freefall"]'); await H.waitFor('TYLO_APP.state().alarm', 6000); await H.click('#sendNow'); const s = await H.st(); return R(!s.alarm && s.cur === 'rv' && s.rv, 'स्क्रीन: ' + s.cur + ', राहवीर-मोड ' + s.rv); });
  await check('राहवीर (पूरी स्क्रीन)', '"मैं मदद कर रहा/रही हूँ"', 'आवाज़ और कंपन बंद, समय दिखे, लॉग', async () => { await H.click('#rvAck'); const s = await H.st(); return R(!s.rvPulse && (await H.visible('#rvAckS')), (await H.text('#rvAckS'))); });
  await check('राहवीर (पूरी स्क्रीन)', '1033 / 112 / 108 बटन', 'उस नंबर का डायलर खुले (राष्ट्रीय राजमार्ग पर 1033 सबसे ऊपर)', async () => {
    await H.waitFor(`TYLO_APP.state().help && TYLO_APP.state().help.road`, 6000);
    const first = await P.ev(`document.querySelector('#rvLines .hl a') && document.querySelector('#rvLines .hl a').getAttribute('href')`);
    const r = await ext('#rvLines .hl a', 'tel'); return R(r.ok && first === 'tel:1033', 'पहला: ' + first + '; ' + r.got);
  });
  await check('राहवीर (पूरी स्क्रीन)', '"सबको SMS भेजें"', 'संदेश भरा SMS ऐप खुले', async () => ext('#rvSms', 'sms'));
  await check('राहवीर (पूरी स्क्रीन)', 'अस्पताल: "कॉल करें"', 'अस्पताल का नंबर डायलर में', async () => { await H.waitFor(`document.querySelector('#rvHosp a[href^="tel:"]')`, 6000); return ext('#rvHosp a[href^="tel:"]', 'tel'); });
  await check('राहवीर (पूरी स्क्रीन)', 'अस्पताल: "रास्ता"', 'Google Maps में रास्ता (नई खिड़की)', async () => { const h = await P.ev(`(document.querySelector('#rvHosp a[target]') || {}).href`); return R(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=25\.\d+,80\.\d+$/.test(h || ''), h || 'कड़ी नहीं'); });
  await check('राहवीर (पूरी स्क्रीन)', '"e-RaktKosh" कड़ी', 'सरकारी e-RaktKosh पेज', async () => { const h = await P.ev(`document.getElementById('rvRakt').href`); return R(/eraktkosh\.mohfw\.gov\.in/.test(h), h); });
  await check('राहवीर (पूरी स्क्रीन)', '"पूरा संदेश देखें"', 'मदद स्क्रीन', async () => { await H.click('#rvMsg'); return R((await H.st()).cur === 'help', 'खुली: ' + (await H.st()).cur); });
  await check('मदद', 'संपर्क: "SMS भेजें"', 'उस संपर्क को संदेश भरा SMS', async () => ext('#helpContacts a[href^="sms:"]', 'sms'));
  await check('मदद', 'संपर्क: "कॉल करें"', 'उस संपर्क का डायलर', async () => ext('#helpContacts a[href^="tel:"]', 'tel'));
  await check('मदद', '"सबको SMS भेजें"', 'सब संपर्कों को SMS', async () => ext('#smsAll', 'sms'));
  await check('मदद', '"शेयर करें"', 'फोन का शेयर, न हो तो WhatsApp', async () => { await H.click('#shareBtn'); await sleep(1600); const n = P.navs.concat(await P.ev('window.__opened||[]')); const last = n.slice(-1)[0] || ''; return R(/wa\.me|^sms:/.test(last), 'फोन का शेयर न होने पर (headless ब्राउज़र) खुला: ' + last.slice(0, 40) + '…'); });
  await check('मदद', '"राहवीर स्क्रीन खोलें"', 'राहवीर पूरी स्क्रीन', async () => { await H.click('#openRv'); return R((await H.st()).cur === 'rv', 'खुली: ' + (await H.st()).cur); });
  await check('राहवीर (पूरी स्क्रीन)', '"राहवीर मोड से बाहर"', 'होम', async () => { await H.click('#rvExit'); const s = await H.st(); return R(s.cur === 'home' && !s.rv, 'खुली: ' + s.cur); });
  await check('डेमो देखें (टूर)', '"बंद करें"', 'टूर बंद, नीचे के टैब', async () => { await H.click('#tourBtn'); await H.click('#tourClose'); return R(!(await P.ev(`document.body.classList.contains('tour')`)) && (await H.visible('#tabs')), 'टैब दिखे'); });

  // होम के बटन (असली मोड)
  await check('होम', '"यात्रा शुरू करें"', 'यात्रा स्क्रीन, पहरा, स्क्रीन जगी रहे', async () => { await H.click('#tripBtn'); await sleep(300); const s = await H.st(); return R(s.cur === 'guard' && s.tripOn, 'स्क्रीन ' + s.cur + ', यात्रा ' + s.tripOn); });
  await check('यात्रा', 'गति-चेतावनी (बाइक, 72 km/h, 12 सेकंड)', '10 सेकंड बाद एक बार "गति कम करें, अभी 72 km/h" और लॉग; 2 मिनट तक दोबारा नहीं', async () => {
    const t0 = Date.now(); let lat = 25.4762; let warned = null;
    for (let i = 0; i < 18; i++) {
      lat += 20 / 111320; // 20 मीटर प्रति सेकंड = 72 km/h
      await P.send('Emulation.setGeolocationOverride', { latitude: lat, longitude: 80.3359, accuracy: 6, speed: 20 });
      await sleep(1000);
      const tt = await H.toast(); if (!warned && tt.includes(T('speed_warn', { v: 72 }).split(',')[0])) warned = { s: Math.round((Date.now() - t0) / 1000), t: tt };
    }
    const n = (await H.logKeys()).filter((k) => k === 'ev_speed').length;
    return R(warned && n === 1 && warned.s >= 10, warned ? '"' + warned.t + '", ' + warned.s + ' सेकंड पर; लॉग में ' + n + ' बार' : 'चेतावनी नहीं आई; लॉग में ' + n);
  });
  await check('यात्रा', '"मुझे मदद चाहिए (SOS)"', 'मदद स्क्रीन, अपने-आप भेजा संदेश', async () => { await H.click('#sosBtn'); const s = await H.st(); return R(s.cur === 'help' && s.help.kind === 'sos', 'स्क्रीन ' + s.cur); });
  await check('यात्रा', '"रिकॉर्ड शुरू" / "रोकें"', 'रिकॉर्ड चले और रुके, नमूनों की गिनती', async () => { await H.click('#tabs [data-tab="guard"]'); await H.click('#recBtn'); await sleep(1500); await H.click('#recBtn'); const t = await H.text('#recS'); return R(/\d/.test(t), t); });
  await check('यात्रा', '"रिकॉर्ड सहेजें"', 'JSON फ़ाइल बने', async () => { const b0 = await P.ev('window.__blobs'); await H.click('#recSave'); return R((await P.ev('window.__blobs')) === b0 + 1, 'फ़ाइल ' + ((await P.ev('window.__blobs')) - b0)); });
  await check('होम', '"राहवीर कार्ड"', 'राहवीर कार्ड', async () => { await H.click('#tabs [data-tab="home"]'); await H.click('#rvBtn'); return R((await H.st()).cur === 'rv', 'खुली: ' + (await H.st()).cur); });
  await check('होम', '"मुझे मदद चाहिए"', 'मदद स्क्रीन', async () => { await H.click('#tabs [data-tab="home"]'); await H.click('#homeSos'); return R((await H.st()).cur === 'help', 'खुली: ' + (await H.st()).cur); });

  await commonChecks(P, H, ext);
  await check('लॉग', '"लॉग साफ़ करें"', 'लॉग खाली', async () => { await H.click('#logClear'); return R((await H.logKeys()).length === 0, 'घटनाएँ ' + (await H.logKeys()).length); });

  // डेमो मोड
  const realBefore = await P.ev(`localStorage.getItem('tylo_profile')`);
  await check('डेमो मोड', '"रक्षक" नाम 5 बार', 'डेमो मोड, नमूना-प्रोफ़ाइल (डेमो यूज़र, B+, 2 नकली नंबर)', async () => { await H.brand5(); const p = await P.ev('TYLO_APP.profile()'); const s = await H.st(); return R(s.demo && p.name === T('demo_name') && p.blood === 'B+' && p.contacts.filter((c) => c.p).map((c) => c.p).join(',') === '9999999999,8888888888', p.name + ', ' + p.blood + ', ' + p.contacts.filter((c) => c.p).map((c) => c.p).join(', ')); });
  await check('डेमो मोड', 'होम: "पूरा डेमो चलाएँ"', 'साफ़ और सबसे ऊपर दिखे', async () => { await H.click('#tabs [data-tab="home"]'); const top = await P.ev(`document.getElementById('autoDemoCard').getBoundingClientRect().top < document.querySelector('#s-home h1').getBoundingClientRect().top`); return R((await H.visible('#autoDemoBtn')) && top, top ? 'सबसे ऊपर' : 'नीचे'); });
  await check('डेमो मोड', 'संपर्क: "सहेजें"', 'केवल memory में; असली प्रोफ़ाइल न बदले', async () => { await H.click('#tabs [data-tab="setup"]'); const note = await H.visible('#setupDemo'); await H.click('#saveSetup'); const after = await P.ev(`localStorage.getItem('tylo_profile')`); return R(note && after === realBefore, 'सूचना ' + (note ? 'दिखी' : 'नहीं') + ', असली प्रोफ़ाइल ' + (after === realBefore ? 'वैसी ही' : 'बदल गई')); });
  await check('डेमो मोड', 'संपर्क: "परीक्षण SMS"', 'रुके: "कोई असली SMS या कॉल नहीं"', async () => { await H.click('#tabs [data-tab="setup"]'); const n0 = P.navs.length; await H.click('#testSms'); return R(P.navs.length === n0 && (await H.toast()) === T('demo_blocked'), (await H.toast())); });
  await check('डेमो मोड', '"पूरा डेमो चलाएँ"', 'लगभग 70 सेकंड: पहरा → NH 35 → गड्ढा → दुर्घटना → अलार्म 15 → संदेश → 1033/112/108 → अस्पताल → राहवीर → लॉग; हर कदम पर ऊपर पंक्ति; कोई SMS या कॉल नहीं', async () => {
    await H.click('#tabs [data-tab="home"]'); const n0 = P.navs.length; const t0 = Date.now();
    await H.click('#autoDemoBtn');
    const saw = []; const scr = []; let alarmMax = 0, roadNH = false;
    while (Date.now() - t0 < 100000) {
      const s = await H.st(); const d = await H.text('#demoText');
      if (d && saw[saw.length - 1] !== d) saw.push(d);
      if (scr[scr.length - 1] !== s.cur) scr.push(s.cur);
      if (s.alarm) alarmMax = Math.max(alarmMax, +(await H.text('#count')));
      if (s.curRoad && s.curRoad.cls === 'nh') roadNH = true;
      if (!s.auto && Date.now() - t0 > 3000) break;
      await sleep(250);
    }
    const secs = await P.ev('window.TYLO_LAST_DEMO_SECONDS');
    const order = ['d_intro', 'd_guard', 'd_road', 'd_pothole', 'd_pothole_ok', 'd_crash', 'd_alarm', 'd_alarm2', 'd_msg', 'd_lines', 'd_hosp', 'd_rv', 'd_rv_ack', 'd_rv2', 'd_log', 'd_done'].map((k) => T(k));
    let j = 0; for (const x of saw) if (x === order[j]) j++;
    const ok = j === order.length && secs >= 60 && secs <= 80 && alarmMax >= 14 && roadNH && P.navs.length === n0 && scr.join(',').includes('guard,alarm,help,rv,log');
    return R(ok, secs + ' सेकंड; ' + j + '/' + order.length + ' कदम क्रम में; स्क्रीनें ' + scr.join(' → ') + '; गिनती ' + alarmMax + ' से; SMS/कॉल ' + (P.navs.length - n0));
  });
  await check('डेमो मोड', 'डेमो-पट्टी: "रोकें"', 'डेमो तुरंत रुके, होम', async () => { await H.click('#autoDemoBtn'); await sleep(2500); await H.click('#demoStop'); const s = await H.st(); return R(!s.auto && s.cur === 'home', 'स्क्रीन ' + s.cur + ', ' + (await H.toast())); });
  await check('डेमो मोड', '"रक्षक" नाम 5 बार (बंद करना)', 'डेमो बंद, असली प्रोफ़ाइल लौटे', async () => { await H.brand5(); const p = await P.ev('TYLO_APP.profile()'); return R(!(await H.st()).demo && p.contacts[0].p === FAKE, 'पहला नंबर ' + p.contacts[0].p); });

  // रात की सलाह: समय-क्षेत्र बदलकर (रात 10 से सुबह 6 के बीच का स्थानीय समय)
  await check('यात्रा', 'रात में "यात्रा शुरू करें"', 'एक बार "रात और कोहरे में गति धीमी रखें", लॉग में', async () => {
    const h = new Date().getUTCHours(); const zones = { '-11': 'Pacific/Pago_Pago', '-10': 'Pacific/Honolulu', '-8': 'America/Los_Angeles', '-5': 'America/Bogota', '-3': 'America/Sao_Paulo', '0': 'Africa/Abidjan', '3': 'Europe/Moscow', '5': 'Asia/Karachi', '8': 'Asia/Shanghai', '9': 'Asia/Tokyo', '12': 'Pacific/Auckland', '14': 'Pacific/Kiritimati' };
    const off = Object.keys(zones).find((o) => { const l = (h + +o + 48) % 24; return l >= 23 || l < 5; });
    await P.send('Emulation.setTimezoneOverride', { timezoneId: zones[off] });
    await P.send('Page.reload'); await H.waitFor('!!window.TYLO_APP', 10000); await sleep(800);
    await H.click('#tripBtn'); await sleep(500);
    const tt = await H.toast(); const n = (await H.logKeys()).filter((k) => k === 'ev_night').length;
    await H.click('#tabs [data-tab="home"]'); await H.click('#tripBtn'); await sleep(300);
    const n2 = (await H.logKeys()).filter((k) => k === 'ev_night').length;
    return R(tt === T('night_warn') && n === 1 && n2 === 1, '"' + tt + '"; लॉग में ' + n2 + ' बार (दूसरी बार दबाने पर भी)');
  });

  // बिना इंटरनेट: नई जगह पर ताज़ा पेज (?demo=1), OpenStreetMap का हर अनुरोध विफल
  await P.send('Emulation.setGeolocationOverride', { latitude: 25.6000, longitude: 80.5000, accuracy: 8 });
  await P.send('Page.navigate', { url: origin + '/index.html?demo=1&mockoff=1' }); await H.waitFor('!!window.TYLO_APP', 10000); await sleep(2500);
  await check('डेमो मोड (इंटरनेट नहीं)', '"मुझे मदद चाहिए"', 'नमूना-सड़क NH 35 और 2 नमूना-अस्पताल, "डेमो डेटा" लिखा; 1033 सबसे ऊपर', async () => {
    await H.click('#tabs [data-tab="home"]'); await H.click('#homeSos');
    await H.waitFor(`TYLO_APP.state().help && TYLO_APP.state().help.road !== undefined && TYLO_APP.state().help.hosp !== undefined`, 8000);
    const s = await H.st(); const road = await H.text('#helpRoad'); const first = await P.ev(`document.querySelector('#helpLines .hl a').getAttribute('href')`);
    const hosp = await H.text('#helpHosp');
    return R(s.help.road && s.help.road.demo && road.includes(T('demo_data')) && first === 'tel:1033' && hosp.includes(T('demo_hosp', { i: 2 })), road + ' · पहला ' + first + ' · अस्पताल: ' + hosp.slice(0, 80) + ' · demo=' + (s.help.road && s.help.road.demo));
  });
  await check('डेमो मोड (इंटरनेट नहीं)', 'मदद: 1033 बटन', 'रुके: डेमो में कोई कॉल नहीं', async () => { const n0 = P.navs.length; await H.click('#helpLines .hl a'); await sleep(300); return R(P.navs.length === n0 && (await H.toast()) === T('demo_blocked'), (await H.toast()) || 'कुछ नहीं'); });
  await check('डेमो मोड (इंटरनेट नहीं)', 'मदद: "सबको SMS भेजें"', 'रुके', async () => { const n0 = P.navs.length; await H.click('#smsAll'); return R(P.navs.length === n0, (await H.toast())); });
  await check('पूरे ऐप में', 'JavaScript गलतियाँ', 'कोई नहीं', async () => R(P.errs.length === 0, P.errs.length ? P.errs.slice(0, 3).join(' | ') : '0'));
  P.close(); browser.close(); try { B.proc.kill(); } catch (e) {} srv.close();
}

// ---------- Android ----------
async function runAndroid() {
  try { adb('root'); } catch (e) {}
  await sleep(2500);
  adb('wait-for-device');
  const sdk = adb('shell', 'getprop', 'ro.build.version.sdk').trim();
  // emulator में लॉक-स्क्रीन अक्सर बंद होती है: उसे चालू (बिना PIN, swipe वाली) करते हैं, ताकि "फोन लॉक" वाली जाँच असली लॉक-स्क्रीन पर हो
  try { adb('shell', 'locksettings', 'set-disabled', 'false'); } catch (e) {}
  const lockOn = (() => { try { return adb('shell', 'locksettings', 'get-disabled').trim() === 'false'; } catch (e) { return false; } })();
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'wm', 'dismiss-keyguard');
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  adb('shell', 'am', 'force-stop', PKG);
  adb('shell', 'am', 'start', '-n', PKG + '/.PermissionGateActivity');
  await check('अनुमति-द्वार (Android)', 'ऐप खुलना', 'ज़रूरी अनुमतियाँ हों तो सीधे ऐप; न हों तो द्वार', async () => { const a = await waitTop(/MainActivity|PermissionGate/, 12000); return R(/MainActivity|PermissionGate/.test(a), a); });
  if (/PermissionGate/.test(topAct())) await tapText(T('g_open_app'), 5000);
  await waitTop(/MainActivity/, 10000); await sleep(4000);
  const P = await connect(await androidPage()); const H = helpers(P);
  await P.send('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
  await P.send('Page.reload'); await H.waitFor('!!window.TYLO_APP', 15000); await sleep(1500);
  if ((await H.st()).cur === 'lang') { await H.click('#langList [data-lang="hi"]'); await H.click('#langGo'); }
  // बाहर का ऐप (डायलर, SMS, सेटिंग) खुलने के बाद रक्षक को फिर सामने लाना (singleTask: पेज वही रहता है)
  const back = async () => { if (!/in\.tylo\.rakshak\/\.MainActivity/.test(topAct())) { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(600); } if (!/in\.tylo\.rakshak\/\.MainActivity/.test(topAct())) adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity'); await waitTop(/MainActivity/, 6000); await sleep(500); };
  const ext = async (sel, scheme) => {
    const r = await H.click(sel); if (r !== 'ok') return R(false, 'बटन नहीं मिला');
    const want = scheme === 'tel' ? /dialer|contacts|telecom|incallui/i : scheme === 'sms' ? /messaging|mms|sms/i : /chrome|browser|maps|webview/i;
    const a = await waitTop(want, 6000); const ok = want.test(a); await back();
    return R(ok, ok ? 'खुला: ' + a.split('/')[0] : 'खुला: ' + (a || 'कुछ नहीं'));
  };
  const nlog = async () => (await P.ev(`Capacitor.nativePromise('RakshakNative','getLog',{})`)).log.map((e) => e.k);
  const status = () => P.ev(`Capacitor.nativePromise('RakshakNative','status',{})`);

  await check('ऊपर की पट्टी (Android)', 'लाल "परीक्षण मोड" पट्टी और संस्करण', 'पट्टी दिखे; संस्करण "बीटा 0.6"', async () => { const v = await H.text('#verBadge'); return R((await H.visible('#testBar')) && v === T('version'), 'पट्टी ' + ((await H.visible('#testBar')) ? 'दिखी' : 'नहीं') + ', ' + v); });
  await check('होम (Android)', '"Lite संस्करण" सूचना', 'lite में दिखे ("' + T('lite_note') + '"), full में नहीं', async () => {
    await H.click('#tabs [data-tab="home"]'); const lite = !!(await status()).lite; const vis = await H.visible('.litenote');
    return R(vis === lite, (lite ? 'lite' : 'full') + ': सूचना ' + (vis ? 'दिखी' : 'नहीं दिखी'));
  });
  await commonChecks(P, H, ext);

  // Android की सेटिंग
  await H.click('#tabs [data-tab="setup"]');
  await check('संपर्क (Android)', '"परीक्षण मोड बंद करें" → "नहीं"', 'पहली पुष्टि दिखे; "नहीं" पर कुछ न बदले', async () => { await H.click('#tmBtn'); const shown = await H.visible('#tmModal'); await H.click('#tmNo'); const s = await status(); return R(shown && s.testMode, 'पुष्टि ' + (shown ? 'दिखी' : 'नहीं') + ', परीक्षण मोड ' + s.testMode); });
  await check('संपर्क (Android)', '"परीक्षण मोड बंद करें" → दो बार "हाँ"', 'दो पुष्टियों के बाद ही बंद, लाल पट्टी हटे', async () => { await H.click('#tmBtn'); await H.click('#tmYes'); const second = await H.visible('#tmModal'); await H.click('#tmYes'); await sleep(800); const s = await status(); return R(second && !s.testMode && !(await H.visible('#testBar')), 'दूसरी पुष्टि ' + (second ? 'दिखी' : 'नहीं') + ', परीक्षण मोड ' + s.testMode); });
  await check('संपर्क (Android)', '"परीक्षण मोड चालू करें"', 'तुरंत चालू, लाल पट्टी लौटे', async () => { await H.click('#tmBtn'); await sleep(800); const s = await status(); return R(s.testMode && (await H.visible('#testBar')), 'परीक्षण मोड ' + s.testMode); });
  await check('संपर्क (Android)', '"गाड़ी में बैठते ही पहरा" (चालू/बंद)', 'सेटिंग बदले', async () => { const a = (await status()).autoGuard; await H.click('#nsAuto'); await sleep(600); const b = (await status()).autoGuard; await H.click('#nsAuto'); await sleep(600); const c = (await status()).autoGuard; return R(a !== b && a === c, a + ' → ' + b + ' → ' + c); });
  await check('संपर्क (Android)', '"अनुमतियाँ जाँचें"', 'अनुमति-द्वार फिर खुले', async () => { await H.click('#nsPerms'); const a = await waitTop(/PermissionGate/, 6000); const ok = /PermissionGate/.test(a); if (ok) { await tapText(T('g_open_app'), 6000); await waitTop(/MainActivity/, 6000); } else await back(); return R(ok, a); });
  for (const [id, what] of [['#oemAuto', 'अपने-आप शुरू'], ['#oemBatt', 'बैटरी']]) {
    await check('संपर्क (Android)', '"' + what + '" सेटिंग खोलें', 'फोन की वह सेटिंग खुले (न मिले तो ऐप की जानकारी)', async () => { await H.click('#tabs [data-tab="setup"]'); await H.click(id); const a = await waitTop(/settings|Settings|securitycenter|battery|permission/i, 6000); const ok = /settings|battery|security|permission/i.test(a); await back(); return R(ok, a.split('/')[0] || (await H.toast())); });
  }
  await check('संपर्क (Android)', '"परीक्षण संपर्क भरें" (केवल debug)', 'गुप्त फ़ाइल वाले परीक्षण नंबर खानों में (सहेजे बिना)', async () => {
    await H.click('#tabs [data-tab="setup"]'); if (!(await H.visible('#tcFill'))) return R(false, 'बटन नहीं दिखा');
    await H.click('#tcFill'); await sleep(800); const n = await P.ev(`[0,1,2,3,4].filter((i) => document.getElementById('cp' + i).value).length`);
    await P.send('Page.reload'); await H.waitFor('!!window.TYLO_APP', 15000); await sleep(1000); // भरे नंबर सहेजे नहीं गए
    return R(n >= 1, n + ' खाने भरे (नंबर यहाँ नहीं लिखे जाते)');
  });

  // पहरा, परीक्षण दुर्घटना, लॉक-स्क्रीन अलार्म
  await H.click('#tabs [data-tab="guard"]');
  await check('यात्रा (Android)', '"यात्रा शुरू करें" (पहरा-सेवा)', 'पहरा चालू, सूचना में पहरा', async () => { const s0 = await status(); if (!s0.guard || !s0.guard.guard) await H.click('#ngToggle'); await sleep(2500); const s = await status(); return R(s.guard && s.guard.guard, 'पहरा ' + (s.guard && s.guard.guard)); });
  await check('यात्रा (Android)', 'गति-चेतावनी (emulator पर 90 km/h की नकली यात्रा, 25 सेकंड; जाँच के लिए बाइक-सीमा 20)', 'बोलकर, कंपन से चेतावनी, लॉग में एक बार; फिर सीमा 60 वापस', async () => {
    // emulator का Fused अपनी गति खुद जोड़ता है, और adb की देरी से वह 40 से 110 km/h के बीच उछलती है; इसलिए जाँच में सीमा 20
    await H.click('#tabs [data-tab="setup"]'); await H.set('#spBike', '20'); await H.click('#spSave'); await sleep(800);
    await H.click('#tabs [data-tab="guard"]');
    let lat = 25.4762; const n0 = (await nlog()).filter((k) => k === 'ev_speed').length;
    adb('emu', 'geo', 'fix', '80.3359', lat.toFixed(6));
    const t0 = Date.now(); let last = t0;
    while (Date.now() - t0 < 25000) { await sleep(900); const now = Date.now(); lat += (25 * (now - last) / 1000) / 111320; last = now; adb('emu', 'geo', 'fix', '80.3359', lat.toFixed(6), '0', '8', '25'); } // 25 मीटर प्रति सेकंड (90 km/h), असली बीते समय के हिसाब से; गति भी साथ (Android 9 का emulator बिना गति के 0 भेजता है)
    await sleep(1500);
    const n = (await nlog()).filter((k) => k === 'ev_speed').length - n0; const sp = (await status()).guard.speed;
    await H.click('#tabs [data-tab="setup"]'); await H.set('#spBike', '60'); await H.click('#spSave'); await sleep(800); await H.click('#tabs [data-tab="guard"]');
    const b = (await P.ev('TYLO_APP.speedCfg()')).bike;
    return R(n === 1 && b === 60, 'चेतावनी ' + n + ' बार; पहरा-सेवा की गति ' + (sp == null ? '–' : Math.round(sp)) + ' km/h; सीमा फिर ' + b);
  });
  await check('यात्रा (Android)', '"परीक्षण दुर्घटना" (फोन लॉक)', 'लॉक-स्क्रीन पर पूरी स्क्रीन अलार्म, गिनती', async () => {
    adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await sleep(1500);
    adb('shell', 'am', 'start-foreground-service', '-n', PKG + '/.GuardService', '-a', 'in.tylo.rakshak.GUARD_SIM');
    const a = await waitTop(/AlarmActivity/, 30000); return R(/AlarmActivity/.test(a), a);
  });
  await check('अलार्म (Android)', '"मैं ठीक हूँ — रद्द करें"', 'अलार्म रुके, लॉग में "रद्द"', async () => { const ok = tapNthButton('AlarmActivity', 0) || (await tapText(T('alarm_cancel'), 8000)); await sleep(1500); const k = await nlog(); return R(ok && k.indexOf('ev_cancel') >= 0 && k.indexOf('ev_cancel') < k.indexOf('ev_crash'), 'लॉग: ' + k.slice(0, 3).join(', ')); });
  const LITE = !!(await status()).lite;
  if (LITE) await check('अलार्म (Android lite)', 'गिनती पूरी (फोन लॉक, परीक्षण मोड)', 'राहवीर स्क्रीन लॉक-स्क्रीन पर; कोई SMS या कॉल अपने-आप नहीं (lite में अनुमति ही नहीं); SMS ऐप फोन खुलने तक रुका', async () => {
    adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await sleep(1500);
    adb('shell', 'am', 'start-foreground-service', '-n', PKG + '/.GuardService', '-a', 'in.tylo.rakshak.GUARD_SIM');
    await waitTop(/AlarmActivity/, 30000);
    const inStack = () => /RahveerActivity/.test(adb('shell', 'dumpsys', 'activity', 'activities'));
    const tw = Date.now(); while (Date.now() - tw < 45000 && !inStack()) await sleep(1000);
    await sleep(8000);
    const k = await nlog(); const top = topAct();
    const auto = k.slice(0, 15).filter((x) => /ev_n_sms_sent|ev_n_call$|ev_n_lite_sms/.test(x));
    const calls = adb('shell', 'dumpsys', 'telecom').match(/tel:(112|108)\b/g);
    return R(/RahveerActivity/.test(top) && !auto.length && !calls, 'सामने: ' + top.split('/').pop() + '; अपने-आप SMS/कॉल: ' + (auto.join(', ') || 'कोई नहीं') + '; 112/108 कॉल: ' + (calls ? calls.length : 0));
  });
  if (!LITE) await check('अलार्म (Android)', 'गिनती पूरी (फोन लॉक, परीक्षण मोड)', 'SMS की कोशिश "[परीक्षण…]" के साथ; राहवीर स्क्रीन लॉक-स्क्रीन पर; 112/108 पर कोई कॉल नहीं', async () => {
    adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await sleep(1500);
    adb('shell', 'am', 'start-foreground-service', '-n', PKG + '/.GuardService', '-a', 'in.tylo.rakshak.GUARD_SIM');
    await waitTop(/AlarmActivity/, 30000);
    const inStack = () => /RahveerActivity/.test(adb('shell', 'dumpsys', 'activity', 'activities'));
    const tw = Date.now(); while (Date.now() - tw < 45000 && !inStack()) await sleep(1000);
    await sleep(12000);
    const a = inStack() ? 'RahveerActivity' : topAct();
    endEmuCalls(); await sleep(2500); // परिवार के नकली नंबर पर गई कॉल काटना
    const k = await nlog();
    let sent = ''; try { sent = adb('shell', 'content', 'query', '--uri', 'content://sms/sent', '--projection', 'address:body'); } catch (e) {}
    const smsOk = k.includes('ev_n_sms_sent') || /परीक्षण, असली दुर्घटना नहीं/.test(sent);
    const prefix = /\[परीक्षण, असली दुर्घटना नहीं\]/.test(sent);
    const calls = adb('shell', 'dumpsys', 'telecom').match(/tel:(112|108)\b/g);
    return R(/RahveerActivity/.test(a) && smsOk && !calls, 'राहवीर ' + (/RahveerActivity/.test(a) ? 'खुली' : 'नहीं') + '; SMS: ' + (k.includes('ev_n_sms_sent') ? 'भेजा गया (लॉग)' : k.find((x) => /sms/.test(x)) || 'नहीं') + (prefix ? ', SMS-सूची में "[परीक्षण…]" से शुरू' : '') + '; 112/108 कॉल: ' + (calls ? calls.length : 0));
  });
  await check('राहवीर (Android, लॉक-स्क्रीन)', '"मैं मदद कर रहा/रही हूँ"', 'आवाज़ बंद, लॉग में', async () => { await waitTop(/RahveerActivity/, 8000); const ok = (await tapText(T('rv_ack'), 5000)) || tapNthButton('RahveerActivity', 0); await sleep(1200); return R(ok && (await nlog()).includes('ev_rv_ack'), ok ? 'लॉग: ev_rv_ack' : 'बटन नहीं मिला'); });
  const digits = () => uiNodes().map((n) => n.text.replace(/\D/g, '')).join('|');
  if (LITE) await check('Lite: SMS ऐप', 'फोन खोलना (या सूचना "' + T('lite_n_title') + '" दबाना)', 'रक्षक के ज़रिए SMS ऐप खुले: पाने वाले में संपर्क का नंबर, संदेश "[परीक्षण, असली दुर्घटना नहीं]" से शुरू, भेजा नहीं गया', async () => {
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(1500); // राहवीर हटते ही लॉक-स्क्रीन; फिर फोन खोलना (swipe)
    adb('shell', 'wm', 'dismiss-keyguard'); await sleep(2500);
    // राहवीर लॉक-स्क्रीन पर सामने हो तो फोन खुलते ही SMS ऐप खुलता है; नहीं तो उपयोगकर्ता सूचना दबाता है
    let tapped = true, how = 'फोन खुलते ही';
    if (!/messaging|mms|sms/i.test(await waitTop(/messaging|mms|sms/i, 4000))) { adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(1500); tapped = await tapText(T('lite_n_title'), 8000); how = 'सूचना ' + (tapped ? 'दबाई' : 'नहीं मिली'); }
    const a = await waitTop(/messaging|mms|sms/i, 12000); await sleep(2500);
    const nodes = uiNodes(); const all = nodes.map((n) => n.text).join(' | ');
    const num = digits().includes(FAKE); const body = /\[परीक्षण, असली दुर्घटना नहीं\]/.test(all);
    let sent = ''; try { sent = adb('shell', 'content', 'query', '--uri', 'content://sms/sent', '--projection', 'body'); } catch (e) {}
    const k = await nlog();
    return R(tapped && /messaging|mms|sms/i.test(a) && num && body && k.includes('ev_n_lite_sms'), how + '; खुला: ' + a.split('/')[0] + '; नंबर ' + (num ? 'भरा' : 'नहीं मिला') + '; संदेश ' + (body ? '"[परीक्षण…]" से भरा' : 'नहीं मिला') + '; लॉग: ' + (k.includes('ev_n_lite_sms') ? 'ev_n_lite_sms' : '–'));
  });
  if (LITE) await check('Lite: डायलर', 'SMS ऐप से वापस आना', 'डायलर पहले संपर्क के नंबर के साथ खुले (कॉल अपने-आप नहीं)', async () => {
    for (let i = 0; i < 3 && /messaging|mms|sms/i.test(topAct()); i++) { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(1200); }
    let a = await waitTop(/dialer|contacts/i, 6000), via = '';
    // Android 9 का Messages अपनी अलग कतार में खुलता है, BACK पर होम आता है: तब उपयोगकर्ता रक्षक फिर खोलता है
    if (!/dialer|contacts/i.test(a)) { adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity'); via = ' (होम आया, रक्षक दोबारा खोला)'; a = await waitTop(/dialer|contacts/i, 10000); }
    await sleep(1500);
    const num = digits().includes(FAKE); const k = await nlog();
    const ok = /dialer|contacts/i.test(a) && num && k.includes('ev_n_lite_dial');
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(1500);
    return R(ok, 'खुला: ' + a.split('/')[0] + via + '; नंबर ' + (num ? 'भरा' : 'नहीं मिला') + '; लॉग: ' + (k.includes('ev_n_lite_dial') ? 'ev_n_lite_dial' : '–'));
  });
  if (LITE && !/RahveerActivity/.test(topAct())) { adb('shell', 'am', 'start', '-n', PKG + '/.RahveerActivity'); await waitTop(/RahveerActivity/, 6000); }
  await check('राहवीर (Android, लॉक-स्क्रीन)', '"राहवीर मोड से बाहर"', 'स्क्रीन बंद हो', async () => {
    for (let i = 0; i < 6 && !uiNodes().some((n) => n.text === T('rv_exit')); i++) adb('shell', 'input', 'swipe', '540', '1800', '540', '500', '300');
    const ok = await tapText(T('rv_exit'), 6000); await sleep(1500); return R(ok && !/RahveerActivity/.test(topAct()), topAct());
  });
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'wm', 'dismiss-keyguard');
  adb('shell', 'am', 'start', '-n', PKG + '/.MainActivity'); await waitTop(/MainActivity/, 8000); await sleep(1500);
  await check('मदद (Android)', 'WhatsApp बटन', 'WhatsApp न हो तो साफ़ सूचना', async () => { await H.click('#tabs [data-tab="home"]'); await H.click('#homeSos'); await sleep(800); await H.click('[data-wa]'); await sleep(800); const t = await H.toast(); return R(t === T('wa_na') || /whatsapp/i.test(topAct()), t || topAct()); });
  await check('मदद (Android)', '1033/112/108 बटन', 'डायलर में नंबर (कॉल अपने-आप नहीं)', async () => ext('#helpLines .hl a', 'tel'));

  // यात्रा रिकॉर्ड
  await H.click('#tabs [data-tab="guard"]');
  await check('यात्रा (Android)', '"रिकॉर्डिंग शुरू"', 'रिकॉर्ड चले, लेबल-बटन दिखें', async () => { await H.click('#nrecBtn'); await sleep(2500); return R(await H.visible('#nrecLabels'), (await H.text('#nrecS'))); });
  for (const [l, k] of [['pothole', 'lab_pothole'], ['breaker', 'lab_breaker'], ['brake', 'lab_brake'], ['drop', 'lab_drop']]) {
    await check('यात्रा (Android)', 'लेबल "' + T(k) + '"', 'निशान दर्ज, छोटी सूचना', async () => { await H.click(`[data-lab="${l}"]`); await sleep(700); const t = await H.toast(); return R(t.includes(T(k)), t); });
  }
  await check('यात्रा (Android)', '"रिकॉर्डिंग रोकें"', 'फ़ाइल सहेजी जाए', async () => { await H.click('#nrecBtn'); await sleep(2500); const t = await H.text('#nrecS'); return R(/tylo-trip-/.test(t), t); });
  await check('यात्रा (Android)', '"फ़ाइल शेयर करें"', 'शेयर की सूची खुले', async () => { await H.click('#nrecShare'); const a = await waitTop(/chooser|Resolver|sharesheet|intentresolver/i, 6000); const ok = /chooser|Resolver|sharesheet|intentresolver/i.test(a); await back(); return R(ok, a); });
  await check('यात्रा (Android)', '"पहरा बंद करें"', 'पहरा-सेवा रुके', async () => { await H.click('#ngToggle'); await sleep(2000); const s = await status(); return R(!(s.guard && s.guard.guard), 'पहरा ' + !!(s.guard && s.guard.guard)); });

  // वेब वाला पूरा डेमो, Android ऐप के अंदर
  await check('डेमो मोड (Android)', '"पूरा डेमो चलाएँ"', 'लगभग 70 सेकंड, सारे कदम, कोई SMS या कॉल नहीं', async () => {
    await H.brand5(); await H.click('#tabs [data-tab="home"]'); const t0 = Date.now(); const k0 = (await nlog()).length;
    await H.click('#autoDemoBtn'); await sleep(3000);
    await H.waitFor('!TYLO_APP.state().auto', 100000);
    const secs = await P.ev('window.TYLO_LAST_DEMO_SECONDS'); const newNative = (await nlog()).slice(0, (await nlog()).length - k0).filter((k) => /sms|call/.test(k));
    await H.brand5();
    return R(secs >= 60 && secs <= 80 && newNative.length === 0, secs + ' सेकंड; Android SMS/कॉल घटनाएँ ' + newNative.length);
  });
  await check('पूरे ऐप में (Android)', 'JavaScript गलतियाँ', 'कोई नहीं', async () => R(P.errs.length === 0, P.errs.length ? P.errs.slice(0, 3).join(' | ') : '0'));
  const lite = !!(await status()).lite;
  P.close();
  return { sdk, lite, lockOn };
}

// ---------- नतीजा लिखना ----------
function writeReport(kind, extra, sdk) {
  const ok = rows.filter((r) => r.ok).length;
  const esc = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ');
  const day = new Date(); const d = `${String(day.getDate()).padStart(2, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${day.getFullYear()}`;
  const body = `## ${kind}\n\n${extra}\nचलाने की तारीख: ${d} · नतीजा: **${ok}/${rows.length} सही**\n\n| # | स्क्रीन | बटन | दबाने पर क्या होना चाहिए | क्या हुआ | नतीजा |\n|---|---|---|---|---|---|\n` +
    rows.map((r, i) => `| ${i + 1} | ${esc(r.screen)} | ${esc(r.button)} | ${esc(r.expect)} | ${esc(r.got)} | ${r.ok ? '✅' : '❌'} |`).join('\n') + '\n';
  const tag = ANDROID ? 'android-' + (sdk || 'x') : 'web';
  let md = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (!md.includes('# बटन-जाँच')) md = `# बटन-जाँच (TYLO रक्षक बीटा 0.6)\n\nस्क्रिप्ट: \`node tools/button_check.js\` (वेब) और \`node tools/button_check.js --android\` (Android emulator या फोन)।\nहर बटन को एक-एक करके दबाया गया। कोई असली SMS या कॉल नहीं गई: वेब में sms: और tel: लिंक केवल पकड़े गए, और Android में केवल नकली नंबर ${FAKE} (emulator के अंदर)। OpenStreetMap के जवाब नकली थे (बाँदा, NH 35)।\n\n<!-- web -->\n<!-- /web -->\n`;
  if (!md.includes(`<!-- ${tag} -->`)) md = md.replace(/\s*$/, '\n\n') + `<!-- ${tag} -->\n<!-- /${tag} -->\n`;
  const a = md.indexOf(`<!-- ${tag} -->`), b = md.indexOf(`<!-- /${tag} -->`);
  md = md.slice(0, a) + `<!-- ${tag} -->\n` + body + md.slice(b);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, md);
  console.log(`\nबटन-जाँच (${ANDROID ? 'Android' : 'वेब'}) सही: ${ok}/${rows.length}  →  results/button_check.md`);
  process.exitCode = ok === rows.length ? 0 : 1;
}

(async () => {
  try {
    if (ANDROID) {
      const { sdk, lite, lockOn } = await runAndroid();
      let model = ''; try { model = adb('shell', 'getprop', 'ro.product.model').trim(); } catch (e) {}
      writeReport('Android ऐप ' + (lite ? 'lite' : 'full') + ' (Android ' + ({ 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15' }[sdk] || sdk) + ', API ' + sdk + ')', 'डिवाइस: ' + model + ' · ' + (lite ? 'lite' : 'full') + ' debug APK, परीक्षण मोड चालू, लॉक-स्क्रीन ' + (lockOn ? 'चालू (swipe, बिना PIN)' : 'बंद') + '।\n', sdk + '-' + (lite ? 'lite' : 'full'));
    } else {
      await runWeb();
      writeReport('वेब-ऐप', 'headless Edge/Chrome, 360 पिक्सल चौड़ी स्क्रीन (फोन जैसी)।\n');
    }
  } catch (e) {
    console.error('बटन-जाँच रुकी: ' + (e && e.stack ? e.stack : e));
    if (rows.length) writeReport(ANDROID ? 'Android ऐप (अधूरी)' : 'वेब-ऐप (अधूरी)', 'जाँच बीच में रुकी: ' + (e && e.message) + '\n');
    process.exitCode = 1;
  }
  setTimeout(() => process.exit(), 500);
})();

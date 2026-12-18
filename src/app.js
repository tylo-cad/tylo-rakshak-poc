/* TYLO रक्षक बीटा 0.6: स्क्रीनें, टैब, अनुमति-कार्ड, सेंसर, अलार्म, सड़क-पहचान, अस्पताल, मदद-संदेश, राहवीर मोड
 * हर दिखने वाला शब्द src/i18n.js से आता है: t('कुंजी') या L('कुंजी')। L केवल कुंजी लौटाता है,
 * ताकि tools/check_i18n.js हर इस्तेमाल हुई कुंजी पकड़ सके।
 * पहचान के नियम src/detector.js में हैं; यहाँ उन्हें बदला नहीं जाता।
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const I = window.TyloI18n, HL = window.TyloHelplines, RD = window.TyloRoad;
  const L = (k) => k; // कुंजी का निशान (अनुवाद बाद में होता है)
  const body = document.body, mainEl = $('main');
  // "डेमो देखें" में दिखने वाला पुराना क्रम (स्प्लैश और भाषा इसमें नहीं)
  const ORDER = ['perm', 'home', 'setup', 'guard', 'alarm', 'help', 'rv', 'log'];
  const TABS = ['home', 'guard', 'setup', 'rv', 'log'];
  const DEMO_LOC = { lat: 25.4762, lon: 80.3359 };
  const RC = RD.createClient(); // Nominatim और Overpass (क़तार, cache, समय-सीमा roadinfo.js में)

  // ---------- भंडारण (ब्राउज़र रोक दे तब भी ऐप चले) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tylo_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('tylo_' + k, JSON.stringify(v)); } catch (e) { /* निजी मोड */ } },
  };
  let profile = store.get('profile', null);
  if (!profile || !Array.isArray(profile.contacts)) profile = { name: '', vehicle: 'bike', blood: '', med: '', contacts: [] };
  if (!(profile.people >= 1 && profile.people <= 8)) profile.people = 1;
  if (!['', 'petrol', 'diesel', 'cng', 'ev'].includes(profile.fuel || '')) profile.fuel = '';
  profile.fuel = profile.fuel || '';
  while (profile.contacts.length < 5) profile.contacts.push({ n: '', p: '' });
  // रिश्ता, और Android ऐप में हर संपर्क के लिए "अपने-आप SMS" और "अपने-आप कॉल" (शुरू में चालू)
  profile.contacts = profile.contacts.map((c) => ({ n: c.n || '', p: c.p || '', r: c.r || '', sms: c.sms !== false, call: c.call !== false }));
  let events = store.get('events', []);

  // ---------- Android ऐप (RakshakNative plugin) ----------
  // कोई npm पैकेज नहीं: Capacitor का अपना पुल (window.Capacitor.nativePromise और addListener)। ब्राउज़र में यह हिस्सा बंद रहता है।
  const CAP = window.Capacitor;
  const NATIVE = !!(CAP && typeof CAP.isNativePlatform === 'function' && CAP.isNativePlatform() && typeof CAP.nativePromise === 'function');
  const RN = NATIVE ? {
    call: (m, o) => CAP.nativePromise('RakshakNative', m, o || {}),
    on: (ev, f) => { try { CAP.addListener('RakshakNative', ev, f); } catch (e) { /* पुराना पुल */ } },
  } : null;
  let ns = null, nguard = { guard: false }, nlog = [];
  if (NATIVE) { body.classList.add('native'); $('verBadge').dataset.i18n = L('version_android'); }

  // ---------- भाषा ----------
  let lang = I.LANGS.some((l) => l.code === store.get('lang', '')) ? store.get('lang', '') : null;
  const firstRun = !lang;
  if (!lang) lang = I.fromNavigator(navigator.language) || 'hi';
  const t = (k, v) => I.t(lang, k, v);
  const langInfo = () => I.LANGS.find((l) => l.code === lang) || I.LANGS[0];

  /** किसी तत्व पर अनुवाद-कुंजी लगाना: भाषा बदलने पर अपने-आप बदल जाता है */
  function setT(el, k, v) {
    if (!el) return;
    if (!k) { delete el.dataset.i18n; delete el.dataset.i18nVars; delete el.dataset.i18nParts; el.textContent = ''; return; }
    delete el.dataset.i18nParts;
    el.dataset.i18n = k;
    if (v) el.dataset.i18nVars = JSON.stringify(v); else delete el.dataset.i18nVars;
    el.textContent = t(k, v);
  }
  /** कई टुकड़े " · " से जोड़कर: parts = [[कुंजी, मान], ...] */
  function setParts(el, parts) {
    delete el.dataset.i18n; delete el.dataset.i18nVars;
    el.dataset.i18nParts = JSON.stringify(parts);
    el.textContent = parts.map((p) => t(p[0], p[1])).join(' · ');
  }
  function translateAll() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      let v; try { v = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : undefined; } catch (e) {}
      el.textContent = t(el.dataset.i18n, v);
    });
    document.querySelectorAll('[data-i18n-parts]').forEach((el) => {
      try { el.textContent = JSON.parse(el.dataset.i18nParts).map((p) => t(p[0], p[1])).join(' · '); } catch (e) {}
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    document.title = t('app_title');
    document.documentElement.lang = lang;
  }
  function setLang(code, save) {
    if (!I.LANGS.some((l) => l.code === code)) return;
    lang = code;
    if (save) store.set('lang', code);
    if (demoMode && profile.demo) { profile = demoProfile(); renderSetup(); }
    if (curRoad && curRoad.demo) curRoad = demoRoad();
    if (lastHelp && lastHelp.road && lastHelp.road.demo) lastHelp.road = demoRoad();
    translateAll();
    buildSteps(); go(cur, true);
    renderLangButtons();
    if (flow) renderPerm();
    if (lastHelp) { renderHelp(); refetchRoad(); }
    renderLog(); renderHome(); fillRv(); updateGpsLine(); updateRoadLine();
    if (lastRunAll) $('runAll').onclick();
    nativeSync();
    if (NATIVE) renderNative();
  }

  // भाषा-बटन (ऊपर की पट्टी) और भाषा-स्क्रीन
  function renderLangButtons() {
    const mk = (cls) => I.LANGS.map((l) => `<button class="${cls}${l.code === lang ? ' sel' : ''}" data-lang="${l.code}" lang="${l.code}">${l.name}</button>`).join('');
    $('langMenu').innerHTML = mk('');
    $('langList').innerHTML = mk('btn line');
    $('langGo').disabled = !langPicked;
    document.querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => {
      const fromMenu = !!b.closest('#langMenu');
      langPicked = true;
      setLang(b.dataset.lang, true);
      if (fromMenu) closeLangMenu();
    }));
  }
  // फोन की भाषा हमारी 5 में से हो, तो पहली बार भी वह बटन पहले से चुना दिखे
  let langPicked = !firstRun || !!I.fromNavigator(navigator.language);
  function closeLangMenu() { $('langMenu').hidden = true; $('langBtn').setAttribute('aria-expanded', 'false'); }
  $('langBtn').onclick = (e) => {
    e.stopPropagation();
    const m = $('langMenu'); m.hidden = !m.hidden; $('langBtn').setAttribute('aria-expanded', String(!m.hidden));
  };
  document.addEventListener('click', (e) => { if (!$('langMenu').hidden && !e.target.closest('#langMenu')) closeLangMenu(); });
  $('langGo').onclick = () => { store.set('lang', lang); go('home'); beginPerms(); };

  // ---------- छोटी सूचना (toast): टैब के ठीक ऊपर अपनी जगह पर, 2.5 सेकंड ----------
  let toastTimer = null;
  function toast(k, v) {
    const el = $('toast'); setT(el, k, v); el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 2500);
  }

  // ---------- अंक और समय: हमेशा अंग्रेज़ी अंकों में ----------
  const pad = (n) => String(n).padStart(2, '0');
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const fmtDateTime = (d) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}, ${fmtTime(d)}`;
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- स्क्रीनें, टैब और "डेमो देखें" ----------
  let cur = 'home';
  function go(id, keepScroll) {
    cur = id;
    document.querySelectorAll('section.screen').forEach((s) => s.classList.toggle('on', s.id === 's-' + id));
    document.querySelectorAll('#steps button').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
    document.querySelectorAll('#tabs button').forEach((b) => {
      const on = b.dataset.tab === id; b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    body.dataset.scr = id;
    const i = ORDER.indexOf(id);
    $('prevBtn').disabled = i <= 0;
    setT($('nextBtn'), id === 'guard' ? L('nav_next_test') : id === 'alarm' ? L('nav_next_help') : i === ORDER.length - 1 ? L('nav_next_home') : L('nav_next'));
    if (id === 'guard') { updateGpsLine(); updateRoadLine(); }
    if (id === 'home') renderHome();
    if (id === 'rv') fillRv();
    if (id === 'log') renderLog();
    if (id === 'help' && !lastHelp) buildHelp(null, null, 'sos', false);
    if (!keepScroll) mainEl.scrollTop = 0;
  }
  function buildSteps() {
    const steps = $('steps'); steps.innerHTML = '';
    ORDER.forEach((id, i) => {
      const b = document.createElement('button');
      b.dataset.id = id; b.textContent = (i + 1) + '. ' + t(document.getElementById('s-' + id).dataset.titleKey);
      b.onclick = () => go(id); steps.appendChild(b);
    });
  }
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
  function setTour(on) {
    body.classList.toggle('tour', on);
    if (!on && auto) stopAutoDemo();
    go(on ? 'perm' : 'home');
  }
  $('tourBtn').onclick = () => setTour(true);
  $('tourClose').onclick = () => setTour(false);
  $('prevBtn').onclick = () => { const i = ORDER.indexOf(cur); if (i > 0) go(ORDER[i - 1]); };
  // "डेमो देखें": "अगला" कुछ सहेजता या जाँचता नहीं, केवल अगली स्क्रीन दिखाता है।
  // पहरा स्क्रीन पर एक बार दुर्घटना-नमूना चलता है; अलार्म खुलने तक दोबारा दबाने का कोई असर नहीं।
  let tourCrash = false;
  $('nextBtn').onclick = () => {
    if (cur === 'guard') {
      if (alarm) { go('alarm'); return; }
      if (tourCrash || playing) return;
      tourCrash = true;
      playTrace('bike_crash_freefall', 3000).then(() => {
        tourCrash = false;
        if (!alarm && cur === 'guard') go('alarm'); // किसी कारण अलार्म न खुले, तब भी टूर आगे बढ़े
      });
      return;
    }
    if (cur === 'alarm') { if (alarm) return finishAlarm('manual_next'); go('help'); return; }
    if (cur === 'rv' && rvActive) exitRvMode(true);
    const i = ORDER.indexOf(cur);
    go(i === ORDER.length - 1 ? 'home' : ORDER[i + 1]);
  };

  // ---------- छिपा डेमो मोड: लिंक में ?demo=1, या "रक्षक" नाम पर 5 बार जल्दी-जल्दी ----------
  let demoMode = false, realProfile = null;
  const emptyContact = () => ({ n: '', p: '', r: '', sms: true, call: true });
  /** डेमो की नमूना-प्रोफ़ाइल: नंबर नकली हैं (9999999999, 8888888888), डेमो में SMS और कॉल बंद */
  function demoProfile() {
    return {
      demo: true, name: t('demo_name'), vehicle: 'bike', blood: 'B+', med: '', people: 1, fuel: '',
      contacts: [
        { n: t('demo_contact', { i: 1 }), p: '9999999999', r: '', sms: true, call: true },
        { n: t('demo_contact', { i: 2 }), p: '8888888888', r: '', sms: true, call: true },
        emptyContact(), emptyContact(), emptyContact(),
      ],
    };
  }
  function setDemo(on) {
    on = !!on;
    if (on === demoMode) return;
    demoMode = on;
    body.classList.toggle('demo', demoMode);
    $('demoBadge').hidden = !demoMode;
    if (demoMode) {
      realProfile = profile; profile = demoProfile(); // असली प्रोफ़ाइल को छुआ नहीं (localStorage वैसा ही)
      log('demo', L('ev_demo')); if (flow && !flow.fix) closeFlow();
    } else {
      if (realProfile) profile = realProfile;
      realProfile = null;
      if (curRoad && curRoad.demo) { curRoad = null; updateRoadLine(); }
      if (lastHelp && lastHelp.demoRun) lastHelp = null;
    }
    det = newDetector();
    renderSetup(); renderHome(); fillRv();
    if (lastHelp) renderHelp();
  }
  /** डेमो में (या स्वचालित डेमो में) कोई असली SMS या कॉल नहीं */
  const blocked = () => demoMode || !!auto;
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="sms:"],a[href^="tel:"]') : null;
    if (a && blocked()) { e.preventDefault(); e.stopPropagation(); toast(L('demo_blocked')); }
  }, true);
  let taps = [];
  $('brandBtn').onclick = () => {
    const now = Date.now();
    taps = taps.filter((x) => now - x < 2500); taps.push(now);
    if (taps.length < 5) return;
    taps = [];
    setDemo(!demoMode);
    toast(demoMode ? L('demo_on') : L('demo_off'));
    if (!demoMode && permsChecked && !permReady()) startPermFlow();
  };

  // ---------- लॉग (कुंजी और मान सहेजे जाते हैं, दिखते चुनी भाषा में) ----------
  function log(type, k, v, extra) {
    const e = Object.assign({ at: new Date().toISOString(), type, k, v: v || null }, extra || {});
    events.unshift(e); events = events.slice(0, 300); store.set('events', events);
    if (cur === 'log') renderLog();
  }
  // Android ऐप में: वेब-ऐप और Android (पहरा, SMS, कॉल) का लॉग, समय के क्रम में एक साथ
  const allLog = () => (nlog.length ? events.concat(nlog).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) : events);
  function renderLog() {
    const list = allLog();
    $('log').innerHTML = list.length
      ? list.map((e) => `<div><b>${fmtTime(new Date(e.at))}</b> · ${esc(e.k ? t(e.k, e.v || undefined) : e.text || '')}</div>`).join('')
      : `<div class="muted">${esc(t('log_empty'))}</div>`;
  }
  function download(name, obj) {
    try {
      const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { /* पुराने ब्राउज़र */ }
  }
  $('logSave').onclick = () => download('tylo-log.json', allLog().map((e) => Object.assign({ text: e.k ? t(e.k, e.v || undefined) : e.text }, e)));
  $('logClear').onclick = () => {
    events = []; store.set('events', events);
    if (RN) { nlog = []; RN.call('clearLog').catch(() => {}); }
    renderLog();
  };

  // ---------- संपर्क (सेटअप): भारतीय मोबाइल नंबर की जाँच ----------
  /** +91, 91 या 0 हटाकर 10 अंकों का नंबर (6-9 से शुरू); गलत हो तो null, खाली हो तो '' */
  function normPhone(raw) {
    let s = String(raw || '').replace(/[\s\-().]/g, '');
    if (!s) return '';
    if (s.startsWith('+91')) s = s.slice(3);
    else if (/^91\d{10}$/.test(s)) s = s.slice(2);
    else if (/^0\d{10}$/.test(s)) s = s.slice(1);
    return /^[6-9]\d{9}$/.test(s) ? s : null;
  }
  const telOf = (p) => '+91' + p;
  const vehKey = (v) => (v === 'car' ? L('veh_car') : L('veh_bike'));
  const FUEL = { petrol: L('fuel_petrol'), diesel: L('fuel_diesel'), cng: L('fuel_cng'), ev: L('fuel_ev') };
  function fuelLabel() { setT($('fFuelL'), $('fVehicle').value === 'car' ? L('f_fuel') : L('f_fuel_opt')); }
  function renderSetup() {
    $('fPeople').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}">${n}</option>`).join('');
    $('fName').value = profile.name; $('fVehicle').value = profile.vehicle; $('fBlood').value = profile.blood; $('fMed').value = profile.med;
    $('fPeople').value = String(profile.people); $('fFuel').value = profile.fuel;
    fuelLabel();
    $('contacts').innerHTML = profile.contacts.map((c, i) => `<div class="row"><div><label for="cn${i}" data-i18n="c_name" data-i18n-vars='{"i":${i + 1}}'>${esc(t('c_name', { i: i + 1 }))}</label><input id="cn${i}" value="${esc(c.n)}"></div><div><label for="cp${i}" data-i18n="c_phone">${esc(t('c_phone'))}</label><input id="cp${i}" inputmode="tel" autocomplete="tel" value="${esc(c.p)}" data-i18n-ph="c_phone_ph" placeholder="${esc(t('c_phone_ph'))}"></div></div>` +
      `<div class="nativeonly"><label for="cr${i}" data-i18n="c_rel">${esc(t('c_rel'))}</label><input id="cr${i}" value="${esc(c.r)}" data-i18n-ph="c_rel_ph" placeholder="${esc(t('c_rel_ph'))}">` +
      `<div class="ctog"><label class="tog"><input type="checkbox" id="cs${i}"${c.sms ? ' checked' : ''}><span data-i18n="c_auto_sms">${esc(t('c_auto_sms'))}</span></label>` +
      `<label class="tog"><input type="checkbox" id="cc${i}"${c.call ? ' checked' : ''}><span data-i18n="c_auto_call">${esc(t('c_auto_call'))}</span></label></div></div>`).join('');
  }
  $('fVehicle').onchange = () => { fuelLabel(); $('fFuel').classList.remove('bad'); };
  /** सेटअप के खाने पढ़कर जाँचना। लौटाता है { contacts, errors: [[कुंजी, मान]] } */
  function readContacts() {
    const errors = [], contacts = [];
    profile.contacts.forEach((_, i) => {
      const n = $('cn' + i).value.trim(), raw = $('cp' + i).value, p = normPhone(raw);
      const bad = p === null || (p === '' && n !== '');
      $('cp' + i).classList.toggle('bad', bad);
      if (bad) errors.push([L('err_phone'), { i: i + 1 }]);
      const r = $('cr' + i) ? $('cr' + i).value.trim() : '';
      contacts.push({ n, p: p || '', r, sms: $('cs' + i) ? $('cs' + i).checked : true, call: $('cc' + i) ? $('cc' + i).checked : true });
    });
    if (!errors.length && !contacts.some((c) => c.p)) { errors.push([L('err_need_one')]); $('cp0').classList.add('bad'); }
    return { contacts, errors };
  }
  function showErrors(errors) {
    const box = $('setupErr'); box.innerHTML = '';
    errors.forEach(([k, v]) => { const d = document.createElement('div'); setT(d, k, v); box.appendChild(d); });
    if (errors.length) box.scrollIntoView({ block: 'center' });
  }
  function saveSetup(fromTour) {
    const r = readContacts();
    const car = $('fVehicle').value === 'car';
    const fuelBad = car && !$('fFuel').value;
    $('fFuel').classList.toggle('bad', fuelBad);
    if (fuelBad) r.errors.push([L('err_fuel')]);
    showErrors(r.errors);
    if (r.errors.length) return false;
    profile = {
      name: $('fName').value.trim(), vehicle: $('fVehicle').value, blood: $('fBlood').value, med: $('fMed').value.trim(),
      people: +$('fPeople').value || 1, fuel: $('fFuel').value, contacts: r.contacts,
    };
    if (demoMode) { det = newDetector(); log('setup', L('ev_setup'), { v: { k: vehKey(profile.vehicle) }, n: profile.contacts.filter((c) => c.p).length }); toast(L('setup_demo_saved')); go(fromTour === true ? 'guard' : 'home'); return true; }
    store.set('profile', profile); det = newDetector();
    nativeSync();
    log('setup', L('ev_setup'), { v: { k: vehKey(profile.vehicle) }, n: profile.contacts.filter((c) => c.p).length });
    toast(L('setup_ok'));
    go(fromTour === true ? 'guard' : 'home');
    return true;
  }
  $('saveSetup').onclick = () => saveSetup(body.classList.contains('tour'));
  $('testSms').onclick = () => {
    if (blocked()) { toast(L('demo_blocked')); return; }
    const r = readContacts();
    showErrors(r.errors);
    if (r.errors.length) return;
    const first = r.contacts.find((c) => c.p);
    log('sms', L('ev_test_sms'));
    location.href = `sms:${telOf(first.p)}?body=${encodeURIComponent(t('test_body'))}`;
  };

  // ---------- पहचान-इंजन ----------
  function newDetector() { return new TyloDetector.CrashDetector({ vehicle: profile.vehicle }); }
  let det = newDetector();
  let guardOn = false;
  function setState(kind, k, v) { $('stDot').className = 'dot ' + kind; setT($('stText'), k, v); }
  // पहचान-इंजन (src/detector.js, जिसे बदलना मना है) के हिंदी कारण और गंभीरता को अनुवाद-कुंजी में बदलना
  const SEV = { 'गंभीर': L('sev_high'), 'मध्यम': L('sev_mid'), 'हल्की': L('sev_low') };
  const sevOf = (e) => ({ k: SEV[e.severityLabel] || L('sev_mid') });
  function reasonOf(reason) {
    const m = /^झटका ([\d.]+)g, सीमा ([\d.]+)g से कम/.exec(reason || '');
    if (m) return { k: L('rej_low'), v: { g: m[1], lim: m[2] } };
    const fixed = {
      'झटका है, पर न गिरना, न झुकाव': L('rej_nosig'),
      'झटका और गिरना है, पर गति बनी रही और हलचल जारी': L('rej_moving'),
      'GPS गति उपलब्ध नहीं': L('rej_nogps'),
      'झटका है, पर गति अचानक नहीं गिरी': L('rej_nodrop'),
    };
    return fixed[reason] ? { k: fixed[reason] } : { k: L('no_suspect') };
  }
  function handle(evts, src) {
    for (const e of evts) {
      if (e.type === 'armed') { guardOn = true; setState('armed', L('st_armed')); log('armed', L('ev_armed'), { src }); if (src && src.k === 'src_real') nightCheck(); }
      if (e.type === 'disarmed') { guardOn = false; setState('', L('st_rest')); log('disarmed', L('ev_disarmed')); if (!tripOn) nightGiven = false; }
      if (e.type === 'candidate') setState('eval', L('st_eval'), { g: e.peak });
      if (e.type === 'rejected') { setState('armed', L('st_armed')); log('rejected', L('ev_rejected'), { g: e.peakG, why: reasonOf(e.reason), src }); }
      if (e.type === 'crash') {
        log('crash', L('ev_crash'), { src, g: e.peakG, d: e.tiltDeg, n: e.severity, sev: sevOf(e) }, { crash: e });
        prefetchNet(); // सड़क और अस्पताल की जानकारी गिनती के दौरान ही आ जाए
        if (!e.capped) startAlarm(e, src);
      }
    }
    if (cur === 'home') renderHome();
  }

  // ---------- सेंसर और GPS ----------
  let hzCount = 0, lastG = 0, motionOn = false, gotMotion = false, gpsWatch = null;
  const loc = new TyloLocation.LocationTracker();
  const chartBuf = [];
  const QK = { vgood: L('q_vgood'), good: L('q_good'), ok: L('q_ok'), weak: L('q_weak') };
  let gpsWaiters = [];

  // सेंसर: Android अनुमति नहीं पूछता, इसलिए "मिली" तभी जब 2 सेकंड में असली डेटा आए
  function startMotion() {
    if (!motionOn) { window.addEventListener('devicemotion', onMotion); motionOn = true; }
    return new Promise((res) => {
      const t0 = Date.now();
      const chk = setInterval(() => {
        if (gotMotion) { clearInterval(chk); res(true); } else if (Date.now() - t0 >= 2000) { clearInterval(chk); res(false); }
      }, 100);
    });
  }
  // लोकेशन: सबसे ऊँची सटीकता। waiter को पहली रीडिंग (ok) या मनाही (no) बताई जाती है।
  function startGps() {
    if (gpsWatch != null || !navigator.geolocation) return;
    try {
      gpsWatch = navigator.geolocation.watchPosition(onFix, (err) => {
        if (err.code === 1) {
          try { navigator.geolocation.clearWatch(gpsWatch); } catch (e) {}
          gpsWatch = null;
          resolveGps('no');
        } else resolveGps('ok'); // अनुमति मिली, पर अभी रीडिंग नहीं (समय-सीमा या सिग्नल नहीं)
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch (e) { resolveGps('na'); }
  }
  function resolveGps(st) { const w = gpsWaiters; gpsWaiters = []; w.forEach((f) => f(st)); }
  let lastRoadAt = 0, curRoad = null;
  function onFix(p) {
    const c = p.coords;
    const r = loc.add({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed, t: Date.now() });
    resolveGps('ok');
    if (perm.gps !== 'ok') setPerm('gps', 'ok');
    if (!r.accepted) { if (r.reason === 'छलांग') log('gps', L('ev_gps_jump'), { v: r.impliedKmh }); return; }
    const v = loc.speedKmh(Date.now());
    $('kSpeed').textContent = v == null ? '–' : Math.round(v);
    // यात्रा के दौरान सड़क का नाम: 60 सेकंड में अधिकतम एक बार (Nominatim की उपयोग-नीति)
    if ((tripOn || guardOn) && Date.now() - lastRoadAt >= 60000 && c.accuracy <= 100) {
      lastRoadAt = Date.now();
      RC.road(c.latitude, c.longitude, lang).then((info) => { if (info) { curRoad = info; updateRoadLine(); } });
    }
    if (cur === 'guard') updateGpsLine();
    if (cur === 'home') renderHome();
  }
  function updateGpsLine() {
    const s = loc.stats(Date.now());
    if (s.acc == null) { setT($('gpsQ'), L('gps_none')); return; }
    const parts = [[L('gps_line'), { acc: Math.round(s.acc), q: { k: QK[s.level] }, age: Math.round(s.ageS), n: s.count }]];
    if (s.rejected) parts.push([L('gps_rej'), { n: s.rejected }]);
    setParts($('gpsQ'), parts);
  }
  function updateRoadLine() {
    const el = $('roadNow');
    if (!curRoad || !curRoad.short) { el.hidden = true; return; }
    el.hidden = false;
    if (curRoad.demo) setParts(el, [[L('road_now'), { r: curRoad.short }], [L('demo_data')]]);
    else setT(el, L('road_now'), { r: curRoad.short });
  }

  // ---------- अनुमतियाँ: बीच स्क्रीन पर एक-एक कार्ड, केवल "अनुमति दें" ----------
  // स्थिति: wait बाकी, busy जाँच, ok मिली, no मना, na इस फोन में नहीं है
  const PERMS = ['gps', 'motion', 'mic', 'notif'];
  const REQUIRED = { gps: true, motion: true };
  const perm = { gps: 'wait', motion: 'wait', mic: 'wait', notif: 'wait' };
  const PST = { wait: [L('pst_wait'), ''], busy: [L('pst_busy'), ''], ok: [L('pst_ok'), 'ok'], no: [L('pst_no'), 'no'], na: [L('pst_na'), 'na'] };
  const PID = { gps: 'stGps', motion: 'stMotion', mic: 'stMic', notif: 'stNotif' };
  const PK = {
    gps: { h: L('p_gps_h'), why: L('p_gps_why'), need: L('p_gps_need'), na: L('p_gps_na'), name: L('p_gps_name'), ios: 'Settings › Privacy & Security › Location Services › Safari Websites › "While Using the App"' },
    motion: { h: L('p_motion_h'), why: L('p_motion_why'), need: L('p_motion_need'), na: L('p_motion_na'), name: L('p_motion_name'), ios: 'Settings › Apps › Safari › "Motion & Orientation Access"' },
    mic: { h: L('p_mic_h'), why: L('p_mic_why'), need: L('p_mic_need'), na: L('p_mic_na'), name: L('p_mic_name'), ios: 'Settings › Apps › Safari › Microphone › "Allow"' },
    notif: { h: L('p_notif_h'), why: L('p_notif_why'), need: L('p_notif_need'), na: L('p_notif_na'), name: L('p_notif_name'), ios: L('how_iphone_notif') },
  };
  const ICON = {
    gps: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    motion: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M2.5 8c-1 2.6-1 5.4 0 8M21.5 8c1 2.6 1 5.4 0 8"/><path d="M11 18.5h2"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
    notif: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  };
  function setPerm(k, st) {
    perm[k] = st;
    const el = $(PID[k]); setT(el, PST[st][0]); el.className = 'pst ' + PST[st][1];
    const fb = document.querySelector(`[data-fix="${k}"]`); if (fb) fb.hidden = st === 'ok';
    if (cur === 'home') renderHome();
  }
  function permReady() { return perm.gps === 'ok' && perm.motion === 'ok'; }

  // हर अनुमति माँगने का तरीका; लौटाता है ok / no / na
  const REQ = {
    gps() {
      if (!navigator.geolocation) return Promise.resolve('na');
      return new Promise((res) => {
        gpsWaiters.push(res);
        if (gpsWatch == null) startGps();
        // अनुमति पहले से हो पर रीडिंग देर से आए, तब भी आगे बढ़ें
        try {
          if (navigator.permissions && navigator.permissions.query) {
            navigator.permissions.query({ name: 'geolocation' }).then((s) => {
              if (s.state === 'granted') resolveGps('ok');
              s.onchange = () => { if (s.state === 'granted') resolveGps('ok'); else if (s.state === 'denied') resolveGps('no'); };
            }).catch(() => {});
          }
        } catch (e) {}
      });
    },
    async motion() {
      if (typeof DeviceMotionEvent === 'undefined') return 'na';
      // iPhone (और कुछ नए ब्राउज़र) में requestPermission होता है; "मिली" फिर भी तभी, जब असली डेटा आए
      let refused = false;
      try {
        if (typeof DeviceMotionEvent.requestPermission === 'function') refused = (await DeviceMotionEvent.requestPermission()) !== 'granted';
      } catch (e) { refused = true; }
      if (await startMotion()) return 'ok';
      return refused ? 'no' : 'na';
    },
    async mic() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'na';
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: true });
        st.getTracks().forEach((x) => x.stop()); // तुरंत बंद, कुछ रिकॉर्ड नहीं
        return 'ok';
      } catch (e) { return e && e.name === 'NotFoundError' ? 'na' : 'no'; }
    },
    async notif() {
      if (typeof window.Notification !== 'function') return 'na';
      try { return (await Notification.requestPermission()) === 'granted' ? 'ok' : 'no'; } catch (e) { return 'no'; }
    },
  };

  // बिना पूछे जाँच (ऐप खुलते समय): जो पहले से मिली हैं, उनके कार्ड नहीं आते
  let permsChecked = false;
  async function silentChecks() {
    // Android ऐप: अनुमतियाँ Android का अनुमति-द्वार देखता है, और पहरा Android सेवा चलाती है (वेब के सेंसर नहीं)
    if (NATIVE) { ['gps', 'motion', 'mic', 'notif'].forEach((k) => setPerm(k, 'ok')); permsChecked = true; return; }
    const q = async (name) => { try { return navigator.permissions && navigator.permissions.query ? (await navigator.permissions.query({ name })).state : null; } catch (e) { return null; } };
    if (!navigator.geolocation) setPerm('gps', 'na');
    else {
      const g = await q('geolocation');
      if (g === 'granted') { setPerm('gps', 'ok'); startGps(); } else if (g === 'denied') setPerm('gps', 'no');
    }
    if (typeof DeviceMotionEvent === 'undefined') setPerm('motion', 'na');
    else if (await startMotion()) setPerm('motion', 'ok');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) setPerm('mic', 'na');
    else { const m = await q('microphone'); if (m === 'granted') setPerm('mic', 'ok'); else if (m === 'denied') setPerm('mic', 'no'); }
    if (typeof window.Notification !== 'function') setPerm('notif', 'na');
    else if (Notification.permission === 'granted') setPerm('notif', 'ok');
    else if (Notification.permission === 'denied') setPerm('notif', 'no');
    permsChecked = true;
  }
  const silentP = silentChecks().catch(() => { permsChecked = true; });

  // कार्डों का क्रम: (1) लोकेशन (2) सेंसर (3) माइक (4) सूचनाएँ
  let flow = null;
  async function beginPerms() {
    await silentP;
    if (!demoMode && !NATIVE) startPermFlow();
    renderHome();
  }
  function startPermFlow() {
    // ज़रूरी: जब तक न मिले; वैकल्पिक: केवल अगर कभी पूछा न गया हो (मना हो चुकी हो तो होम पर चेतावनी)
    const queue = PERMS.filter((k) => (REQUIRED[k] ? perm[k] !== 'ok' : perm[k] === 'wait'));
    if (!queue.length) { closeFlow(); return; }
    flow = { queue, i: 0, mode: 'ask', fix: false };
    $('permModal').hidden = false;
    renderPerm();
  }
  /** होम की चेतावनी या अनुमति-स्क्रीन से एक अनुमति ठीक करना */
  function openFix(k) {
    if (RN) { RN.call('openGate', { k: { gps: 'loc', motion: 'sens', mic: 'mic', notif: 'notif' }[k] || k }).catch(() => {}); return; }
    flow = { queue: [k], i: 0, mode: perm[k] === 'no' ? 'denied' : perm[k] === 'na' ? 'na' : 'ask', fix: true };
    $('permModal').hidden = false;
    renderPerm();
  }
  function closeFlow() {
    flow = null; $('permModal').hidden = true; renderHome();
  }
  function renderPerm() {
    if (!flow) return;
    const k = flow.queue[flow.i], P = PK[k], m = flow.mode;
    $('pmStep').textContent = flow.fix ? '' : t('pm_step', { i: flow.i + 1, n: flow.queue.length });
    $('pmIcon').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
    setT($('pmTitle'), P.h);
    setT($('pmWhy'), P.why);
    $('pmAllow').hidden = m !== 'ask';
    $('pmBusy').hidden = m !== 'busy';
    if (m === 'busy') setT($('pmBusy'), k === 'gps' ? L('pm_gps_wait') : L('pm_busy'));
    $('pmDenied').hidden = !(m === 'denied' || m === 'na');
    if (m === 'denied' || m === 'na') {
      setT($('pmDeniedWhy'), m === 'na' ? P.na : P.need);
      const nm = { k: P.name };
      setT($('pmHowA'), L('how_android'), { p: nm });
      if (k === 'notif') setT($('pmHowI'), L('how_iphone_notif'));
      else setT($('pmHowI'), L('how_iphone'), { s: P.ios });
      setT($('pmHowP'), L('how_pc'), { p: nm });
    }
    $('pmContinue').hidden = !(!REQUIRED[k] && !flow.fix && (m === 'denied' || m === 'na'));
    $('pmClose').hidden = !(flow.fix && (!REQUIRED[k] || demoMode || perm[k] === 'ok'));
  }
  async function askPerm() {
    if (!flow) return;
    const f = flow, k = f.queue[f.i];
    f.mode = 'busy'; renderPerm();
    const st = await REQ[k]();
    if (flow !== f) return;
    setPerm(k, st);
    if (st === 'ok') { log('perm', L('ev_perm_ok'), { p: { k: PK[k].name } }); nextPerm(); }
    else { f.mode = st === 'na' ? 'na' : 'denied'; renderPerm(); }
  }
  function nextPerm() {
    if (!flow) return;
    flow.i++; flow.mode = 'ask';
    if (flow.i >= flow.queue.length) closeFlow(); else renderPerm();
  }
  $('pmAllow').onclick = askPerm;
  $('pmRecheck').onclick = askPerm;
  $('pmContinue').onclick = nextPerm;
  $('pmClose').onclick = closeFlow;
  document.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = () => openFix(b.dataset.fix)));

  function onMotion(ev) {
    const a = ev.accelerationIncludingGravity; if (!a || a.x == null) return;
    gotMotion = true;
    if (playing) return; // नमूना-डेटा चलते समय ग्राफ़ उसी का
    const speed = loc.speedKmh(Date.now());
    const s = { t: Date.now(), ax: a.x, ay: a.y, az: a.z, speed };
    hzCount++; lastG = TyloDetector.magnitudeG(s);
    chartBuf.push(lastG); if (chartBuf.length > 300) chartBuf.shift();
    if (rec) rec.samples.push({ t: s.t - rec.t0, ax: +a.x.toFixed(3), ay: +a.y.toFixed(3), az: +a.z.toFixed(3), speed: speed == null ? null : +speed.toFixed(1) });
    if (!alarm) handle(det.push(s), { k: L('src_real') });
  }
  setInterval(() => {
    if (NATIVE && !playing) { if (cur === 'guard') drawChart(); return; } // Android: आँकड़े पहरा-सेवा से (renderGuardNative)
    if (!playing) { $('kHz').textContent = hzCount || '–'; $('kG').textContent = lastG ? lastG.toFixed(2) : '–'; }
    hzCount = 0;
    if (cur === 'guard') { drawChart(); updateGpsLine(); if (!playing) { const v = loc.speedKmh(Date.now()); $('kSpeed').textContent = v == null ? '–' : Math.round(v); } }
    if (cur === 'home') renderHome();
    speedTick(Date.now());
  }, 1000);

  // ---------- तेज़ गति की चेतावनी (src/speed.js; पहचान-इंजन के नियम इससे नहीं बदलते) ----------
  // Android ऐप में यह काम पहरा-सेवा (core/Speed.kt) करती है, स्क्रीन बंद होने पर भी।
  let speedCfg = TyloSpeed.normalize(store.get('speed', null));
  const speedW = new TyloSpeed.SpeedWarner();
  let nightGiven = false;
  function speedTick(now) {
    if (NATIVE || playing || auto || !speedCfg.on || !(tripOn || guardOn)) { speedW.overSince = null; return; }
    const lim = TyloSpeed.limitFor(speedCfg, profile.vehicle, curRoad ? curRoad.cls : 'unknown');
    const v = speedW.push(now, loc.speedKmh(now), lim);
    if (v != null) {
      speak(t('speed_speak', { v })); vibrate([300, 150, 300, 150, 300]); toast(L('speed_warn'), { v });
      log('speed', L('ev_speed'), { v, lim });
    }
  }
  /** रात 10 से सुबह 6 के बीच यात्रा शुरू हो, तो एक बार सलाह */
  function nightCheck() {
    if (NATIVE || nightGiven || !speedCfg.on || !TyloSpeed.isNight(new Date().getHours())) return;
    nightGiven = true;
    speak(t('night_warn')); vibrate([200, 100, 200]); toast(L('night_warn'));
    log('night', L('ev_night'));
  }
  const SPF = ['spBike', 'spCar', 'spCarNh'];
  function renderSpeed() {
    $('spOn').checked = speedCfg.on; $('spBike').value = speedCfg.bike; $('spCar').value = speedCfg.car; $('spCarNh').value = speedCfg.carNh;
    SPF.forEach((id) => $(id).classList.remove('bad')); setT($('spErr'), null);
  }
  function saveSpeed() {
    const vals = SPF.map((id) => $(id).value.trim());
    const bad = vals.map((v) => !TyloSpeed.validLimit(v));
    SPF.forEach((id, i) => $(id).classList.toggle('bad', bad[i]));
    if (bad.some(Boolean)) { setT($('spErr'), L('sp_bad')); return false; }
    setT($('spErr'), null);
    speedCfg = TyloSpeed.normalize({ on: $('spOn').checked, bike: +vals[0], car: +vals[1], carNh: +vals[2] });
    store.set('speed', speedCfg); speedW.reset(); nativeSync();
    log('speedcfg', L('ev_sp_cfg'), { s: speedCfg.on ? { k: L('sp_cfg_on'), v: { b: speedCfg.bike, c: speedCfg.car, h: speedCfg.carNh } } : { k: L('sp_cfg_off') } });
    toast(L('sp_saved'));
    return true;
  }
  $('spSave').onclick = saveSpeed;
  $('spOn').onchange = saveSpeed;
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function drawChart() {
    const c = $('chart'); if (!c.getContext) return;
    const x = c.getContext('2d'), W = c.width, H = c.height;
    x.fillStyle = cssVar('--dark'); x.fillRect(0, 0, W, H);
    const y = (g) => H - (Math.min(g, 8) / 8) * (H - 10) - 5;
    x.strokeStyle = cssVar('--dark3'); x.lineWidth = 1; x.setLineDash([4, 4]);
    [1, 4, 6].forEach((g) => { x.beginPath(); x.moveTo(0, y(g)); x.lineTo(W, y(g)); x.stroke(); });
    x.setLineDash([]); x.strokeStyle = cssVar('--amber'); x.lineWidth = 2; x.beginPath();
    chartBuf.forEach((g, i) => { const px = (i / 300) * W; i ? x.lineTo(px, y(g)) : x.moveTo(px, y(g)); });
    x.stroke();
  }

  // ---------- रिकॉर्डर ----------
  let rec = null, recDone = null;
  $('recBtn').onclick = () => {
    if (rec) { rec.end = Date.now(); setT($('recBtn'), L('rec_start')); setT($('recS'), L('rec_stopped'), { n: rec.samples.length }); recDone = rec; rec = null; return; }
    rec = { t0: Date.now(), samples: [] }; setT($('recBtn'), L('rec_stop')); setT($('recS'), L('rec_on'));
  };
  $('recSave').onclick = () => {
    const r = recDone || rec; if (!r || !r.samples.length) { setT($('recS'), L('rec_none')); return; }
    download('tylo-trip-' + new Date(r.t0).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json', { name: 'field_trip', description: 'real trip', vehicle: profile.vehicle, synthetic: false, expected: 'label_me', samples: r.samples });
  };

  // ---------- नमूना-डेटा से परीक्षण (असली इंजन पर) ----------
  const TRACE = {
    bike_pothole: { label: L('lbl_pothole'), desc: L('tr_pothole') },
    bike_crash_freefall: { label: L('lbl_crash'), desc: L('tr_crash') },
  };
  function traceOf(name) { return (window.TYLO_DEMO_TRACES || []).find((x) => x.name === name) || null; }
  function runTrace(name) {
    const tr = traceOf(name); if (!tr) return null;
    const d = new TyloDetector.CrashDetector({ vehicle: tr.vehicle });
    const all = [];
    for (const s of tr.samples) for (const e of d.push(s)) all.push(e);
    return { tr, all, crash: all.find((e) => e.type === 'crash'), rej: all.filter((e) => e.type === 'rejected') };
  }
  /**
   * नमूना-डेटा को लगभग durMs में असली इंजन से धीरे-धीरे गुज़ारना, ताकि ग्राफ़ पर झटका दिखे।
   * इंजन वही है, नतीजा वही आता है जो tools/run_tests.js में आता है।
   */
  let playing = null;
  function playTrace(name, durMs, token) {
    return new Promise((resolve) => {
      const tr = traceOf(name); if (!tr) { resolve(null); return; }
      if (playing) playing.stop = true;
      unlockAudio();
      const me = { stop: false }; playing = me;
      const info = TRACE[name], label = { k: info.label };
      setT($('replayS'), L('replay_run'), { label });
      const d = new TyloDetector.CrashDetector({ vehicle: tr.vehicle });
      const N = tr.samples.length, ticks = Math.max(1, Math.round(durMs / 50)), per = Math.ceil(N / ticks);
      let i = 0, crash = null; const rej = [];
      chartBuf.length = 0;
      const step = () => {
        if (me.stop || (token && token.stopped)) { if (playing === me) playing = null; resolve(null); return; }
        const end = Math.min(N, i + per);
        let peak = 0;
        for (; i < end; i++) {
          const s = tr.samples[i];
          const g = TyloDetector.magnitudeG(s); peak = Math.max(peak, g);
          for (const e of d.push(s)) {
            if (e.type === 'rejected') rej.push(e);
            if (e.type === 'crash' && !crash) crash = e;
            handle([e], label);
          }
          if (crash) { i = N; break; }
        }
        chartBuf.push(peak); if (chartBuf.length > 300) chartBuf.shift();
        lastG = peak; $('kG').textContent = peak.toFixed(2);
        const sp = tr.samples[Math.min(i, N - 1)].speed; $('kSpeed').textContent = sp == null ? '–' : Math.round(sp);
        $('kHz').textContent = tr.hz || '–';
        drawChart();
        if (i < N) { setTimeout(step, 50); return; }
        if (playing === me) playing = null;
        if (crash) setT($('replayS'), L('replay_crash'), { label, n: N });
        else {
          setT($('replayS'), L('replay_noalert'), { label, n: N, why: rej.length ? reasonOf(rej[rej.length - 1].reason) : { k: L('no_suspect') } });
          log('replay', L('ev_replay_ok'), { label });
          setState('', L('st_rest'));
        }
        resolve({ crash, rej });
      };
      step();
    });
  }
  function replay(name) { if (!alarm) { if (cur !== 'guard') go('guard'); playTrace(name, 3000); } }
  document.querySelectorAll('[data-replay]').forEach((b) => (b.onclick = () => replay(b.dataset.replay)));
  let lastRunAll = false;
  $('runAll').onclick = () => {
    const rows = ['bike_crash_freefall', 'bike_pothole'].map((n) => {
      const r = runTrace(n); if (!r) return '';
      const got = r.crash ? 'crash' : 'no_alert';
      const lab = (x) => esc(t(x === 'crash' ? L('res_crash') : L('res_noalert')));
      return `<tr><td>${esc(t(TRACE[n].desc))}</td><td>${lab(r.tr.expected)}</td><td>${lab(got)}</td><td>${got === r.tr.expected ? '✅' : '❌'}</td></tr>`;
    });
    $('resT').innerHTML = `<tr><td><b>${esc(t('th_trace'))}</b></td><td><b>${esc(t('th_exp'))}</b></td><td><b>${esc(t('th_got'))}</b></td><td></td></tr>` + rows.join('');
    lastRunAll = true;
  };

  // ---------- आवाज़, कंपन और बोलकर चेतावनी ----------
  let alarm = null, actx = null, vibWarned = false;
  function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
  function tone(freq, start, dur, vol) {
    try {
      if (!actx) return;
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'square'; o.frequency.value = freq; g.gain.value = vol;
      o.connect(g); g.connect(actx.destination);
      o.start(actx.currentTime + start); o.stop(actx.currentTime + start + dur);
    } catch (e) {}
  }
  function vibrate(pattern) {
    try {
      // ब्राउज़र पहली बार छूने से पहले कंपन रोकता है; तब कोशिश ही न करें
      const touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
      if (navigator.vibrate) { if (touched) navigator.vibrate(pattern); }
      else if (!vibWarned) { vibWarned = true; toast(L('vibrate_na')); }
    } catch (e) {}
  }
  function beep() { tone(880, 0, 0.35, 0.25); vibrate([400]); }
  // बोलकर चेतावनी: उस भाषा की आवाज़ फोन में न हो तो चुपचाप छोड़ देना
  let voices = [];
  function loadVoices() { try { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { voices = []; } }
  loadVoices();
  try { if (window.speechSynthesis) speechSynthesis.onvoiceschanged = loadVoices; } catch (e) {}
  function speak(text) {
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
      if (!voices.length) loadVoices();
      const code = langInfo().sr.toLowerCase(), base = code.split('-')[0];
      const v = voices.find((x) => x.lang && x.lang.toLowerCase().replace('_', '-') === code) || voices.find((x) => x.lang && x.lang.toLowerCase().startsWith(base));
      if (!v) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 1;
      speechSynthesis.speak(u);
    } catch (e) { /* आवाज़ न चले तो भी अलार्म चलता रहे */ }
  }
  function stopSpeak() { try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} }
  // फोन की सूचना: service worker से (लॉक-स्क्रीन पर भी दिखती है), न हो तो सीधी
  function notify(title, text, opts) {
    try {
      if (typeof window.Notification !== 'function' || Notification.permission !== 'granted') return;
      const opt = Object.assign({ body: text, icon: 'icon.svg', badge: 'icon.svg', tag: 'tylo-alarm', lang }, opts || {});
      if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opt)).catch(() => {});
      else new Notification(title, opt);
    } catch (e) { /* कुछ फोन में सीधी सूचना नहीं बनती */ }
  }

  // ---------- अलार्म ----------
  function startAlarm(e, src) {
    if (alarm) return;
    alarm = { e, src, left: e.countdown, startedAt: Date.now(), impactWall: Date.now() - (e.t - e.impactT) };
    const parts = [[vehKey(e.vehicle)], [L('why_g'), { g: e.peakG }], [L('why_tilt'), { d: e.tiltDeg }], [L('why_sev'), { s: sevOf(e) }]];
    if (e.still) parts.push([L('why_still')]);
    setParts($('alarmWhy'), parts);
    $('count').textContent = alarm.left; go('alarm'); beep();
    speak(t('alarm_speak', { n: alarm.left }));
    if (auto) setT($('listenS'), L('listen_say')); else listen();
    if (!auto) notify(t('splash_word'), t('notif_alarm', { n: alarm.left }), { requireInteraction: true, vibrate: [400, 200, 400] });
    alarm.timer = setInterval(() => {
      if (!alarm) return;
      alarm.left -= 1; $('count').textContent = Math.max(0, alarm.left); beep();
      if (alarm.left <= 0) finishAlarm('timeout');
    }, 1000);
  }
  function stopAlarm() { if (!alarm) return; clearInterval(alarm.timer); try { alarm.rec && alarm.rec.stop(); } catch (e) {} stopSpeak(); }
  $('cancelBtn').onclick = () => cancelAlarm({ k: L('how_btn') });
  function cancelAlarm(how) {
    if (!alarm) return; stopAlarm(); log('cancel', L('ev_cancel'), { how }); alarm = null; det = newDetector();
    setState('armed', L('st_cancelled')); go('guard');
  }
  $('sendNow').onclick = () => finishAlarm('user_send');
  function finishAlarm(why) {
    if (!alarm) { buildHelp(null, null, 'sos', false); go('help'); return; }
    stopAlarm();
    const a = alarm; alarm = null; det = newDetector();
    const secs = ((Date.now() - a.impactWall) / 1000).toFixed(1);
    buildHelp(a.e, a.src, why === 'timeout' ? 'crash_auto' : 'crash_now', true);
    log('alert', why === 'timeout' ? L('ev_alert_to') : L('ev_alert_user'), { s: secs }, { secondsFromImpact: +secs });
    if (auto || why === 'manual_next') { go('help'); return; } // डेमो का क्रम: संदेश, नंबर, अस्पताल, फिर राहवीर
    openRvMode();
  }
  // आवाज़ से रद्द: चुनी भाषा के शब्द, और ok / okay / cancel हर भाषा में
  function cancelRegex() {
    const words = t('cancel_words').split('|').map((w) => w.trim()).filter(Boolean)
      .concat(I.STR.hi.cancel_words.split('|'))
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const common = I.COMMON_CANCEL.join('|');
    return new RegExp(`(${words.join('|')})|\\b(${common})\\b`, 'i');
  }
  function listen() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setT($('listenS'), L('listen_na')); return; }
    try {
      const r = new SR(); r.lang = langInfo().sr; r.continuous = true; r.interimResults = true;
      const re = cancelRegex();
      r.onresult = (ev) => {
        const txt = Array.from(ev.results).map((x) => x[0].transcript).join(' ');
        setT($('listenS'), L('listen_heard'), { t: txt });
        if (re.test(txt)) cancelAlarm({ k: L('how_voice'), v: { t: txt.trim() } });
      };
      r.onerror = () => setT($('listenS'), L('listen_err'));
      r.start(); alarm.rec = r; setT($('listenS'), L('listen_on'));
    } catch (e) { setT($('listenS'), L('listen_na')); }
  }

  // ---------- मदद-संदेश ----------
  let lastMsg = '', lastHelp = null;
  const RCK = { nh: L('rc_nh'), expressway: L('rc_expressway'), sh: L('rc_sh'), normal: L('rc_normal') };
  // दुर्घटना की जगह: src/location.js से (10 सेकंड की सबसे सटीक रीडिंग, या रुकी गाड़ी पर औसत)
  function where() {
    const c = auto ? null : loc.crashLocation(Date.now());
    if (!c) return { lat: DEMO_LOC.lat, lon: DEMO_LOC.lon, acc: null, demo: true, note: [L('msg_demo_loc')] };
    const s = Math.round(c.ageS);
    let note = null;
    if (c.method === 'weak') note = [L('msg_weak'), { s }];
    else if (!c.fresh) note = [L('msg_stale'), { s }];
    return { lat: c.lat, lon: c.lon, acc: c.acc, note };
  }
  /** दुर्घटना पहचानते ही सड़क और अस्पताल पूछ लेना (नतीजा cache में रहता है) */
  function prefetchNet() {
    const P = where();
    RC.road(P.lat, P.lon, lang);
    RC.hospitals(P.lat, P.lon, lang);
  }
  /**
   * kind: crash_auto (गिनती पूरी), crash_now ("अभी मदद भेजें"), sos (खुद दबाया)
   * net: सड़क और अस्पताल इंटरनेट से पूछने हैं या नहीं
   */
  function buildHelp(e, src, kind, net) {
    const demoNet = demoMode || !!auto;
    const h = lastHelp = { e, src, kind, net, auto: !!auto, demoRun: demoNet, L: where(), when: new Date(), road: undefined, hosp: undefined, roadEn: undefined };
    renderHelp();
    if (!net) return;
    // डेमो (केवल डेमो मोड या स्वचालित डेमो, असली मोड में कभी नहीं): जगह ही डेमो की हो, तो सड़क और अस्पताल भी नमूना-डेटा
    if (demoNet && h.L.demo) { h.road = demoRoad(); h.hosp = demoHosp(); renderHelp(); fillRv(); return; }
    RC.road(h.L.lat, h.L.lon, lang).then((info) => {
      if (lastHelp !== h) return;
      if (info || !demoNet || h.road === undefined) h.road = info || (demoNet ? demoRoad() : info);
      renderHelp(); fillRv();
    });
    RC.hospitals(h.L.lat, h.L.lon, lang).then((list) => {
      if (lastHelp !== h) return;
      h.hosp = list && list.length ? list : demoNet ? demoHosp() : list; renderHosp();
    });
    if (lang !== 'en') RC.road(h.L.lat, h.L.lon, 'en').then((info) => { if (lastHelp === h && info) { h.roadEn = info; renderHelp(); } });
    if (demoNet) {
      setTimeout(() => {
        if (lastHelp !== h) return;
        if (h.road === undefined) { h.road = demoRoad(); renderHelp(); fillRv(); }
        if (h.hosp === undefined) { h.hosp = demoHosp(); renderHosp(); }
      }, 5000);
    }
  }
  /** डेमो का नमूना-डेटा: राष्ट्रीय राजमार्ग (1033 सबसे ऊपर) और 2 नमूना अस्पताल; हर जगह "डेमो डेटा" लिखा */
  function demoRoad() { const r = t('demo_road'); return { short: r, place: r + ' (' + t('demo_data') + ')', cls: 'nh', demo: true }; }
  function demoHosp() { return [[1, 1200], [2, 3400]].map(([i, d]) => ({ demoI: i, name: '', dist: d, lat: null, lon: null, phone: '', emergency: false, demo: true })); }
  function refetchRoad() {
    const h = lastHelp; if (!h || !h.net || h.native || (h.road && h.road.demo)) return;
    RC.road(h.L.lat, h.L.lon, lang).then((info) => { if (lastHelp === h && info) { h.road = info; renderHelp(); fillRv(); } });
  }
  const isTestMsg = (h) => demoMode || h.auto || (h.kind !== 'sos' && !!h.src && h.src.k !== 'src_real');
  const roadCls = () => (lastHelp && lastHelp.road ? lastHelp.road.cls : curRoad ? curRoad.cls : 'unknown');
  /** संदेश src/message.js से बनता है (Android ऐप भी उसी नियम से बनाता है) */
  function composeMsg(h) {
    if (h.nativeMsg) return h.nativeMsg; // Android ऐप ने वही संदेश भेजा (core/Message.kt, message.js जैसा)
    const P = h.L, e = h.e;
    return TyloMessage.compose(I, {
      lang, kind: h.kind, test: isTestMsg(h), smsPrefix: false,
      name: profile.name, vehicle: e ? e.vehicle : profile.vehicle, people: profile.people, fuel: profile.fuel,
      blood: profile.blood, med: profile.med, countdown: e ? e.countdown : 15,
      lat: P.lat, lon: P.lon, acc: P.acc, note: P.note || null,
      place: h.road && h.road.place ? h.road.place : '', addr: '', time: fmtDateTime(h.when),
      placeEn: h.road && h.road.demo ? I.t('en', 'demo_road') + ' (' + I.t('en', 'demo_data') + ')' : h.roadEn && h.roadEn.place ? h.roadEn.place : '',
    });
  }
  function renderHelp() {
    const h = lastHelp; if (!h) return;
    lastMsg = composeMsg(h);
    $('msg').textContent = lastMsg;
    const hr = $('helpRoad');
    if (!h.net) setT(hr, null);
    else if (h.road === undefined) setT(hr, L('help_road_wait'));
    else if (!h.road) setT(hr, L('help_road_na'));
    else if (h.road.demo) setParts(hr, [[L('help_road'), { r: h.road.short, c: { k: RCK[h.road.cls] } }], [L('demo_data')]]);
    else setT(hr, L('help_road'), { r: h.road.short || h.road.place, c: { k: RCK[h.road.cls] || L('rc_normal') } });
    const cs = profile.contacts.filter((c) => c.p);
    // Android ऐप में हर संपर्क के लिए WhatsApp (चैट खुलती है, संदेश भरा हुआ; भेजना इंसान दबाता है)
    const wa = (c) => (NATIVE ? `<button class="btn line small" data-wa="${esc(c.p)}">${esc(t('wa_send', { n: c.n || c.p }))}</button>` : '');
    $('helpContacts').innerHTML = cs.length
      ? cs.map((c) => `<div class="grid2"><a class="btn line small" href="sms:${encodeURIComponent(telOf(c.p))}?body=${encodeURIComponent(lastMsg)}">${esc(t('sms_to', { n: c.n || c.p }))}</a><a class="btn line small" href="tel:${encodeURIComponent(telOf(c.p))}">${esc(t('call_to', { n: c.n || c.p }))}</a></div>${wa(c)}`).join('')
      : `<p class="muted">${esc(t('no_contacts'))}</p>`;
    document.querySelectorAll('[data-wa]').forEach((b) => (b.onclick = () => {
      if (blocked()) { toast(L('demo_blocked')); return; }
      RN.call('whatsapp', { phone: b.dataset.wa, text: lastMsg }).catch(() => toast(L('wa_na')));
    }));
    $('nHelpAuto').hidden = !h.native || !!(ns && ns.lite);
    renderLines();
    renderHosp();
    // 500 मीटर के डेमो रक्षक: बीटा में नकली
    $('resp').innerHTML = ['A', 'B', 'C'].map((x, i) => `<p>• ${esc(t('resp_line', { name: t('resp_name', { x }), d: [180, 320, 470][i] }))}</p>`).join('');
  }
  /** सड़क के हिसाब से आपात नंबर (src/helplines.js): राष्ट्रीय राजमार्ग पर 1033 सबसे ऊपर */
  function renderLines() {
    const cls = roadCls();
    const html = HL.forRoadClass(cls).map((id) => {
      const h = HL.HELPLINES[id];
      const color = id === '1033' ? 'amber' : id === '108' ? 'main' : 'dark';
      return `<div class="hl"><a class="btn ${color}" href="tel:${h.num}">${esc(t(h.key))}</a>${id === '112' ? `<p class="muted small">${esc(t('els_note'))}</p>` : ''}</div>`;
    }).join('') + (cls === 'expressway' ? `<p class="note">${esc(t('expwy_note'))}</p>` : '');
    document.querySelectorAll('.hlbox').forEach((b) => (b.innerHTML = html));
  }
  /** नज़दीकी अस्पताल (OpenStreetMap, Overpass): सबसे पास के 3 */
  function renderHosp() {
    const h = lastHelp;
    let inner;
    if (!h || !h.net) inner = null;
    else if (h.hosp === undefined) inner = `<p class="muted">${esc(t('hosp_wait'))}</p>`;
    else if (h.hosp === null) inner = `<p class="muted">${esc(t('hosp_fail'))}</p>`;
    else if (!h.hosp.length) inner = `<p class="muted">${esc(t('hosp_none'))}</p>`;
    else inner = (h.hosp.some((x) => x.demo) ? `<span class="tag sim">${esc(t('demo_data'))}</span>` : '') + h.hosp.map((x) => {
      if (x.demo) return `<div class="hosp"><b>${esc(t('demo_hosp', { i: x.demoI }))}</b><span class="muted">${esc(t('hosp_dist', { d: (x.dist / 1000).toFixed(1) }))} · ${esc(t('demo_data'))}</span></div>`;
      const tel = RD.telHref(x.phone);
      const route = `https://www.google.com/maps/dir/?api=1&destination=${x.lat.toFixed(6)},${x.lon.toFixed(6)}`;
      return `<div class="hosp"><b>${esc(x.name || t('hosp_noname'))}</b><span class="muted">${esc(t('hosp_dist', { d: (x.dist / 1000).toFixed(1) }))}${x.emergency ? ' · ' + esc(t('hosp_er')) : ''}</span>` +
        `<div class="grid2">${tel ? `<a class="btn dark small" href="${esc(tel)}">${esc(t('hosp_call'))}</a>` : ''}<a class="btn line small" href="${esc(route)}" target="_blank" rel="noopener">${esc(t('hosp_route'))}</a></div></div>`;
    }).join('');
    document.querySelectorAll('.hospcard').forEach((c) => {
      c.hidden = inner == null;
      if (inner != null) c.innerHTML = `<h3>${esc(t('hosp_h'))}</h3>${inner}<p class="muted small">${esc(t('hosp_note'))}</p><p class="credit">${esc(t('osm_credit'))}</p>`;
    });
  }
  $('smsAll').onclick = $('rvSms').onclick = () => {
    if (blocked()) { toast(L('demo_blocked')); return; }
    const nums = profile.contacts.filter((c) => c.p).map((c) => telOf(c.p));
    if (!nums.length) { toast(L('need_contacts')); return; }
    location.href = `sms:${nums.join(',')}?body=${encodeURIComponent(lastMsg)}`;
  };
  $('shareBtn').onclick = async () => {
    if (blocked()) { toast(L('demo_blocked')); return; }
    try { if (navigator.share) { await navigator.share({ text: lastMsg }); return; } } catch (e) { return; }
    toast(L('share_na'));
    setTimeout(() => { location.href = 'https://wa.me/?text=' + encodeURIComponent(lastMsg); }, 1200);
  };
  function sos() { unlockAudio(); buildHelp(null, null, 'sos', true); log('sos', L('ev_sos')); go('help'); }
  $('sosBtn').onclick = sos;
  $('homeSos').onclick = sos;

  // ---------- राहवीर: कार्ड, और दुर्घटना के बाद पूरी स्क्रीन वाला मोड ----------
  let rvActive = false, rvTimer = null, rvAckAt = null;
  function fillRv() {
    $('rvName').textContent = profile.name || t('rv_no_name');
    $('rvBlood').textContent = profile.blood || t('rv_unknown');
    $('rvMed').textContent = profile.med || t('rv_none');
    const fam = profile.contacts.filter((c) => c.p).slice(0, 2);
    $('rvContacts').innerHTML = fam.length
      ? fam.map((c) => `<a class="btn line small" href="tel:${encodeURIComponent(telOf(c.p))}">${esc(t('rv_family', { n: c.n || c.p }))}</a>`).join('')
      : `<p class="muted">${esc(t('rv_family_none'))}</p>`;
    $('rvRakt').href = HL.LINKS.eraktkosh.url;
    renderLines();
    if (rvAckAt) { $('rvAckS').hidden = false; setT($('rvAckS'), L('rv_ack_done'), { t: fmtTime(rvAckAt) }); } else $('rvAckS').hidden = true;
  }
  // हर 5 सेकंड: कंपन और छोटी तेज़ आवाज़, जब तक कोई "मैं मदद कर रहा/रही हूँ" न दबाए
  function rvPulse() { tone(1200, 0, 0.18, 0.6); tone(1600, 0.22, 0.18, 0.6); vibrate([300, 120, 300]); }
  function stopRvPulse() { clearInterval(rvTimer); rvTimer = null; }
  function openRvMode() {
    rvActive = true; rvAckAt = null;
    body.classList.add('rvmode');
    go('rv');
    stopRvPulse(); rvPulse(); rvTimer = setInterval(rvPulse, 5000);
    wake();
    log('rv', L('ev_rv_open'));
    if (!auto) {
      notify(t('rv_notif_title'), t('rv_notif_body', { name: profile.name || t('rv_no_name'), b: profile.blood || t('rv_unknown') }),
        { tag: 'tylo-rv', renotify: true, requireInteraction: true, vibrate: [500, 200, 500, 200, 500] });
    }
  }
  function exitRvMode(keepActive) {
    body.classList.remove('rvmode');
    if (!keepActive) { rvActive = false; stopRvPulse(); }
  }
  $('rvAck').onclick = () => {
    stopRvPulse();
    if (!rvAckAt) { rvAckAt = new Date(); log('rv_ack', L('ev_rv_ack'), { t: fmtTime(rvAckAt) }); }
    fillRv();
  };
  $('rvMsg').onclick = () => { exitRvMode(true); go('help'); };
  $('openRv').onclick = () => { if (rvActive) body.classList.add('rvmode'); go('rv'); };
  $('rvExit').onclick = () => { exitRvMode(false); go('home'); };
  $('rvBtn').onclick = () => go('rv');

  // ---------- होम: स्थिति-कार्ड और पीली चेतावनियाँ ----------
  let warnHtml = '';
  function renderHome() {
    setT($('hsGuard'), (NATIVE ? nguard.guard : guardOn) ? L('guard_on') : L('guard_off'));
    const acc = NATIVE ? nguard.acc : loc.stats(Date.now()).acc;
    if (acc == null) setT($('hsGps'), L('gps_none_short'));
    else setT($('hsGps'), L('gps_short'), { m: Math.round(acc), q: { k: QK[TyloLocation.qualityLevel(acc)] } });
    setT($('hsContacts'), L('contacts_n'), { n: profile.contacts.filter((c) => c.p).length });
    setT($('hsMode'), demoMode ? L('mode_demo') : L('mode_real'));
    const w = [];
    if (permsChecked && !demoMode) {
      if (perm.gps !== 'ok' && perm.gps !== 'wait') w.push([L('warn_gps'), 'gps']);
      if (perm.motion !== 'ok' && perm.motion !== 'wait') w.push([L('warn_motion'), 'motion']);
    }
    if (!NATIVE && (perm.mic === 'no' || perm.mic === 'na')) w.push([L('warn_mic'), 'mic']);
    if (!NATIVE && (perm.notif === 'no' || perm.notif === 'na')) w.push([L('warn_notif'), 'notif']);
    // Android ऐप: जो अनुमति नहीं मिली, उसका नाम और कौन-सा काम बंद है, साथ में "अभी चालू करें"
    if (NATIVE && ns) {
      const p = ns.perms || {};
      const NW = { loc: L('warn_n_loc'), bg: L('warn_n_bg'), act: L('warn_n_act'), mic: L('warn_n_mic'), notif: L('warn_n_notif'), sms: L('warn_n_sms'), phone: L('warn_n_phone'), bt: L('warn_n_bt'), fsi: L('warn_n_fsi'), batt: L('warn_n_batt') };
      Object.keys(NW).forEach((k) => { if (p[k] === 'no') w.push([NW[k], 'n:' + k]); });
      if (p.bt !== 'no' && p.btOn === 'no') w.push([L('warn_n_bt_off'), 'n:btOn']);
    }
    if (!profile.contacts.some((c) => c.p)) w.push([L('warn_contacts'), 'setup']);
    const btnKey = (fix) => (fix === 'setup' ? L('warn_add') : fix.startsWith('n:') ? L('warn_enable_now') : L('warn_fix'));
    const html = w.map(([k, fix]) => `<div class="warn"><span>${esc(t(k))}</span><button data-warn="${fix}">${esc(t(btnKey(fix)))}</button></div>`).join('');
    if (html !== warnHtml) {
      warnHtml = html; $('homeWarn').innerHTML = html;
      document.querySelectorAll('[data-warn]').forEach((b) => (b.onclick = () => {
        const f = b.dataset.warn;
        if (f === 'setup') go('setup');
        else if (f === 'n:btOn') RN.call('oemOpen', { what: 'bt' }).catch(() => {});
        else if (f.startsWith('n:')) RN.call('openGate', { k: f.slice(2) }).catch(() => {});
        else openFix(f);
      }));
    }
  }

  // ---------- यात्रा: स्क्रीन जगाए रखना (Wake Lock) ----------
  let tripOn = false, wakeLock = null;
  async function wake() {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock && navigator.wakeLock.request) { wakeLock = await navigator.wakeLock.request('screen'); return true; }
    } catch (e) {}
    return false;
  }
  document.addEventListener('visibilitychange', () => { if ((tripOn || rvActive) && document.visibilityState === 'visible') wake(); });
  $('tripBtn').onclick = async () => {
    // Android ऐप: पहरा Android सेवा चलाती है (स्क्रीन बंद होने पर भी)
    if (RN) { go('guard'); RN.call('startGuard').then(refreshNative).catch(() => RN.call('openGate', {}).catch(() => {})); return; }
    unlockAudio();
    tripOn = true; lastRoadAt = 0;
    $('tripCard').hidden = false;
    log('trip', L('ev_trip'));
    nightCheck();
    go('guard');
    const ok = await wake();
    setT($('wakeS'), ok ? L('wake_on') : L('wake_na'));
  };

  // ---------- स्वचालित डेमो (वीडियो के लिए, लगभग 70 सेकंड) ----------
  // असली पहचान-इंजन और असली नमूना-डेटा। कोई SMS या कॉल नहीं जाती।
  let auto = null;
  const STOP = {};
  function wait(ms, A) {
    return new Promise((res, rej) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (A.stopped) { clearInterval(iv); rej(STOP); } else if (Date.now() - t0 >= ms) { clearInterval(iv); res(); }
      }, 100);
    });
  }
  function waitFor(cond, maxMs, A) {
    return new Promise((res, rej) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (A.stopped) { clearInterval(iv); rej(STOP); } else if (cond() || Date.now() - t0 >= maxMs) { clearInterval(iv); res(); }
      }, 100);
    });
  }
  function scrollToEl(id) { const el = $(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  async function runAutoDemo() {
    if (auto) return;
    const A = auto = { stopped: false, t0: Date.now(), madeDemo: !demoMode };
    if (A.madeDemo) setDemo(true); // नमूना-प्रोफ़ाइल, नकली नंबर; डेमो खत्म होते ही असली प्रोफ़ाइल
    unlockAudio();
    body.classList.add('autodemo');
    $('demoBar').hidden = false;
    const say = (k) => setT($('demoText'), k);
    const step = async (k, ms) => { if (A.stopped) throw STOP; say(k); await wait(ms, A); };
    try {
      log('autodemo', L('ev_autodemo'));
      if (alarm) { stopAlarm(); alarm = null; }
      exitRvMode(false); rvAckAt = null; lastHelp = null;
      det = newDetector();
      go('home'); await step(L('d_intro'), 3000);
      // 1. यात्रा-पहरा, 2. सड़क NH 35 (डेमो डेटा)
      go('guard'); curRoad = null; updateRoadLine(); guardOn = true; setState('armed', L('st_armed')); await step(L('d_guard'), 4000);
      curRoad = demoRoad(); updateRoadLine(); await step(L('d_road'), 4000);
      // 3. गड्ढा: अलार्म नहीं
      say(L('d_pothole')); await playTrace('bike_pothole', 4000, A); if (A.stopped) throw STOP;
      setState('armed', L('st_armed')); await step(L('d_pothole_ok'), 3000);
      // 4. बाइक-दुर्घटना, 5. लॉक-स्क्रीन जैसा अलार्म और 15 सेकंड की असली गिनती
      say(L('d_crash')); await playTrace('bike_crash_freefall', 4000, A); if (A.stopped) throw STOP;
      say(L('d_alarm'));
      await waitFor(() => alarm && alarm.left <= 7, 9000, A);
      say(L('d_alarm2'));
      await waitFor(() => !alarm, 12000, A);
      // 6. संदेश, 7. 1033, 112 और 108, 8. नज़दीकी अस्पताल
      if (cur !== 'help') go('help');
      await step(L('d_msg'), 5000);
      scrollToEl('helpLines'); await step(L('d_lines'), 5000);
      scrollToEl('helpHosp'); await step(L('d_hosp'), 5000);
      // 9. राहवीर स्क्रीन
      openRvMode(); await step(L('d_rv'), 4000);
      $('rvAck').click(); await step(L('d_rv_ack'), 3000);
      scrollToEl('rvHelper'); await step(L('d_rv2'), 4000);
      // 10. लॉग
      exitRvMode(true); go('log'); await step(L('d_log'), 4000);
      say(L('d_done'));
      A.seconds = Math.round((Date.now() - A.t0) / 1000);
      await wait(2000, A);
    } catch (e) {
      if (e !== STOP) throw e;
    } finally {
      endAutoDemo(A);
    }
  }
  function endAutoDemo(A) {
    if (auto !== A) return;
    auto = null;
    body.classList.remove('autodemo');
    $('demoBar').hidden = true;
    exitRvMode(false);
    guardOn = false; setState('', L('st_rest'));
    if (curRoad && curRoad.demo) { curRoad = null; updateRoadLine(); }
    if (A.madeDemo) setDemo(false);
    window.TYLO_LAST_DEMO_SECONDS = A.seconds || Math.round((Date.now() - A.t0) / 1000);
  }
  function stopAutoDemo() {
    if (!auto) return;
    const A = auto; A.stopped = true;
    if (playing) playing.stop = true;
    if (alarm) { stopAlarm(); alarm = null; det = newDetector(); }
    stopSpeak();
    endAutoDemo(A);
    go('home');
    toast(L('d_stopped'));
  }
  $('autoDemoBtn').onclick = () => runAutoDemo();
  $('demoStop').onclick = stopAutoDemo;

  // ---------- Android ऐप: स्थिति, सेटिंग, परीक्षण मोड, पहरा-सेवा, यात्रा रिकॉर्ड ----------
  /** प्रोफ़ाइल और भाषा Android को (केवल इसी फोन में रहती है) */
  function nativeSync() { if (RN) RN.call('setProfile', { profile: demoMode && realProfile ? realProfile : profile, lang, speed: speedCfg }).catch(() => {}); }
  async function refreshNative() {
    if (!RN) return;
    try { ns = await RN.call('status'); nguard = ns.guard || { guard: false }; } catch (e) { return; }
    renderNative(); renderHome();
  }
  const OEM_STEPS = [[/xiaomi|redmi|poco/, L('oem_xiaomi')], [/vivo|iqoo/, L('oem_vivo')], [/realme/, L('oem_realme')], [/oppo/, L('oem_oppo')], [/samsung/, L('oem_samsung')], [/oneplus/, L('oem_oneplus')]];
  function renderNative() {
    if (!ns) return;
    $('testBar').hidden = !ns.testMode;
    document.querySelectorAll('.litenote').forEach((el) => (el.hidden = !ns.lite)); // Lite: SMS और कॉल एक टैप में
    setT($('tmState'), ns.testMode ? L('tm_on_s') : L('tm_off_s'));
    setT($('tmBtn'), ns.testMode ? L('tm_turn_off') : L('tm_turn_on'));
    setT($('nsAuto'), ns.autoGuard ? L('ns_auto_on') : L('ns_auto_off'));
    $('tcFill').hidden = !ns.debug;
    $('ngSimBox').hidden = !ns.testMode;
    setT($('oemPhone'), L('oem_phone'), { b: ns.brand || '' });
    const o = String(ns.oem || '');
    setT($('oemSteps'), (OEM_STEPS.find(([re]) => re.test(o)) || [null, L('oem_other')])[1]);
    renderGuardNative();
  }
  function renderGuardNative() {
    const g = nguard || { guard: false };
    setT($('ngState'), g.guard ? L('ng_running') : L('ng_stopped'));
    setT($('ngToggle'), g.guard ? L('ng_stop') : L('home_trip'));
    const s = g.sats || {};
    if (g.guard && s.s > 0) setT($('ngGnss'), L('gnss_line'), { u: s.u, s: s.s, list: s.list }); else setT($('ngGnss'), L('gnss_none'));
    if (ns && ns.baroSensor === false) setT($('ngBaro'), L('baro_na'));
    else if (g.baro != null) setT($('ngBaro'), L('baro_line'), { p: g.baro.toFixed(1) });
    else setT($('ngBaro'), null);
    if (g.guard && !playing) {
      $('kSpeed').textContent = g.speed == null ? '–' : Math.round(g.speed);
      $('kG').textContent = g.g ? g.g.toFixed(2) : '–';
      $('kHz').textContent = g.hz || '–';
      chartBuf.push(g.g || 0); if (chartBuf.length > 300) chartBuf.shift();
      if (g.acc != null) setT($('gpsQ'), L('gps_short'), { m: Math.round(g.acc), q: { k: QK[TyloLocation.qualityLevel(g.acc)] } });
      else setT($('gpsQ'), L('gps_none'));
      if (!guardOn && g.mode === 'ARMED') { guardOn = true; setState('armed', L('st_armed')); }
      if (guardOn && g.mode !== 'ARMED') { guardOn = false; setState('', L('st_rest')); }
    }
    $('nrecLabels').hidden = !g.rec;
    if (g.rec) { setT($('nrecBtn'), L('nrec_stop')); setT($('nrecS'), L('nrec_status'), { s: g.rec.s, n: g.rec.n, l: g.rec.l }); }
    else { setT($('nrecBtn'), L('nrec_start')); if (g.lastRec) setT($('nrecS'), L('nrec_saved'), { f: g.lastRec }); }
  }
  /** Android ने भेजा मदद-संदेश: मदद-स्क्रीन पर वही संदेश, सड़क और अस्पताल */
  function applyNativeHelp(h) {
    if (!h || !h.msg) return;
    const list = (a) => (a == null ? (h.placesFailed ? null : undefined) : a.map((x) => ({ name: x.name, lat: x.lat, lon: x.lon, dist: x.dist, phone: x.phone, emergency: !!x.er })));
    lastHelp = {
      native: true, nativeMsg: h.msg, kind: h.kind, net: h.lat != null, auto: false, e: null, src: null,
      L: { lat: h.lat, lon: h.lon, acc: h.acc }, when: new Date(h.at),
      road: h.place || h.short ? { place: h.place, short: h.short, cls: h.cls } : null, hosp: list(h.hosp),
    };
    renderHelp(); fillRv();
  }
  // परीक्षण मोड बंद करना: दो बार पक्का करना ज़रूरी (चालू करना तुरंत)
  function tmAsk(k, yesK, yes) {
    setT($('tmText'), k); setT($('tmYes'), yesK); $('tmModal').hidden = false;
    $('tmYes').onclick = () => { $('tmModal').hidden = true; yes(); };
  }
  $('tmNo').onclick = () => { $('tmModal').hidden = true; };
  $('tmBtn').onclick = () => {
    if (!ns) return;
    if (!ns.testMode) { RN.call('setTestMode', { on: true }).then(() => { toast(L('tm_on_done')); refreshNative(); }).catch(() => {}); return; }
    tmAsk(L('tm_c1'), L('tm_c1_yes'), () => tmAsk(L('tm_c2'), L('tm_c2_yes'), () =>
      RN.call('setTestMode', { on: false, confirm: 2 }).then(() => { toast(L('tm_off_done')); refreshNative(); }).catch(() => {})));
  };
  $('nsPerms').onclick = () => { if (RN) RN.call('openGate', {}).catch(() => {}); };
  $('nsAuto').onclick = () => { if (ns) RN.call('setAutoGuard', { on: !ns.autoGuard }).then(refreshNative).catch(() => {}); };
  const oem = (what) => RN.call('oemOpen', { what }).then((r) => { if (!r || !r.opened) toast(L('oem_open_fail')); }).catch(() => toast(L('oem_open_fail')));
  $('oemAuto').onclick = () => oem('auto');
  $('oemBatt').onclick = () => oem('batt');
  $('ngToggle').onclick = () => {
    (nguard.guard ? RN.call('stopGuard') : RN.call('startGuard')).then(() => setTimeout(refreshNative, 600)).catch(() => RN.call('openGate', {}).catch(() => {}));
  };
  $('ngSim').onclick = () => { RN.call('simulateCrash').then(() => setTimeout(refreshNative, 600)).catch(() => toast(L('ng_sim_off'))); };
  $('nrecBtn').onclick = () => { RN.call('rec', { cmd: nguard.rec ? 'stop' : 'start' }).then(() => setTimeout(refreshNative, 600)).catch(() => RN.call('openGate', {}).catch(() => {})); };
  const LAB = { pothole: L('lab_pothole'), breaker: L('lab_breaker'), brake: L('lab_brake'), drop: L('lab_drop') };
  document.querySelectorAll('[data-lab]').forEach((b) => (b.onclick = () => {
    RN.call('rec', { cmd: 'label', label: b.dataset.lab }).then(() => toast(L('lab_done'), { l: { k: LAB[b.dataset.lab] } })).catch(() => {});
  }));
  $('nrecShare').onclick = () => { RN.call('rec', { cmd: 'share' }).catch(() => toast(L('nrec_none'))); };
  // केवल debug APK: mobile/test-contacts.local.json वाले परीक्षण संपर्क खानों में भरना (सहेजना यूज़र करता है)
  $('tcFill').onclick = () => {
    RN.call('fillTestContacts').then((r) => {
      const cs = r && Array.isArray(r.contacts) ? r.contacts : null;
      if (!cs) { toast(L('tc_none')); return; }
      for (let i = 0; i < 5; i++) {
        const c = cs[i] || {};
        $('cn' + i).value = c.n || ''; $('cp' + i).value = c.p || ''; $('cr' + i).value = c.r || '';
      }
      toast(L('tc_done'));
    }).catch(() => toast(L('tc_none')));
  };
  if (RN) {
    RN.on('status', (d) => { nguard = d || { guard: false }; if (ns) ns.guard = nguard; renderGuardNative(); if (cur === 'home') renderHome(); });
    RN.on('log', (e) => { nlog.unshift(e); nlog = nlog.slice(0, 300); if (cur === 'log') renderLog(); });
    RN.on('help', applyNativeHelp);
    RN.on('rec', () => refreshNative());
    // Android पहरा-सेवा की गति-चेतावनी और रात की सलाह (बोलना और कंपन वहीं होता है; यहाँ केवल छोटी सूचना)
    RN.on('speed', (d) => { if (d && d.v != null) toast(L('speed_warn'), { v: d.v }); });
    RN.on('night', () => toast(L('night_warn')));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshNative(); });
    RN.call('getLog').then((r) => { nlog = (r && r.log) || []; renderLog(); }).catch(() => {});
    // पिछले 1 घंटे में भेजा मदद-संदेश हो, तो मदद-स्क्रीन पर वही
    RN.call('lastHelp').then((r) => { const h = r && r.help; if (h && Date.now() - Date.parse(h.at) < 3600e3) applyNativeHelp(h); }).catch(() => {});
    nativeSync();
    refreshNative();
  }

  // ---------- शुरुआत ----------
  translateAll();
  renderSetup();
  renderSpeed();
  buildSteps();
  renderLangButtons();
  PERMS.forEach((k) => setPerm(k, perm[k]));
  try { if (new URLSearchParams(location.search).get('demo') === '1') setDemo(true); } catch (e) {}

  // स्प्लैश: सड़क वाला एनिमेशन, फिर भाषा (पहली बार), फिर अनुमति-कार्ड
  (function splash() {
    const el = $('splash');
    let done = false;
    function finish(fast) {
      if (done) return; done = true;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      body.classList.remove('splashing');
      if (fast || reduce) el.remove();
      else { el.classList.add('out'); setTimeout(() => el.remove(), 500); }
      if (!firstRun) beginPerms();
    }
    if (!el) { if (!firstRun) beginPerms(); return; }
    el.addEventListener('click', () => finish(true));
    el.addEventListener('touchstart', () => finish(true), { passive: true });
    setTimeout(() => finish(false), 2500);
  })();
  go(firstRun ? 'lang' : 'home');
  // बिना इंटरनेट: https पर (और जाँच के लिए localhost पर) ज़रूरी फ़ाइलें फोन में सहेजना
  // (Android ऐप में फ़ाइलें पहले से फोन में हैं, वहाँ service worker नहीं)
  try { if (!NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}

  // ब्राउज़र-जाँच के लिए (कोई असर नहीं)
  window.TYLO_APP = {
    go, setLang, setDemo, openFix, runAutoDemo, stopAutoDemo, normPhone, cancelRegex, composeMsg, toast,
    speedCfg: () => Object.assign({}, speedCfg), profile: () => JSON.parse(JSON.stringify(profile)),
    state: () => ({ cur, lang, auto: !!auto, guardOn, tripOn, curRoad, alarm: !!alarm, rv: rvActive, rvPulse: !!rvTimer, demo: demoMode, flow: flow ? { k: flow.queue[flow.i], mode: flow.mode } : null, perm: Object.assign({}, perm), help: lastHelp ? { kind: lastHelp.kind, road: lastHelp.road, hosp: lastHelp.hosp } : null }),
  };
})();

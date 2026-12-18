/* TYLO रक्षक बीटा 0.3: स्क्रीनें, भाषा, सेंसर, अलार्म, मदद-संदेश और स्वचालित डेमो
 * हर दिखने वाला शब्द src/i18n.js से आता है: t('कुंजी') या L('कुंजी')। L केवल कुंजी लौटाता है,
 * ताकि tools/check_i18n.js हर इस्तेमाल हुई कुंजी पकड़ सके।
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const I = window.TyloI18n;
  const L = (k) => k; // कुंजी का निशान (अनुवाद बाद में होता है)
  // स्प्लैश और भाषा-स्क्रीन सबसे पहले आते हैं, पर ऊपर की बटन-पट्टी में नहीं दिखते
  const ORDER = ['perm', 'home', 'setup', 'guard', 'alarm', 'help', 'rv', 'log'];
  const DEMO_LOC = { lat: 25.4762, lon: 80.3359 };

  // ---------- भंडारण (ब्राउज़र रोक दे तब भी ऐप चले) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tylo_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('tylo_' + k, JSON.stringify(v)); } catch (e) { /* निजी मोड */ } },
  };
  let profile = store.get('profile', null);
  if (!profile || !Array.isArray(profile.contacts)) profile = { name: '', vehicle: 'bike', blood: '', med: '', contacts: [] };
  while (profile.contacts.length < 5) profile.contacts.push({ n: '', p: '' });
  let events = store.get('events', []);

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
    translateAll();
    buildSteps(); go(cur, true);
    renderLangButtons();
    if (lastHelp) renderHelp();
    renderLog(); renderHome(); fillRv(); updateGpsLine();
    if (lastRunAll) $('runAll').onclick();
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
  $('langGo').onclick = () => { store.set('lang', lang); go(autoSkip ? 'home' : 'perm'); };

  // ---------- छोटी सूचना (toast) ----------
  let toastTimer = null;
  function toast(k, v) {
    const el = $('toast'); setT(el, k, v); el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 4000);
  }

  // ---------- अंक और समय: हमेशा अंग्रेज़ी अंकों में ----------
  const pad = (n) => String(n).padStart(2, '0');
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const fmtDateTime = (d) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}, ${fmtTime(d)}`;

  // ---------- स्क्रीनें ----------
  let cur = 'perm';
  function go(id, keepScroll) {
    cur = id;
    document.querySelectorAll('section.screen').forEach((s) => s.classList.toggle('on', s.id === 's-' + id));
    document.querySelectorAll('#steps button').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
    document.body.classList.toggle('bare', id === 'lang');
    const i = ORDER.indexOf(id);
    $('prevBtn').disabled = i <= 0;
    setT($('nextBtn'), id === 'guard' ? L('nav_next_test') : id === 'alarm' ? L('nav_next_help') : i === ORDER.length - 1 ? L('nav_next_home') : L('nav_next'));
    if (id === 'guard') updateGpsLine();
    if (id === 'home') renderHome();
    if (id === 'rv') fillRv();
    if (id === 'log') renderLog();
    if (!keepScroll) window.scrollTo(0, 0);
  }
  function buildSteps() {
    const steps = $('steps'); steps.innerHTML = '';
    ORDER.forEach((id, i) => {
      const b = document.createElement('button');
      b.dataset.id = id; b.textContent = (i + 1) + '. ' + t(document.getElementById('s-' + id).dataset.titleKey);
      b.onclick = () => go(id); steps.appendChild(b);
    });
  }
  document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $('prevBtn').onclick = () => { const i = ORDER.indexOf(cur); if (i > 0) go(ORDER[i - 1]); };
  $('nextBtn').onclick = () => {
    if (cur === 'perm') return leavePerm(!permReady());
    if (cur === 'setup') return saveSetup();
    if (cur === 'guard') return replay('bike_crash_freefall');
    if (cur === 'alarm') return finishAlarm('manual_next');
    const i = ORDER.indexOf(cur);
    go(i === ORDER.length - 1 ? 'home' : ORDER[i + 1]);
  };

  // ---------- लॉग (कुंजी और मान सहेजे जाते हैं, दिखते चुनी भाषा में) ----------
  function log(type, k, v, extra) {
    const e = Object.assign({ at: new Date().toISOString(), type, k, v: v || null }, extra || {});
    events.unshift(e); events = events.slice(0, 300); store.set('events', events);
    if (cur === 'log') renderLog();
  }
  function renderLog() {
    $('log').innerHTML = events.length
      ? events.map((e) => `<div><b>${fmtTime(new Date(e.at))}</b> · ${esc(e.k ? t(e.k, e.v) : e.text || '')}</div>`).join('')
      : `<div class="muted">${esc(t('log_empty'))}</div>`;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function download(name, obj) {
    try {
      const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { /* पुराने ब्राउज़र */ }
  }
  $('logSave').onclick = () => download('tylo-log.json', events.map((e) => Object.assign({ text: e.k ? t(e.k, e.v) : e.text }, e)));
  $('logClear').onclick = () => { events = []; store.set('events', events); renderLog(); };

  // ---------- सेटअप: भारतीय मोबाइल नंबर की जाँच ----------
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
  function renderSetup() {
    $('fName').value = profile.name; $('fVehicle').value = profile.vehicle; $('fBlood').value = profile.blood; $('fMed').value = profile.med;
    $('contacts').innerHTML = profile.contacts.map((c, i) => `<div class="row"><div><label for="cn${i}" data-i18n="c_name" data-i18n-vars='{"i":${i + 1}}'>${esc(t('c_name', { i: i + 1 }))}</label><input id="cn${i}" value="${esc(c.n)}"></div><div><label for="cp${i}" data-i18n="c_phone">${esc(t('c_phone'))}</label><input id="cp${i}" inputmode="tel" autocomplete="tel" value="${esc(c.p)}" data-i18n-ph="c_phone_ph" placeholder="${esc(t('c_phone_ph'))}"></div></div>`).join('');
  }
  /** सेटअप के खाने पढ़कर जाँचना। लौटाता है { contacts, errors: [{k, v}] } */
  function readContacts() {
    const errors = [], contacts = [];
    profile.contacts.forEach((_, i) => {
      const n = $('cn' + i).value.trim(), raw = $('cp' + i).value, p = normPhone(raw);
      const bad = p === null || (p === '' && n !== '');
      $('cp' + i).classList.toggle('bad', bad);
      if (bad) errors.push([L('err_phone'), { i: i + 1 }]);
      contacts.push({ n, p: p || '' });
    });
    if (!errors.length && !contacts.some((c) => c.p)) { errors.push([L('err_need_one')]); $('cp0').classList.add('bad'); }
    return { contacts, errors };
  }
  function showErrors(errors) {
    const box = $('setupErr'); box.innerHTML = '';
    errors.forEach(([k, v]) => { const d = document.createElement('div'); setT(d, k, v); box.appendChild(d); });
    if (errors.length) box.scrollIntoView({ block: 'center' });
  }
  function saveSetup() {
    const r = readContacts();
    showErrors(r.errors);
    if (r.errors.length) return false;
    profile = { name: $('fName').value.trim(), vehicle: $('fVehicle').value, blood: $('fBlood').value, med: $('fMed').value.trim(), contacts: r.contacts };
    store.set('profile', profile); det = newDetector();
    log('setup', L('ev_setup'), { v: { k: profile.vehicle === 'car' ? L('veh_car') : L('veh_bike') }, n: profile.contacts.filter((c) => c.p).length });
    toast(L('setup_ok'));
    go('guard');
    return true;
  }
  $('saveSetup').onclick = saveSetup;
  $('testSms').onclick = () => {
    if (auto) { toast(L('demo_blocked')); return; }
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
      if (e.type === 'armed') { guardOn = true; setState('armed', L('st_armed')); log('armed', L('ev_armed'), { src }); }
      if (e.type === 'disarmed') { guardOn = false; setState('', L('st_rest')); log('disarmed', L('ev_disarmed')); }
      if (e.type === 'candidate') setState('eval', L('st_eval'), { g: e.peak });
      if (e.type === 'rejected') { setState('armed', L('st_armed')); log('rejected', L('ev_rejected'), { g: e.peakG, why: reasonOf(e.reason), src }); }
      if (e.type === 'crash') {
        log('crash', L('ev_crash'), { src, g: e.peakG, d: e.tiltDeg, n: e.severity, sev: sevOf(e) }, { crash: e });
        if (!e.capped) startAlarm(e, src);
      }
    }
    if (cur === 'home') renderHome();
  }

  // ---------- सेंसर ----------
  let hzCount = 0, lastG = 0, motionOn = false, gotMotion = false, gpsWatch = null;
  const loc = new TyloLocation.LocationTracker();
  const chartBuf = [];
  const QK = { vgood: L('q_vgood'), good: L('q_good'), ok: L('q_ok'), weak: L('q_weak') };

  // ---------- अनुमतियाँ ----------
  // स्थिति: wait बाकी, busy जाँच, ok मिली, no नहीं मिली, na इस फोन में नहीं है
  const perm = { motion: 'wait', gps: 'wait', mic: 'wait', notif: 'wait' };
  const PST = { wait: [L('pst_wait'), ''], busy: [L('pst_busy'), ''], ok: [L('pst_ok'), 'ok'], no: [L('pst_no'), 'no'], na: [L('pst_na'), 'na'] };
  const PID = { motion: 'stMotion', gps: 'stGps', mic: 'stMic', notif: 'stNotif' };
  const PMSG = { motion: 'pMotionS', gps: 'pGpsS', mic: 'pMicS', notif: 'pNotifS' };
  function setPerm(k, st, msgKey, msgVars) {
    perm[k] = st;
    const el = $(PID[k]); setT(el, PST[st][0]); el.className = 'pst ' + PST[st][1];
    if (msgKey !== undefined) setT($(PMSG[k]), msgKey, msgVars);
    const ready = permReady();
    $('permGo').disabled = !ready;
    setT($('permGoS'), ready ? L('perm_go_ready') : L('perm_go_wait'));
  }
  function permReady() { return perm.motion === 'ok' && perm.gps === 'ok'; }

  // क. सेंसर: Android अनुमति नहीं पूछता, इसलिए "मिली" तभी जब 2 सेकंड में असली डेटा आए
  function startMotion() {
    if (!motionOn) { window.addEventListener('devicemotion', onMotion); motionOn = true; }
    return new Promise((res) => {
      const t0 = Date.now();
      const chk = setInterval(() => {
        if (gotMotion) { clearInterval(chk); res(true); } else if (Date.now() - t0 >= 2000) { clearInterval(chk); res(false); }
      }, 100);
    });
  }
  $('pMotion').onclick = async () => {
    if (typeof DeviceMotionEvent === 'undefined') { setPerm('motion', 'na', L('m_motion_na')); return; }
    setPerm('motion', 'busy', L('m_motion_wait'));
    // iPhone (और नए Chrome) में requestPermission होता है; "मिली" फिर भी तभी, जब असली डेटा आए
    let refused = false;
    try {
      if (typeof DeviceMotionEvent.requestPermission === 'function') refused = (await DeviceMotionEvent.requestPermission()) !== 'granted';
    } catch (e) { refused = true; }
    const ok = await startMotion();
    if (ok) { setPerm('motion', 'ok', L('m_motion_ok')); log('perm', L('ev_perm_motion')); }
    else if (refused) setPerm('motion', 'no', L('m_motion_refused'));
    else setPerm('motion', 'na', L('m_motion_nodata'));
  };

  // ख. लोकेशन: सबसे ऊँची सटीकता
  function startGps() {
    if (gpsWatch != null || !navigator.geolocation) return;
    try {
      gpsWatch = navigator.geolocation.watchPosition(onFix, (err) => {
        if (err.code === 1) { setPerm('gps', 'no', L('m_gps_denied')); try { navigator.geolocation.clearWatch(gpsWatch); } catch (e) {} gpsWatch = null; }
        else if (perm.gps !== 'ok') setT($('pGpsS'), L('m_gps_slow'));
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch (e) { setPerm('gps', 'na', L('m_gps_na')); }
  }
  $('pGps').onclick = () => {
    if (!navigator.geolocation) { setPerm('gps', 'na', L('m_gps_na')); return; }
    setPerm('gps', 'busy', L('m_gps_search'));
    startGps();
  };
  function onFix(p) {
    const c = p.coords;
    const r = loc.add({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed, t: Date.now() });
    if (!r.accepted) { if (r.reason === 'छलांग') log('gps', L('ev_gps_jump'), { v: r.impliedKmh }); return; }
    const v = loc.speedKmh(Date.now());
    $('kSpeed').textContent = v == null ? '–' : Math.round(v);
    if (perm.gps !== 'ok') log('perm', L('ev_perm_gps'));
    setPerm('gps', 'ok', L('m_gps_ok'), { acc: Math.round(c.accuracy), q: { k: QK[TyloLocation.qualityLevel(c.accuracy)] }, dp: TyloDigipin.encode(c.latitude, c.longitude) || '–' });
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

  // ग. माइक: केवल अनुमति लेना, मिलते ही तुरंत बंद
  $('pMic').onclick = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setPerm('mic', 'na', L('m_mic_na')); return; }
    setPerm('mic', 'busy', null);
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((x) => x.stop()); // तुरंत बंद, कुछ रिकॉर्ड नहीं
      setPerm('mic', 'ok', L('m_mic_ok'));
    } catch (e) {
      if (e && e.name === 'NotFoundError') setPerm('mic', 'na', L('m_mic_none'));
      else setPerm('mic', 'no', L('m_mic_no'));
    }
  };

  // घ. सूचनाएँ (वैकल्पिक)
  $('pNotif').onclick = async () => {
    if (typeof window.Notification !== 'function') { setPerm('notif', 'na', L('m_notif_na')); return; }
    try {
      const r = await Notification.requestPermission();
      if (r === 'granted') setPerm('notif', 'ok', L('m_notif_ok')); else setPerm('notif', 'no', L('m_notif_no'));
    } catch (e) { setPerm('notif', 'no', L('m_notif_no')); }
  };
  function notify(text) {
    try {
      if (typeof window.Notification !== 'function' || Notification.permission !== 'granted') return;
      const opt = { body: text, icon: 'icon.svg', tag: 'tylo-alarm', lang };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(t('brand'), opt)).catch(() => {});
      else new Notification(t('brand'), opt);
    } catch (e) { /* कुछ फोन में सीधी सूचना नहीं बनती */ }
  }

  // आगे बढ़ना: demo = true हो तो "डेमो मोड"
  let demoMode = false;
  function leavePerm(demo) {
    demoMode = !!demo;
    $('demoBadge').hidden = !demoMode;
    if (demoMode) log('demo', L('ev_demo'));
    else store.set('permsOk', true);
    go('home');
  }
  $('permGo').onclick = () => { if (permReady()) leavePerm(false); };
  $('permDemo').onclick = () => leavePerm(true);

  // अगली बार: अनुमतियाँ पहले से मिली हों तो यह स्क्रीन छोड़कर सीधे होम
  let autoSkip = false;
  async function autoPerms() {
    if (!store.get('permsOk', false)) return false;
    if (!navigator.geolocation || typeof DeviceMotionEvent === 'undefined') return false;
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const g = await navigator.permissions.query({ name: 'geolocation' });
        if (g.state !== 'granted') return false;
      }
    } catch (e) { /* Permissions API न हो तो सहेजी बात पर भरोसा */ }
    // सेंसर बिना पूछे 2 सेकंड में डेटा दे, तभी स्क्रीन छोड़ें (iPhone में हर बार पूछना पड़ता है)
    if (!(await startMotion())) return false;
    setPerm('motion', 'ok', L('m_motion_ok'));
    startGps();
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const m = await navigator.permissions.query({ name: 'microphone' });
        if (m.state === 'granted') setPerm('mic', 'ok', L('m_already'));
      }
    } catch (e) {}
    if (typeof window.Notification === 'function' && Notification.permission === 'granted') setPerm('notif', 'ok', L('m_already'));
    return true;
  }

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
    if (!playing) { $('kHz').textContent = hzCount || '–'; $('kG').textContent = lastG ? lastG.toFixed(2) : '–'; }
    hzCount = 0; drawChart();
    if (cur === 'guard') { updateGpsLine(); if (!playing) { const v = loc.speedKmh(Date.now()); $('kSpeed').textContent = v == null ? '–' : Math.round(v); } }
    if (cur === 'home') renderHome();
  }, 1000);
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
  let lastRunAll = false;

  // ---------- अलार्म ----------
  let alarm = null, actx = null, vibWarned = false;
  function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
  function beep() {
    try { if (actx) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.35); } } catch (e) {}
    try {
      // ब्राउज़र पहली बार छूने से पहले कंपन रोकता है; तब कोशिश ही न करें
      const touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
      if (navigator.vibrate) { if (touched) navigator.vibrate([400]); }
      else if (!vibWarned) { vibWarned = true; toast(L('vibrate_na')); }
    } catch (e) {}
  }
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

  function startAlarm(e, src) {
    if (alarm) return;
    alarm = { e, src, left: e.countdown, startedAt: Date.now(), impactWall: Date.now() - (e.t - e.impactT) };
    const parts = [[e.vehicle === 'car' ? L('veh_car') : L('veh_bike')], [L('why_g'), { g: e.peakG }], [L('why_tilt'), { d: e.tiltDeg }], [L('why_sev'), { s: sevOf(e) }]];
    if (e.still) parts.push([L('why_still')]);
    setParts($('alarmWhy'), parts);
    $('count').textContent = alarm.left; go('alarm'); beep();
    speak(t('alarm_speak', { n: alarm.left }));
    if (auto) setT($('listenS'), L('listen_say')); else listen();
    notify(t('notif_alarm', { n: alarm.left }));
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
    if (!alarm) { buildHelp(null); go('help'); return; }
    stopAlarm();
    const a = alarm; alarm = null; det = newDetector();
    const secs = ((Date.now() - a.impactWall) / 1000).toFixed(1);
    buildHelp(a.e, a.src);
    log('alert', why === 'timeout' ? L('ev_alert_to') : L('ev_alert_user'), { s: secs }, { secondsFromImpact: +secs });
    go('help');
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

  // ---------- मदद-संदेश (चुनी भाषा में, नीचे एक अंग्रेज़ी पंक्ति) ----------
  let lastMsg = '', lastHelp = null;
  // दुर्घटना की जगह: src/location.js से (10 सेकंड की सबसे सटीक रीडिंग, या रुकी गाड़ी पर औसत)
  function where() {
    const c = loc.crashLocation(Date.now());
    if (!c) return { lat: DEMO_LOC.lat, lon: DEMO_LOC.lon, acc: null, note: [L('msg_demo_loc')] };
    const s = Math.round(c.ageS);
    let note = null;
    if (c.method === 'weak') note = [L('msg_weak'), { s }];
    else if (!c.fresh) note = [L('msg_stale'), { s }];
    return { lat: c.lat, lon: c.lon, acc: c.acc, note };
  }
  function buildHelp(e, src) {
    lastHelp = { e, src, L: where(), when: new Date() };
    renderHelp();
  }
  function renderHelp() {
    const { e, src, when } = lastHelp, P = lastHelp.L;
    const dp = TyloDigipin.encode(P.lat, P.lon) || '–';
    const url = `https://maps.google.com/?q=${P.lat.toFixed(6)},${P.lon.toFixed(6)}`;
    const name = profile.name || t('msg_user');
    const isTest = src && !(src.k === 'src_real');
    const lines = [
      t('msg_title', { name }),
      t('msg_time', { t: fmtDateTime(when) }),
      t('msg_place', { url }),
    ];
    if (P.note) lines.push(t(P.note[0], P.note[1]));
    lines.push('DIGIPIN: ' + dp);
    lines.push(P.acc != null ? t('msg_acc', { m: Math.round(P.acc) }) : t('msg_acc_unknown'));
    if (e) lines.push(t('msg_vehicle', { v: { k: e.vehicle === 'car' ? L('veh_car') : L('veh_bike') }, sp: e.speedBefore == null ? t('msg_unknown') : Math.round(e.speedBefore) + ' km/h', sev: sevOf(e) }));
    else lines.push(t('msg_sos'));
    if (profile.blood) lines.push(t('msg_blood', { b: profile.blood }));
    lines.push(t('msg_call'));
    lines.push(t('msg_sign') + (isTest ? ' ' + t('msg_test') : ''));
    if (lang !== 'en') lines.push('', I.fill(I.EN_LINE, { name: profile.name || I.t('en', 'msg_user'), url, dp }, 'en'));
    lastMsg = lines.join('\n');
    $('msg').textContent = lastMsg;
    const cs = profile.contacts.filter((c) => c.p);
    $('helpContacts').innerHTML = cs.length
      ? cs.map((c) => `<div class="grid2"><a class="btn line small" href="sms:${encodeURIComponent(telOf(c.p))}?body=${encodeURIComponent(lastMsg)}">${esc(t('sms_to', { n: c.n || c.p }))}</a><a class="btn line small" href="tel:${encodeURIComponent(telOf(c.p))}">${esc(t('call_to', { n: c.n || c.p }))}</a></div>`).join('')
      : `<p class="muted">${esc(t('no_contacts'))}</p>`;
    // 500 मीटर के डेमो रक्षक: बीटा में नकली
    $('resp').innerHTML = ['A', 'B', 'C'].map((x, i) => `<p>• ${esc(t('resp_line', { name: t('resp_name', { x }), d: [180, 320, 470][i] }))}</p>`).join('');
  }
  $('smsAll').onclick = () => {
    if (auto) { toast(L('demo_blocked')); return; }
    const nums = profile.contacts.filter((c) => c.p).map((c) => telOf(c.p));
    if (!nums.length) { toast(L('need_contacts')); return; }
    location.href = `sms:${nums.join(',')}?body=${encodeURIComponent(lastMsg)}`;
  };
  $('shareBtn').onclick = async () => {
    if (auto) { toast(L('demo_blocked')); return; }
    try { if (navigator.share) { await navigator.share({ text: lastMsg }); return; } } catch (e) { return; }
    toast(L('share_na'));
    setTimeout(() => { location.href = 'https://wa.me/?text=' + encodeURIComponent(lastMsg); }, 1200);
  };
  function sos() { unlockAudio(); buildHelp(null); log('sos', L('ev_sos')); go('help'); }
  $('sosBtn').onclick = sos;
  $('homeSos').onclick = sos;

  // ---------- राहवीर ----------
  function fillRv() {
    $('rvName').textContent = profile.name || t('rv_no_name');
    $('rvBlood').textContent = profile.blood || t('rv_unknown');
    $('rvMed').textContent = profile.med || t('rv_none');
    $('rvContacts').innerHTML = profile.contacts.filter((c) => c.p).slice(0, 2).map((c) => `<a class="btn line small" href="tel:${encodeURIComponent(telOf(c.p))}">${esc(t('rv_family', { n: c.n || c.p }))}</a>`).join('');
  }
  $('rvBtn').onclick = () => go('rv');

  // ---------- होम: स्थिति-कार्ड ----------
  function renderHome() {
    setT($('hsGuard'), guardOn ? L('guard_on') : L('guard_off'));
    const s = loc.stats(Date.now());
    if (s.acc == null) setT($('hsGps'), L('gps_none_short'));
    else setT($('hsGps'), L('gps_short'), { m: Math.round(s.acc), q: { k: QK[s.level] } });
    setT($('hsContacts'), L('contacts_n'), { n: profile.contacts.filter((c) => c.p).length });
    setT($('hsMode'), demoMode ? L('mode_demo') : L('mode_real'));
  }

  // ---------- यात्रा: स्क्रीन जगाए रखना (Wake Lock) ----------
  let tripOn = false, wakeLock = null;
  async function wake() {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock && navigator.wakeLock.request) { wakeLock = await navigator.wakeLock.request('screen'); return true; }
    } catch (e) {}
    return false;
  }
  document.addEventListener('visibilitychange', () => { if (tripOn && document.visibilityState === 'visible') wake(); });
  $('tripBtn').onclick = async () => {
    unlockAudio();
    tripOn = true;
    $('tripCard').hidden = false;
    log('trip', L('ev_trip'));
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
    const A = auto = { stopped: false, t0: Date.now() };
    unlockAudio();
    document.body.classList.add('autodemo');
    $('demoBar').hidden = false;
    const say = (k) => setT($('demoText'), k);
    const step = async (k, ms) => { if (A.stopped) throw STOP; say(k); await wait(ms, A); };
    try {
      log('autodemo', L('ev_autodemo'));
      if (alarm) { stopAlarm(); alarm = null; }
      det = newDetector();
      go('home'); await step(L('d_intro'), 4000);
      go('guard'); setState('', L('st_rest')); await step(L('d_guard'), 4000);
      await step(L('d_guard2'), 4000);
      say(L('d_pothole')); await playTrace('bike_pothole', 4000, A); if (A.stopped) throw STOP;
      await step(L('d_pothole_ok'), 4000);
      say(L('d_crash')); await playTrace('bike_crash_freefall', 4000, A); if (A.stopped) throw STOP;
      // अब अलार्म की असली 15 सेकंड की गिनती चल रही है
      say(L('d_alarm'));
      await waitFor(() => alarm && alarm.left <= 7, 9000, A);
      say(L('d_alarm2'));
      await waitFor(() => !alarm, 12000, A);
      if (cur !== 'help') go('help');
      await step(L('d_help'), 4000);
      scrollToEl('msg'); await step(L('d_help_en'), 4000);
      scrollToEl('helpContactsCard'); await step(L('d_help2'), 4000);
      scrollToEl('respCard'); await step(L('d_help3'), 4000);
      go('rv'); await step(L('d_rv'), 4000);
      scrollToEl('rvHelper'); await step(L('d_rv2'), 4000);
      go('log'); await step(L('d_log'), 4000);
      say(L('d_done'));
      A.seconds = Math.round((Date.now() - A.t0) / 1000);
      await wait(3000, A);
    } catch (e) {
      if (e !== STOP) throw e;
    } finally {
      endAutoDemo(A);
    }
  }
  function endAutoDemo(A) {
    if (auto !== A) return;
    auto = null;
    document.body.classList.remove('autodemo');
    $('demoBar').hidden = true;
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

  // ---------- शुरुआत ----------
  translateAll();
  renderSetup();
  buildSteps();
  renderLangButtons();
  setPerm('motion', 'wait'); setPerm('gps', 'wait'); setPerm('mic', 'wait'); setPerm('notif', 'wait');
  buildHelp(null);

  // स्प्लैश: सड़क वाला एनिमेशन, फिर भाषा (पहली बार), फिर अनुमति या होम
  const autoP = autoPerms().catch(() => false);
  autoP.then((skip) => { autoSkip = skip; if (skip && cur === 'perm') go('home'); });
  (function splash() {
    const el = $('splash');
    let done = false;
    function finish(fast) {
      if (done) return; done = true;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.body.classList.remove('splashing');
      if (fast || reduce) el.remove();
      else { el.classList.add('out'); setTimeout(() => el.remove(), 500); }
    }
    if (!el) return;
    el.addEventListener('click', () => finish(true));
    el.addEventListener('touchstart', () => finish(true), { passive: true });
    setTimeout(() => finish(false), 2500);
  })();
  go(firstRun ? 'lang' : 'perm');
  // बिना इंटरनेट: https पर (और जाँच के लिए localhost पर) ज़रूरी फ़ाइलें फोन में सहेजना
  try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}

  // ब्राउज़र-जाँच के लिए (कोई असर नहीं)
  window.TYLO_APP = { go, setLang, runAutoDemo, stopAutoDemo, normPhone, cancelRegex, state: () => ({ cur, lang, auto: !!auto, alarm: !!alarm }) };
})();

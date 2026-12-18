/*
 * TYLO रक्षक: मदद-संदेश बनाना (पहले व्यक्ति में, चुनी भाषा में, नीचे पूरा अंग्रेज़ी पैराग्राफ)।
 * वेब-ऐप (src/app.js) और Android ऐप (Kotlin का Message.kt, जिसकी जाँच इसी फ़ाइल के नतीजों से होती है)
 * दोनों का संदेश एक ही नियम से बने, इसलिए यह अलग फ़ाइल है। ब्राउज़र और Node.js, दोनों में चलता है।
 *
 * compose(I, o):
 *   I: TyloI18n
 *   o: { lang, kind: 'crash_auto'|'crash_now'|'sos', test: true/false, smsPrefix: true/false,
 *        name, vehicle: 'bike'|'car', people, fuel, blood, med, countdown,
 *        lat, lon, acc (मीटर या null), note: [कुंजी, मान] या null, place (सड़क वाली पंक्ति) , addr (गली/लैंडमार्क वाला पता या ''),
 *        time: '18-12-2026, 10:15:00', placeEn: अंग्रेज़ी पैराग्राफ के लिए सड़क अंग्रेज़ी में (वैकल्पिक) }
 * smsPrefix: Android के परीक्षण मोड में हर SMS की शुरुआत "[परीक्षण, असली दुर्घटना नहीं]" से।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./digipin.js'));
  else root.TyloMessage = factory(root.TyloDigipin);
})(typeof self !== 'undefined' ? self : this, function (Digipin) {
  const FUEL = { petrol: 'fuel_petrol', diesel: 'fuel_diesel', cng: 'fuel_cng', ev: 'fuel_ev' };
  const vehKey = (v) => (v === 'car' ? 'veh_car' : 'veh_bike');
  const mapUrl = (lat, lon) => `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`;

  function compose(I, o) {
    const t = (k, v) => I.t(o.lang, k, v);
    const dp = Digipin.encode(o.lat, o.lon) || '–';
    const url = mapUrl(o.lat, o.lon);
    const name = o.name || t('msg_user');
    const place = o.place || '';
    const lines = [];
    if (o.smsPrefix) lines.push(t('sms_test_prefix'));
    else if (o.test) lines.push(t('msg_test_hdr'));
    if (o.kind === 'sos') lines.push(t('msg_sos_open', { name }));
    else if (o.kind === 'crash_now') lines.push(t('msg_crash_now', { name }));
    else lines.push(t('msg_crash', { name, n: o.countdown || 15 }));
    lines.push(t('msg_where', { p: place || t('msg_where_na') }));
    if (o.addr) lines.push(t('msg_addr', { a: o.addr }));
    lines.push(t('msg_map', { url }));
    if (o.note) lines.push(t(o.note[0], o.note[1]));
    lines.push(o.acc != null ? t('msg_dp', { dp, m: Math.round(o.acc) }) : t('msg_dp_na', { dp }));
    lines.push(t('msg_time', { t: o.time }));
    const v = { k: vehKey(o.vehicle) };
    lines.push(o.fuel && FUEL[o.fuel] ? t('msg_veh_f', { v, p: o.people || 1, f: { k: FUEL[o.fuel] } }) : t('msg_veh', { v, p: o.people || 1 }));
    lines.push(t('msg_med', { b: o.blood || t('msg_unknown'), m: o.med || t('rv_none') }));
    lines.push(o.kind === 'sos' ? t('msg_ask_sos') : t('msg_ask'));
    // नीचे पूरा अंग्रेज़ी पैराग्राफ, ताकि दूसरी भाषा वाला संपर्क भी समझ सके
    if (o.lang !== 'en') {
      // अंग्रेज़ी पैराग्राफ में सड़क अंग्रेज़ी में (placeEn मिले तो), ताकि पूरा पैराग्राफ एक भाषा में रहे; नाम जैसा है वैसा
      const enPlace = [o.placeEn || place, o.addr].filter(Boolean).join('; ');
      const en = I.fill(I.EN_MSG[o.kind], { name: o.name || I.t('en', 'msg_user'), place: enPlace || I.EN_MSG.place_na, url, dp }, 'en');
      lines.push('', (o.test || o.smsPrefix ? I.EN_MSG.test + ' ' : '') + en);
    }
    return lines.join('\n');
  }

  return { compose, mapUrl, FUEL };
});

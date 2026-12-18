/*
 * असली यात्रा-परीक्षण: Android ऐप के "यात्रा रिकॉर्ड करें" से बनी फ़ाइलें (data/field/*.json) पहचान-इंजन से गुज़ारना।
 * चलाएँ:  node tools/evaluate_trips.js        →  नतीजा स्क्रीन पर और results/field_results.md में
 *
 * हर असली यात्रा को "दुर्घटना नहीं" माना जाता है (expected: no_alert), इसलिए हर अलार्म झूठा अलार्म गिना जाता है।
 * निशान (गड्ढा, स्पीड-ब्रेकर, तेज़ ब्रेक, फोन गिरा) दबाने से 15 सेकंड पहले से 3 सेकंड बाद तक इंजन ने क्या किया, वह लिखा जाता है।
 * नतीजे की फ़ाइल में कोई लोकेशन नहीं जाती (केवल किलोमीटर, समय और गिनती)। data/field/ git में नहीं जाता।
 */
const fs = require('fs');
const path = require('path');
const { CrashDetector } = require('../src/detector.js');
const { distM } = require('../src/location.js');

const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data', 'field'));
const outFile = path.join(__dirname, '..', 'results', 'field_results.md');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
const LAB = { pothole: 'गड्ढा', breaker: 'स्पीड-ब्रेकर', brake: 'तेज़ ब्रेक', drop: 'फोन गिरा' };
const fmt = (x, d) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d);

/** GPS से किलोमीटर: 50 मीटर से कमज़ोर रीडिंग और 250 km/h से तेज़ छलांग छोड़कर; GPS न हो तो गति से */
function kmOf(tr) {
  const g = (tr.gps || []).filter((p) => p.acc == null || p.acc <= 50);
  let m = 0;
  for (let i = 1; i < g.length; i++) {
    const d = distM(g[i - 1], g[i]);
    const dt = Math.max(1, (g[i].t - g[i - 1].t) / 1000);
    if ((d / dt) * 3.6 <= 250) m += d;
  }
  if (m > 0) return { km: m / 1000, src: 'GPS' };
  const s = tr.samples || [];
  for (let i = 1; i < s.length; i++) if (s[i].speed != null) m += (s[i].speed / 3.6) * Math.max(0, (s[i].t - s[i - 1].t) / 1000);
  return { km: m / 1000, src: 'गति' };
}

const trips = [];
for (const f of files) {
  let tr;
  try { tr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { console.log('पढ़ी नहीं जा सकी: ' + f); continue; }
  if (!Array.isArray(tr.samples) || !tr.samples.length) continue;
  const det = new CrashDetector({ vehicle: tr.vehicle });
  const ev = [];
  for (const s of tr.samples) for (const e of det.push(s)) ev.push(e);
  const crashes = ev.filter((e) => e.type === 'crash');
  const realCrash = tr.expected === 'crash';
  const { km, src } = kmOf(tr);
  const mins = (tr.samples[tr.samples.length - 1].t - tr.samples[0].t) / 60000;
  const labels = (tr.labels || []).map((l) => {
    const near = ev.filter((e) => e.t >= l.t - 15000 && e.t <= l.t + 3000);
    const c = near.find((e) => e.type === 'crash'), cand = near.find((e) => e.type === 'candidate' || e.type === 'rejected');
    return { label: l.label, out: c ? 'झूठा अलार्म' : cand ? 'झटका पहचाना, इंजन ने सही रद्द किया' : 'कोई संदिग्ध झटका नहीं (सीमा से कम)', peak: c ? c.peakG : cand ? cand.peak || cand.peakG : null };
  });
  trips.push({ f, vehicle: tr.vehicle, device: tr.device || '-', km, src, mins, n: tr.samples.length, crashes: crashes.length, realCrash, labels,
    rejected: ev.filter((e) => e.type === 'rejected').length });
}

let md = '# असली यात्रा-परीक्षण के नतीजे\n\n';
md += `बना: ${new Date().toISOString().slice(0, 10)} · स्क्रिप्ट: \`node tools/evaluate_trips.js\` · डेटा: \`data/field/\` (git में नहीं, क्योंकि उसमें असली लोकेशन है)\n\n`;
if (!trips.length) {
  md += '**असली यात्रा-डेटा जमा किया जा रहा है।** अभी `data/field/` में कोई रिकॉर्ड की हुई यात्रा नहीं है, इसलिए यहाँ कोई अंक नहीं लिखा गया।\n\n';
  md += 'Android ऐप में "यात्रा" टैब › "यात्रा रिकॉर्ड करें" से यात्रा रिकॉर्ड करें, फ़ाइल "भेजें (Share)" से लैपटॉप पर `data/field/` में रखें, फिर यह स्क्रिप्ट चलाएँ।\n';
} else {
  const T = trips.reduce((a, t) => ({ km: a.km + t.km, mins: a.mins + t.mins, fa: a.fa + (t.realCrash ? 0 : t.crashes), n: a.n + 1 }), { km: 0, mins: 0, fa: 0, n: 0 });
  md += `कुल: ${T.n} यात्राएँ · ${fmt(T.km, 1)} किमी · ${fmt(T.mins / 60, 1)} घंटे · झूठे अलार्म: ${T.fa}`;
  md += T.km > 0 ? ` · प्रति 1,000 किमी: ${fmt((T.fa / T.km) * 1000, 1)}\n\n` : '\n\n';
  if (T.km < 1000) md += `> सावधानी: कुल दूरी ${fmt(T.km, 1)} किमी है, 1,000 किमी से कम। "प्रति 1,000 किमी" वाला अंक अभी कम डेटा पर है, इसे पक्का नतीजा न मानें।\n\n`;
  md += '| यात्रा-फ़ाइल | वाहन | फोन | मिनट | किमी (स्रोत) | नमूने | झटके जो रद्द हुए | झूठे अलार्म |\n|---|---|---|---|---|---|---|---|\n';
  for (const t of trips) md += `| ${t.f} | ${t.vehicle === 'car' ? 'कार' : 'बाइक'} | ${t.device} | ${fmt(t.mins, 1)} | ${fmt(t.km, 2)} (${t.src}) | ${t.n} | ${t.rejected} | ${t.realCrash ? '- (असली दुर्घटना)' : t.crashes} |\n`;
  const all = trips.flatMap((t) => t.labels);
  md += '\n## निशान के हिसाब से\n\n';
  if (!all.length) md += 'किसी यात्रा में निशान नहीं लगाया गया।\n';
  else {
    md += '| निशान | कुल | कोई संदिग्ध झटका नहीं | इंजन ने सही रद्द किया | झूठा अलार्म |\n|---|---|---|---|---|\n';
    for (const k of Object.keys(LAB)) {
      const l = all.filter((x) => x.label === k);
      if (!l.length) continue;
      const c = (s) => l.filter((x) => x.out.startsWith(s)).length;
      md += `| ${LAB[k]} | ${l.length} | ${c('कोई')} | ${c('झटका')} | ${c('झूठा')} |\n`;
    }
  }
  md += '\n> यह नतीजा केवल इन्हीं यात्राओं, इन्हीं फोन और इन्हीं सड़कों का है। हर निशान हाथ से दबाया गया है, इसलिए उसके समय में कुछ सेकंड का फ़र्क हो सकता है।\n';
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, md);
console.log(md);
console.log(trips.length ? `यात्रा-जाँच: ${trips.length} यात्राएँ जाँची गईं, नतीजा results/field_results.md में` : 'यात्रा-जाँच: अभी कोई असली यात्रा नहीं (data/field/ खाली)');

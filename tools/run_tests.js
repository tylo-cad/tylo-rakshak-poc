/*
 * परीक्षण: हर नमूना-डेटा पहचान-इंजन से गुज़ारकर परिणाम देखना।
 * चलाएँ:  node tools/run_tests.js   →  तालिका स्क्रीन पर और results/results.md में
 */
const fs = require('fs');
const path = require('path');
const { CrashDetector } = require('../src/detector.js');

const dir = path.join(__dirname, '..', 'data', 'traces');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const rows = [];
let pass = 0;
for (const f of files) {
  const tr = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const det = new CrashDetector({ vehicle: tr.vehicle });
  let crash = null, rejected = [], armedAt = null;
  for (const s of tr.samples) {
    for (const e of det.push(s)) {
      if (e.type === 'armed' && armedAt == null) armedAt = e.t;
      if (e.type === 'crash' && !crash) crash = e;
      if (e.type === 'rejected') rejected.push(e.reason);
    }
  }
  const got = crash ? 'crash' : 'no_alert';
  const ok = got === tr.expected;
  if (ok) pass++;
  const detectS = crash ? ((crash.t - crash.impactT) / 1000).toFixed(1) : '-';
  const alertS = crash ? ((crash.t - crash.impactT) / 1000 + crash.countdown).toFixed(1) : '-';
  rows.push({ name: tr.name, desc: tr.description, expected: tr.expected, got, ok, crash, rejected, detectS, alertS, armed: armedAt != null });
}

const lab = (x) => (x === 'crash' ? 'दुर्घटना' : 'अलर्ट नहीं');
let md = '# परीक्षण परिणाम (सिंथेटिक नमूना-डेटा)\n\n';
md += `बना: ${new Date().toISOString().slice(0, 10)} · कुल ${rows.length} नमूने · सही ${pass} · गलत ${rows.length - pass}\n\n`;
md += '> ये नमूने भौतिकी पर आधारित नकली डेटा हैं, असली दुर्घटनाओं के रिकॉर्ड नहीं। असली सटीकता बाँदा-झाँसी की असली यात्राओं के डेटा के बाद ही बताई जाएगी।\n\n';
md += '| नमूना | स्थिति | अपेक्षित | मिला | सही? | पहचान में समय (सेकंड) | अलर्ट जाने तक (सेकंड, गिनती सहित) | विवरण |\n|---|---|---|---|---|---|---|---|\n';
for (const r of rows) {
  const detail = r.crash
    ? `झटका ${r.crash.peakG}g, झुकाव ${r.crash.tiltDeg}°, गिरना ${r.crash.freefall ? 'हाँ' : 'नहीं'}, हलचल बंद ${r.crash.still ? 'हाँ' : 'नहीं'}, गंभीरता ${r.crash.severity} (${r.crash.severityLabel}), गिनती ${r.crash.countdown} सेकंड`
    : r.armed ? (r.rejected.length ? 'रद्द: ' + r.rejected.join('; ') : 'कोई संदिग्ध झटका नहीं') : 'पहरा चालू नहीं हुआ (गाड़ी नहीं चल रही थी)';
  md += `| ${r.name} | ${r.desc} | ${lab(r.expected)} | ${lab(r.got)} | ${r.ok ? '✅ हाँ' : '❌ नहीं'} | ${r.detectS} | ${r.alertS} | ${detail} |\n`;
}
fs.mkdirSync(path.join(__dirname, '..', 'results'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'results', 'results.md'), md);
for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(26)} अपेक्षित=${r.expected.padEnd(8)} मिला=${r.got.padEnd(8)} पहचान=${r.detectS}s अलर्ट=${r.alertS}s ${r.crash ? 'peak=' + r.crash.peakG + 'g tilt=' + r.crash.tiltDeg + ' still=' + r.crash.still : r.rejected.join('; ')}`);
console.log(`\nसही: ${pass}/${rows.length}`);

/*
 * जाँच: अनुवाद (src/i18n.js) पूरे और सही जगह इस्तेमाल हैं या नहीं।
 *   क. हर कुंजी पाँचों भाषाओं में मौजूद है
 *   ख. कोई अनुवाद खाली नहीं है
 *   ग. index.html, src/app.js, src/message.js, src/helplines.js और Android ऐप की Kotlin फ़ाइलों
 *      (mobile/android/app/src/main/java) में इस्तेमाल हुई हर कुंजी i18n में है
 *   और: हर भाषा में {खाने} हिंदी जैसे ही हों; अंक केवल अंग्रेज़ी में हों;
 *       index.html में कोई शब्द सीधे न लिखा हो (केवल data-i18n कुंजियाँ)।
 * चलाएँ:  node tools/check_i18n.js
 */
const fs = require('fs');
const path = require('path');
const { LANGS, STR } = require('../src/i18n.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');
const helplines = fs.readFileSync(path.join(root, 'src', 'helplines.js'), 'utf8');
const message = fs.readFileSync(path.join(root, 'src', 'message.js'), 'utf8');
// Android ऐप (Kotlin): t("कुंजी", ...) या K("कुंजी")
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.kt') ? [path.join(dir, e.name)] : []));
}
const ktFiles = walk(path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java'));
const kotlin = ktFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

let pass = 0, total = 0;
const problems = [];
function check(name, list) {
  total++;
  if (!list.length) { pass++; console.log('PASS  ' + name); }
  else { console.log(`FAIL  ${name}: ${list.length}`); list.slice(0, 15).forEach((x) => console.log('      - ' + x)); problems.push(name); }
}

const codes = LANGS.map((l) => l.code);
const base = Object.keys(STR.hi);

// क. हर कुंजी पाँचों भाषाओं में
const missing = [];
const allKeys = new Set();
codes.forEach((c) => Object.keys(STR[c] || {}).forEach((k) => allKeys.add(k)));
for (const k of allKeys) for (const c of codes) if (!STR[c] || !(k in STR[c])) missing.push(`${c}: ${k}`);
check(`क. हर कुंजी पाँचों भाषाओं (${codes.join(', ')}) में मौजूद (कुल ${allKeys.size} कुंजियाँ)`, missing);

// ख. कोई खाली नहीं
const empty = [];
for (const c of codes) for (const [k, v] of Object.entries(STR[c] || {})) if (typeof v !== 'string' || !v.trim()) empty.push(`${c}: ${k}`);
check('ख. कोई अनुवाद खाली नहीं', empty);

// ग. index.html और app.js में इस्तेमाल हुई हर कुंजी मौजूद
const used = new Set();
for (const re of [/data-i18n(?:-ph|-aria)?="(\w+)"/g, /data-title-key="(\w+)"/g]) for (const m of html.matchAll(re)) used.add(m[1]);
const usedHtml = used.size;
for (const re of [/(?<![.\w])t\(\s*'(\w+)'/g, /\bL\(\s*'(\w+)'/g, /data-i18n="(\w+)"/g, /data-i18n-ph="(\w+)"/g]) for (const m of app.matchAll(re)) used.add(m[1]);
for (const m of helplines.matchAll(/\bkey:\s*'(\w+)'/g)) used.add(m[1]);
for (const m of message.matchAll(/(?<![.\w])t\(\s*'(\w+)'/g)) used.add(m[1]);
for (const m of message.matchAll(/\{\s*k:\s*'(\w+)'/g)) used.add(m[1]);
for (const m of message.matchAll(/:\s*'((?:fuel|veh)_\w+)'/g)) used.add(m[1]);
// t("कुंजी") (अपना छोटा सहायक), I.t(भाषा, "कुंजी") और K("कुंजी")
for (const re of [/(?<![.\w])t\(\s*"(\w+)"/g, /\.t\(\s*[^,()"]+,\s*"(\w+)"/g, /\bK\(\s*"(\w+)"\s*\)/g]) for (const m of kotlin.matchAll(re)) used.add(m[1]);
const unknown = [...used].filter((k) => !(k in STR.hi));
check(`ग. index.html (${usedHtml}), app.js, message.js, helplines.js और Kotlin (${ktFiles.length} फ़ाइलें) में इस्तेमाल हुई हर कुंजी (कुल ${used.size}) i18n में है`, unknown);

// हर भाषा में {खाने} वही
const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const phBad = [];
for (const c of codes) for (const k of base) if (STR[c] && STR[c][k] != null && ph(STR[c][k]) !== ph(STR.hi[k])) phBad.push(`${c}: ${k} (${ph(STR[c][k])} ≠ ${ph(STR.hi[k])})`);
check('हर भाषा में {खाने} हिंदी जैसे', phBad);

// अंक केवल अंग्रेज़ी में (देवनागरी, बंगाली, तमिल अंक नहीं)
const digitBad = [];
for (const c of codes) for (const [k, v] of Object.entries(STR[c] || {})) if (/[०-९০-৯௦-௯]/.test(v)) digitBad.push(`${c}: ${k}`);
check('अंक केवल अंग्रेज़ी में', digitBad);

// रद्द करने वाले शब्द हर भाषा में
const cw = codes.filter((c) => !STR[c] || !STR[c].cancel_words || STR[c].cancel_words.split('|').filter(Boolean).length < 2);
check('आवाज़ से रद्द करने के शब्द हर भाषा में', cw);

// बिना इस्तेमाल की कुंजियाँ (केवल सूचना, गलती नहीं)
const unused = base.filter((k) => !used.has(k));

// index.html में कोई शब्द सीधे न लिखा हो
const body = html
  .replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<script[\s\S]*?<\/script>/g, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<title>[\s\S]*?<\/title>/g, ' ');
const textNodes = body.replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean);
const ALLOWED = /^(TYLO|A\+|A-|B\+|B-|O\+|O-|AB\+|AB-|15|–)$/;
const hard = textNodes.filter((x) => !ALLOWED.test(x));
const attrText = [...body.matchAll(/\s(placeholder|aria-label|title|alt)="([^"]*)"/g)].map((m) => `${m[1]}="${m[2]}"`);
check('index.html में कोई शब्द सीधे नहीं लिखा (केवल data-i18n कुंजियाँ)', hard.concat(attrText));

console.log(`\nकुल कुंजियाँ: ${allKeys.size} · भाषाएँ: ${codes.length} · बिना इस्तेमाल की कुंजियाँ: ${unused.length ? unused.join(', ') : 'कोई नहीं'}`);
console.log(`अनुवाद-जाँच सही: ${pass}/${total}`);
if (pass !== total) process.exitCode = 1;

// Android ऐप का नाम (launcher पर), 5 भाषाओं में। इसी से res/values*/strings.xml बनते हैं।
// अनुमति-द्वार, अलार्म और राहवीर स्क्रीन के सारे शब्द अब src/i18n.js से आते हैं (build के समय i18n.json)।
// नाम बदलना हो तो यहीं, फिर: node scripts/gate-strings.js
'use strict';
const fs = require('fs');
const path = require('path');

// वेब-ऐप के splash_word जैसा
const NAME = { hi: 'रक्षक', en: 'Rakshak', bn: 'রক্ষক', mr: 'रक्षक', ta: 'ரக்ஷக்' };

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '\\"');
const res = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
let n = 0;
for (const [l, name] of Object.entries(NAME)) {
  const dir = path.join(res, l === 'hi' ? 'values' : 'values-' + l);
  fs.mkdirSync(dir, { recursive: true });
  const extra = l === 'hi'
    ? '    <string name="package_name" translatable="false">in.tylo.rakshak</string>\n    <string name="custom_url_scheme" translatable="false">in.tylo.rakshak</string>\n'
    : '';
  const xml = '<?xml version="1.0" encoding="utf-8"?>\n<!-- अपने-आप बना: mobile/scripts/gate-strings.js। हाथ से न बदलें। -->\n<resources>\n' +
    `    <string name="app_name">${esc(name)}</string>\n    <string name="title_activity_main">${esc(name)}</string>\n` + extra + '</resources>\n';
  fs.writeFileSync(path.join(dir, 'strings.xml'), xml);
  n++;
}
console.log(`ऐप का नाम ${n} भाषाओं में लिखा गया।`);

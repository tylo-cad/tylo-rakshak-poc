// src/i18n.js (ऐप के सारे शब्द, 5 भाषाएँ) को JSON में बदलता है, ताकि Android की अपनी स्क्रीनें
// (अनुमति-द्वार, अलार्म, राहवीर, सूचनाएँ) भी वही शब्द इस्तेमाल करें। अनुवाद का स्रोत एक ही रहे।
// चलाना: node scripts/export-i18n.js <आउटपुट फ़ाइल>
'use strict';
const fs = require('fs');
const path = require('path');
const I = require(path.resolve(__dirname, '..', '..', 'src', 'i18n.js'));
const out = { LANGS: I.LANGS, STR: I.STR, EN_MSG: I.EN_MSG, COMMON_CANCEL: I.COMMON_CANCEL };
const file = process.argv[2];
if (!file) { console.error('आउटपुट फ़ाइल का पता दें'); process.exit(1); }
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out));
module.exports = out;

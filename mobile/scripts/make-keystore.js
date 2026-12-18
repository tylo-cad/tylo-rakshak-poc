// release keystore बनाता है: mobile/keystore/rakshak-release.jks, और उसकी जानकारी mobile/android/local.properties में लिखता है।
// चलाना: mobile फ़ोल्डर में `node scripts/make-keystore.js`
// पासवर्ड केवल आपके टर्मिनल में टाइप होता है (स्क्रीन पर नहीं दिखता), किसी को भेजा नहीं जाता।
// keystore फ़ोल्डर और local.properties, दोनों .gitignore में हैं: कभी git में नहीं जाते।
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const MOBILE = path.resolve(__dirname, '..');
const DIR = path.join(MOBILE, 'keystore');
const JKS = path.join(DIR, 'rakshak-release.jks');
const LOCAL = path.join(MOBILE, 'android', 'local.properties');
const ALIAS = 'rakshak';

if (fs.existsSync(JKS)) {
  console.error('keystore पहले से है: ' + JKS + '\nइसे बदलें नहीं: नई keystore से बनी APK पुराने ऐप को अपडेट नहीं कर पाएगी।');
  process.exit(1);
}

function ask(q) {
  return new Promise((res) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(q)) rl.output.write(q); }; // टाइप किए अक्षर स्क्रीन पर नहीं
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); res(a); });
  });
}

function findKeytool() {
  const c = [];
  if (process.env.JAVA_HOME) c.push(path.join(process.env.JAVA_HOME, 'bin'));
  const roots = process.platform === 'win32' ? ['C:\\Program Files\\Microsoft', 'C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Android\\Android Studio'] : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines'];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    c.push(path.join(r, 'jbr', 'bin'));
    for (const d of fs.readdirSync(r)) c.push(path.join(r, d, 'bin'), path.join(r, d, 'Contents', 'Home', 'bin'));
  }
  const exe = process.platform === 'win32' ? 'keytool.exe' : 'keytool';
  return c.map((d) => path.join(d, exe)).find((p) => fs.existsSync(p));
}

(async () => {
  const keytool = findKeytool();
  if (!keytool) { console.error('keytool नहीं मिला (JDK 21 इंस्टॉल करें)।'); process.exit(1); }
  console.log('नया पासवर्ड बनाइए: कम से कम 8 अक्षर। इसे कहीं सुरक्षित लिख लें; खो गया तो ऐप आगे अपडेट नहीं हो पाएगा।');
  const p1 = await ask('पासवर्ड: ');
  const p2 = await ask('वही पासवर्ड फिर से: ');
  if (p1 !== p2) { console.error('दोनों पासवर्ड अलग हैं। फिर से चलाएँ।'); process.exit(1); }
  if (p1.length < 8) { console.error('पासवर्ड कम से कम 8 अक्षर का हो।'); process.exit(1); }
  if (/[\r\n]/.test(p1)) { console.error('पासवर्ड में नई पंक्ति नहीं हो सकती।'); process.exit(1); }

  fs.mkdirSync(DIR, { recursive: true });
  const r = spawnSync(keytool, ['-genkeypair', '-keystore', JKS, '-storetype', 'PKCS12', '-alias', ALIAS,
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-dname', 'CN=TYLO Rakshak, O=TYLO, L=Banda, ST=Uttar Pradesh, C=IN',
    '-storepass:env', 'RAKSHAK_KS_PASS', '-keypass:env', 'RAKSHAK_KS_PASS'],
  { stdio: ['ignore', 'inherit', 'inherit'], env: Object.assign({}, process.env, { RAKSHAK_KS_PASS: p1 }) });
  if (r.status !== 0 || !fs.existsSync(JKS)) { console.error('keystore नहीं बनी।'); process.exit(1); }

  // local.properties में (पासवर्ड वाली पुरानी RELEASE_ पंक्तियाँ हटाकर) नई पंक्तियाँ
  const esc = (v) => v.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=');
  let props = fs.existsSync(LOCAL) ? fs.readFileSync(LOCAL, 'utf8') : '';
  props = props.split(/\r?\n/).filter((l) => !/^RELEASE_/.test(l)).join('\n').replace(/\n*$/, '\n');
  props += 'RELEASE_STORE_FILE=../keystore/rakshak-release.jks\nRELEASE_STORE_PASSWORD=' + esc(p1) + '\nRELEASE_KEY_ALIAS=' + ALIAS + '\nRELEASE_KEY_PASSWORD=' + esc(p1) + '\n';
  fs.writeFileSync(LOCAL, props);
  console.log('\nkeystore बन गई: ' + JKS);
  console.log('local.properties में हस्ताक्षर की जानकारी लिखी गई (यह फ़ाइल git में नहीं जाती)।');
  console.log('अब इस keystore की एक बैकअप कॉपी तुरंत बनाएँ (README के "release keystore" हिस्से में देखें)।');
})();

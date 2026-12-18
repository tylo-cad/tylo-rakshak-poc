// release APK बनाता है: lite और full, दोनों release keystore से हस्ताक्षरित।
// चलाना: mobile फ़ोल्डर में `npm run release`
// ज़रूरत: mobile/android/local.properties में ये 4 पंक्तियाँ (यह फ़ाइल git में नहीं जाती):
//   RELEASE_STORE_FILE=../keystore/rakshak-release.jks
//   RELEASE_STORE_PASSWORD=...
//   RELEASE_KEY_ALIAS=rakshak
//   RELEASE_KEY_PASSWORD=...
// नतीजा: mobile/release-files/Rakshak-beta-0.6-lite.apk, Rakshak-beta-0.6-full.apk,
//        और Google Play (Internal testing) के लिए Rakshak-beta-0.6-full.aab (यह फ़ोल्डर भी git में नहीं)
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const MOBILE = path.resolve(__dirname, '..');
const ANDROID = path.join(MOBILE, 'android');
const LOCAL = path.join(ANDROID, 'local.properties');
const OUT = path.join(MOBILE, 'release-files');
const VERSION = 'beta-0.6';

const props = fs.existsSync(LOCAL) ? fs.readFileSync(LOCAL, 'utf8') : '';
const get = (k) => ((new RegExp('^' + k + '=(.*)$', 'm').exec(props) || [])[1] || '').trim();
const store = get('RELEASE_STORE_FILE');
const missing = ['RELEASE_STORE_FILE', 'RELEASE_STORE_PASSWORD', 'RELEASE_KEY_ALIAS', 'RELEASE_KEY_PASSWORD'].filter((k) => !get(k));
if (missing.length || !fs.existsSync(path.resolve(ANDROID, store))) {
  console.error('release keystore नहीं मिली। mobile/android/local.properties में ये पंक्तियाँ चाहिए: ' + (missing.join(', ') || 'RELEASE_STORE_FILE (फ़ाइल मौजूद नहीं: ' + store + ')'));
  console.error('बिना keystore के release APK नहीं बनाई जाती (debug-हस्ताक्षर वाली APK के लिए npm run apk)।');
  process.exit(1);
}

const r = spawnSync(process.execPath, [path.join(__dirname, 'build-apk.js')], {
  stdio: 'inherit', env: Object.assign({}, process.env, { RAKSHAK_GRADLE_TASKS: 'assembleLiteRelease assembleFullRelease bundleFullRelease' }),
});
if (r.status !== 0) process.exit(r.status || 1);

fs.mkdirSync(OUT, { recursive: true });
// apksigner (Android SDK build-tools) से हस्ताक्षर की जाँच
const sdk = ((/^sdk\.dir=(.*)$/m.exec(fs.readFileSync(LOCAL, 'utf8')) || [])[1] || '').replace(/\\:/g, ':').replace(/\\\\/g, '\\').trim();
const bt = path.join(sdk, 'build-tools');
const ver = fs.existsSync(bt) ? fs.readdirSync(bt).sort().reverse()[0] : null;
const signer = ver && path.join(bt, ver, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');

for (const fl of ['lite', 'full']) {
  const src = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', fl, 'release', 'app-' + fl + '-release.apk');
  if (!fs.existsSync(src)) { console.error('APK नहीं मिली (शायद हस्ताक्षर नहीं हुआ): ' + src); process.exit(1); }
  const dst = path.join(OUT, 'Rakshak-' + VERSION + '-' + fl + '.apk');
  fs.copyFileSync(src, dst);
  let who = '';
  if (signer && fs.existsSync(signer)) {
    const v = spawnSync(signer, ['verify', '--print-certs', dst], { encoding: 'utf8', shell: process.platform === 'win32' });
    if (v.status !== 0) { console.error('हस्ताक्षर की जाँच विफल: ' + dst + '\n' + v.stderr); process.exit(1); }
    who = ((/certificate DN: (.*)/.exec(v.stdout) || [])[1] || '').trim();
    if (/Android Debug/.test(who)) { console.error('यह debug हस्ताक्षर है, release नहीं: ' + dst); process.exit(1); }
  }
  console.log(fl + ' release APK: ' + dst + ' (' + (fs.statSync(dst).size / 1048576).toFixed(1) + ' MB)' + (who ? ' · हस्ताक्षर: ' + who : ''));
}
const aab = path.join(ANDROID, 'app', 'build', 'outputs', 'bundle', 'fullRelease', 'app-full-release.aab');
if (fs.existsSync(aab)) {
  const dst = path.join(OUT, 'Rakshak-' + VERSION + '-full.aab');
  fs.copyFileSync(aab, dst);
  console.log('Google Play के लिए full AAB: ' + dst + ' (' + (fs.statSync(dst).size / 1048576).toFixed(1) + ' MB)');
}

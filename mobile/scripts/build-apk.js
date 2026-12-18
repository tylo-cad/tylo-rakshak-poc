// दोनों प्रकार (lite और full) की debug APK बनाता है और बताता है कि वे कहाँ बनीं।
// release (हस्ताक्षर वाली) APK के लिए: npm run release (scripts/build-release.js)
// चलाना: mobile फ़ोल्डर में `npm run apk` (यह पहले वेब-फ़ाइलें कॉपी करके sync भी करता है)
// ज़रूरत: JDK 17 या नया (JAVA_HOME), और Android SDK (Android Studio के साथ आता है)
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ANDROID = path.resolve(__dirname, '..', 'android');
const LOCAL = path.join(ANDROID, 'local.properties');

// local.properties में SDK का पता (यह फ़ाइल git में नहीं जाती)
function sdkDir() {
  const c = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    process.env.HOME && path.join(process.env.HOME, 'Library', 'Android', 'sdk'),
    process.env.HOME && path.join(process.env.HOME, 'Android', 'Sdk')];
  return c.find(p => p && fs.existsSync(path.join(p, 'platforms')));
}
let props = fs.existsSync(LOCAL) ? fs.readFileSync(LOCAL, 'utf8') : '';
if (!/^sdk\.dir=/m.test(props)) {
  const sdk = sdkDir();
  if (!sdk) { console.error('Android SDK नहीं मिला। Android Studio इंस्टॉल करें, या ANDROID_HOME बताएँ।'); process.exit(1); }
  props = 'sdk.dir=' + sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:') + '\n' + props;
  fs.writeFileSync(LOCAL, props);
  console.log('local.properties में SDK का पता लिखा: ' + sdk);
}

const win = process.platform === 'win32';

// Capacitor 7 को JDK 21 चाहिए, और इसका Gradle (8.11) JDK 23 तक ही चलता है।
// JAVA_HOME सही न हो, तो कंप्यूटर में इंस्टॉल JDK 21–23 अपने-आप ढूँढें।
function javaMajor(home) {
  const bin = path.join(home, 'bin', win ? 'java.exe' : 'java');
  if (!fs.existsSync(bin)) return 0;
  const out = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  const m = /version "(\d+)/.exec((out.stderr || '') + (out.stdout || ''));
  return m ? +m[1] : 0;
}
function pickJava() {
  const ok = h => { const v = javaMajor(h); return v >= 21 && v <= 23; };
  if (process.env.JAVA_HOME && ok(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const roots = win
    ? ['C:\\Program Files\\Microsoft', 'C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Zulu']
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines'];
  const homes = [];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r)) {
      homes.push(path.join(r, d), path.join(r, d, 'Contents', 'Home'));
    }
  }
  homes.push(win ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/Applications/Android Studio.app/Contents/jbr/Contents/Home');
  return homes.find(ok);
}
const javaHome = pickJava();
if (!javaHome) { console.error('JDK 21 नहीं मिला। https://learn.microsoft.com/java/openjdk/download से JDK 21 इंस्टॉल करें।'); process.exit(1); }
console.log('JDK: ' + javaHome);

const r = spawnSync(win ? '"' + path.join(ANDROID, 'gradlew.bat') + '"' : './gradlew', [process.env.RAKSHAK_GRADLE_TASKS || 'assembleLiteDebug assembleFullDebug', '--no-daemon'].join(' ').split(' '),
  { cwd: ANDROID, stdio: 'inherit', shell: win, env: Object.assign({}, process.env, { JAVA_HOME: javaHome }) });
if (r.status !== 0) { console.error('APK नहीं बनी (ऊपर गलती देखें)।'); process.exit(r.status || 1); }

if (process.env.RAKSHAK_GRADLE_TASKS) process.exit(0);
for (const fl of ['lite', 'full']) {
  const apk = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', fl, 'debug', 'app-' + fl + '-debug.apk');
  if (!fs.existsSync(apk)) { console.error('APK फ़ाइल नहीं मिली: ' + apk); process.exit(1); }
  const mb = (fs.statSync(apk).size / 1048576).toFixed(1);
  console.log('\n' + fl + ' debug APK बन गई: ' + apk + ' (' + mb + ' MB)');
}

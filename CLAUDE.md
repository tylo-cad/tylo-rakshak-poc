# TYLO रक्षक बीटा: Claude Code के लिए निर्देश

## प्रोजेक्ट क्या है
- TYLO रक्षक का बीटा PoC: फोन के सेंसर और GPS से सड़क दुर्घटना पहचानकर, 15 सेकंड की गिनती के बाद आपात संदेश तैयार करने वाला वेब-ऐप (PWA), 5 भाषाओं में: हिंदी (पहली), English, বাংলা, मराठी, தமிழ்। अभी का संस्करण: बीटा 0.6, वेब और Android दोनों (versionCode 9, `mobile/android/app/build.gradle` में; हर नई APK पर 1 बढ़ाएँ)।
- यह IIT मद्रास CoERS रोड सेफ्टी हैकाथॉन 2027 के लिए है, थीम 3 (दुर्घटना के बाद आपात देखभाल)। जमा करने की अंतिम तिथि 20 दिसंबर 2026 है।
- संस्थापक: आशीष पांडे, TYLO, बाँदा।

## बीटा का दायरा तय है (इससे बाहर नया फ़ीचर नहीं)
- खुलते ही स्प्लैश (सड़क वाला एनिमेशन), पहली बार भाषा चुनने की स्क्रीन, फिर अनुमति-कार्ड (बीच में, एक-एक करके: लोकेशन, गति-सेंसर, माइक, सूचना; केवल "अनुमति दें" बटन)। लोकेशन और सेंसर ज़रूरी; माइक और सूचना न मिलें तो होम पर पीली चेतावनी।
- नीचे 5 टैब: होम, यात्रा, संपर्क, राहवीर, लॉग। अलार्म और मदद स्क्रीन टैब में नहीं, अपने-आप खुलती हैं। कंप्यूटर पर ऐप अधिकतम 480 पिक्सल चौड़ा, बीच में।
- होम का "डेमो देखें" बटन पुरानी क्रम-पट्टी (अगला कभी नहीं अटकता, कोई शर्त नहीं; पहरे पर दुर्घटना-नमूना एक ही बार) (8 स्क्रीनें: अनुमति, शुरुआत, सेटअप, यात्रा-पहरा, अलार्म, मदद, राहवीर, लॉग), "अगला →" और "पूरा डेमो चलाएँ" (लगभग 70 सेकंड, असली इंजन और असली नमूने, कोई SMS या कॉल नहीं, "रोकें" से रुकता है) दिखाता है।
- डेमो मोड छिपा है: केवल `?demo=1` या "रक्षक" नाम पर 5 बार जल्दी दबाने से। तब पीला निशान, संदेश पर "परीक्षण संदेश", होम पर सबसे ऊपर "पूरा डेमो चलाएँ", memory में नमूना-प्रोफ़ाइल (डेमो यूज़र, B+, 9999999999, 8888888888; असली प्रोफ़ाइल अछूती), और बिना इंटरनेट या 5 सेकंड में जवाब न मिले तो "डेमो डेटा" वाली सड़क (NH 35, बाँदा) और 2 नमूना-अस्पताल। असली मोड में नमूना-डेटा कभी नहीं।
- गति-चेतावनी (`src/speed.js`, Android `core/Speed.kt`): 10 सेकंड सीमा से ऊपर पर बोलकर और कंपन; बाइक 60, कार 80, NH पर कार 100; सेटिंग में बदलना और बंद करना; 2 मिनट चुप; रात 10 से सुबह 6 में एक सलाह; हर चेतावनी लॉग में।
- ऊपर की पट्टी में "भाषा" बटन पूरा ऐप तुरंत बदलता है।
- सड़क और हाईवे नंबर (OpenStreetMap Nominatim), 5 किमी के 3 नज़दीकी अस्पताल (Overpass), पहले व्यक्ति का संदेश और अंग्रेज़ी पैराग्राफ, और संदेश के बाद पूरी स्क्रीन वाला राहवीर मोड।
- पहचान-इंजन `src/detector.js`, लोकेशन `src/location.js`, DIGIPIN `src/digipin.js`, सड़क और अस्पताल `src/roadinfo.js`, आपात नंबर `src/helplines.js`, अनुवाद `src/i18n.js`, ऐप `src/app.js`, पेज `index.html`।
- नया फ़ीचर केवल तभी जोड़ें जब आशीष साफ़ कहें।

## फ़ाइलें
- `index.html`: ऐप का ढाँचा और CSS। इसमें कोई शब्द सीधे नहीं लिखा, केवल `data-i18n` कुंजियाँ। सारे रंग `:root` में
- `src/detector.js`: पहचान के नियम। ब्राउज़र और Node.js, दोनों में यही चलता है
- `src/location.js`: GPS की सफ़ाई (250 km/h से तेज़ छलांग हटाना, 50 मीटर से कमज़ोर रीडिंग केवल गति के लिए, Kalman फ़िल्टर, आखिरी 3 गति का मध्यमान, दुर्घटना की सबसे सटीक जगह)। ब्राउज़र और Node.js, दोनों में यही चलता है
- `src/digipin.js`: India Post की DIGIPIN विधि (जाँच: 28.622788, 77.213033 = 39J-49L-L8T4)
- `src/i18n.js`: ऐप के सारे शब्द (548 कुंजियाँ, Android के शब्द भी), 5 भाषाओं (hi, en, bn, mr, ta) में, आवाज़ से रद्द करने के शब्द और मदद-संदेश का अंग्रेज़ी पैराग्राफ (`EN_MSG`)
- `src/roadinfo.js`: Nominatim reverse (`namedetails=1` के साथ) से सड़क का नाम, NH/SH नंबर, इलाका और सड़क का वर्ग (एक्सप्रेसवे, राष्ट्रीय राजमार्ग, राज्य राजमार्ग, सामान्य); Overpass से 5 किमी के अस्पताल। उपयोग-नीति: अनुरोधों में कम से कम 1.1 सेकंड, cache, दोहरा अनुरोध नहीं; अस्पताल की समय-सीमा 8 सेकंड। गलती या बिना इंटरनेट पर `null`। ब्राउज़र और Node.js, दोनों में
- `src/helplines.js`: 112, 108, 1033 और e-RaktKosh, हर एक के स्रोत के साथ, और सड़क के वर्ग के हिसाब से नंबरों का क्रम। कोई नंबर बिना पक्के स्रोत के न जोड़ें
- `src/message.js`: मदद-संदेश बनाना; Kotlin का `core/Message.kt` इससे हूबहू मिलता है (JUnit जाँचता है)
- `src/speed.js`: गति-चेतावनी के नियम (ब्राउज़र और Node.js)
- `src/app.js`: स्क्रीनें, टैब, अनुमति-कार्ड, डेमो मोड, भाषा, सेंसर, GPS, अलार्म, आवाज़, संदेश, राहवीर मोड, लॉग, रिकॉर्डर, Wake Lock, स्वचालित डेमो
- `src/demo-traces.js`: ऐप के डेमो के 2 नमूने। इसे हाथ से न बदलें, `tools/generate_traces.js` बनाता है
- `data/traces/*.json`: 11 सिंथेटिक नमूने
- `tools/run_tests.js`: परीक्षण चलाकर `results/results.md` बनाता है
- `tools/test_location.js`: नकली GPS रीडिंग से `src/location.js` की जाँच
- `tools/check_i18n.js`: अनुवाद की जाँच (हर कुंजी पाँचों भाषाओं में, कोई खाली नहीं, इस्तेमाल हुई हर कुंजी मौजूद, Kotlin की `t("...")` और `K(...)` कुंजियाँ भी, `index.html` में कोई सीधा शब्द नहीं)
- `tools/evaluate_trips.js` (`npm run trips`): `data/field/` (git में नहीं) की असली यात्राओं से `results/field_results.md`; डेटा न हो तो "असली यात्रा-डेटा जमा किया जा रहा है"
- `tools/test_speed.js`: `src/speed.js` की जाँच
- `tools/button_check.js`: हर बटन दबाकर जाँच, `results/button_check.md` बनाता है। वेब: `node tools/button_check.js` (Edge या Chrome headless, नकली OSM जवाब, कोई SMS या कॉल नहीं)। Android: `node tools/button_check.js --android` (चालू emulator, debug APK)
- `results/phone_test_checklist.md`: असली फोन पर हाथ से जाँच की सूची
- `tools/test_roadinfo.js`: नकली Nominatim और Overpass जवाबों से `src/roadinfo.js` और `src/helplines.js` की जाँच
- `README.md`: हैकाथॉन के 8 हिस्सों वाला हिंदी README
- `LICENSE`: MIT लाइसेंस
- `sw.js`, `manifest.json`, `icon.svg`, `.nojekyll`: बिना इंटरनेट चलना और GitHub Pages

## नियम
1. ऐप का हर शब्द `src/i18n.js` से आए, हर भाषा अपनी लिपि में, और अंक, समय और तारीख हर भाषा में अंग्रेज़ी अंकों में। हिंदी शुद्ध हिंदी हो। आशीष से बात हिंदी में।
2. कोई बाहरी लाइब्रेरी, npm पैकेज या build step नहीं। सादा HTML, CSS और JavaScript। npm पैकेज की छूट केवल mobile/ फ़ोल्डर के लिए है; मुख्य वेब-ऐप (index.html, src/) बिना पैकेज के ही रहेगा।
3. `src/detector.js` में कोई भी बदलाव हो, तो उसके बाद `node tools/run_tests.js` चलाएँ और नतीजा बताएँ। README के परिणाम भी उसी से मिलाएँ।
4. कोई अंक, सटीकता या परिणाम अपनी ओर से न गढ़ें और न बढ़ाएँ। कमियाँ ईमानदारी से लिखें। नमूना-डेटा सिंथेटिक है, यह हमेशा साफ़ लिखा रहे।
5. वीडियो के लिए नियम: जो वीडियो में दिखे, वह इसी repository से चलना चाहिए।
6. वेब-ऐप की सीमाएँ छिपाएँ नहीं: ब्राउज़र खुद SMS नहीं भेजता, 112 अपने-आप डायल नहीं होता, और 500 मीटर रक्षक सूची डेमो डेटा है।
7. आशीष कोडर नहीं हैं। टर्मिनल का कोई कदम हो तो एक बार में एक ही कमांड दें। साथ में बताएँ कि कहाँ चलानी है (VS Code टर्मिनल, `PS D:\rakshak>` पर) और नतीजा क्या आना चाहिए।
8. फोन पर सेंसर और GPS केवल https (GitHub Pages) या localhost पर चलते हैं।
9. पाँचों भाषाएँ हमेशा साथ अपडेट हों: कोई नया या बदला शब्द हो, तो hi, en, bn, mr, ta, पाँचों में एक साथ। फिर `node tools/check_i18n.js` चलाएँ। bn, mr और ta के अनुवाद अभी मूल भाषी से जाँचे जाने बाकी हैं, यह README में लिखा रहे।
10. क्रीम रंग बना रहे: पृष्ठभूमि #F7F1E3, कार्ड #FFFBF2, किनारे #E6DCC8; साथ में #13202B, #B83A0B, #F2B33D। हर रंग `:root` के वेरिएबल से, लिखावट का कंट्रास्ट कम से कम 4.5:1, हर बटन कम से कम 48 पिक्सल ऊँचा।
11. नाम, संपर्क और चिकित्सा जानकारी केवल फोन में (localStorage) रहे, किसी सर्वर पर न जाए। केवल लोकेशन OpenStreetMap को जाती है (सड़क और अस्पताल के लिए), यह README और सेटअप पर लिखा है।
12. OpenStreetMap का श्रेय (© OpenStreetMap contributors, ODbL) पहरा, मदद और राहवीर स्क्रीन पर बना रहे, और Nominatim की नीति (1 सेकंड में 1 अनुरोध, cache) न टूटे।

## चलाना
- परीक्षण: `node tools/run_tests.js` (अपेक्षित नतीजा: "सही: 10/11", और bike_low_g_fall ज्ञात कमी है)
- लोकेशन-परीक्षण: `node tools/test_location.js` (अपेक्षित नतीजा: "लोकेशन-परीक्षण सही: 18/18")
- अनुवाद-जाँच: `node tools/check_i18n.js` (अपेक्षित नतीजा: "अनुवाद-जाँच सही: 7/7")
- सड़क-जाँच: `node tools/test_roadinfo.js` (अपेक्षित नतीजा: "सड़क-जाँच सही: 38/38")
- गति-परीक्षण: `node tools/test_speed.js` (अपेक्षित नतीजा: "गति-परीक्षण सही: 14/14")
- पाँचों एक साथ: `npm test`
- बटन-जाँच: `node tools/button_check.js` (अपेक्षित: "बटन-जाँच (वेब) सही: 78/78"); Android emulator पर `--android`, जो APK इंस्टॉल हो उसी संस्करण की (अपेक्षित: full 53/53, lite 55/55)
- `src/location.js` बदले तो `node tools/test_location.js` चलाएँ और नतीजा बताएँ। `sw.js` की कैश-सूची में नई फ़ाइल जोड़ें और कैश का नाम बदलें (अभी v9)। कोई भी ऐप-फ़ाइल बदले, तब भी कैश का नाम बदलें।
- कंप्यूटर पर ऐप: `python -m http.server 8080`, फिर ब्राउज़र में http://localhost:8080 (कंप्यूटर पर सेंसर नहीं, इसलिए http://localhost:8080/?demo=1) (Mac और Linux पर `python3 -m http.server 8080`)
- प्रकाशन: GitHub repository `tylo-rakshak-poc` (Public), Settings › Pages › Branch: main, folder: / (root)

## Android ऐप: बीटा 0.6 (`mobile/`, Capacitor 7)
- वेब-ऐप वही है: `mobile/scripts/copy-web.js` ऊपर की `index.html`, `manifest.json`, `icon.svg`, `sw.js` और `src/` को `mobile/www/` में कॉपी करता है। वेब-ऐप की कोई फ़ाइल `mobile/` में हाथ से न बदलें; बदलाव ऊपर करें, फिर दोबारा कॉपी करें।
- appId `in.tylo.rakshak`, नाम रक्षक, minSdk 28, targetSdk और compileSdk 35 (`mobile/android/variables.gradle`)। Capacitor 8 या 9 पर न जाएँ, वे SDK 36 माँगते हैं।
- कोई सर्वर या Firebase नहीं। सारा native काम Kotlin plugin **RakshakNative** में (`mobile/android/app/src/main/java/in/tylo/rakshak/`):
  - `RakshakNativePlugin.kt`: वेब से पुल (`Capacitor.nativePromise('RakshakNative', ...)`, बिना npm)
  - `PermissionGateActivity.kt`: अनुमति-द्वार। ज़रूरी: सटीक लोकेशन, हर समय लोकेशन, सेंसर। बाकी वैकल्पिक, होम पर "अभी चालू करें"
  - `GuardService.kt`: Foreground Service, सेंसर, Fused लोकेशन, उपग्रह, बैरोमीटर (केवल लॉग), रिकॉर्डर, 5 सेकंड आवाज़-जाँच (केवल memory)
  - `Alarm.kt`: लॉक-स्क्रीन अलार्म, गिनती, बोलकर रद्द, TTS
  - `Emergency.kt`: अपने-आप SMS (कई हिस्से, 30 सेकंड पर फिर कोशिश, 10 मिनट) और बारी-बारी कॉल
  - `RahveerActivity.kt`, `Ble.kt` (बिना नेटवर्क SOS, कौन SMS भेजे), `Lookup.kt` (Nominatim, Mappls, Overpass), `Receivers.kt`, `Base.kt`
  - `core/`: शुद्ध Kotlin (Detector, Message, Geo, Road, Mesh, I18n, Speed, ServerBridge)। JS से हूबहू; `src/detector.js`, `src/message.js` या `src/speed.js` बदले तो Kotlin भी बदलें
- **सुरक्षा के 3 नियम:**
  1. परीक्षण मोड शुरू से चालू: SMS "[परीक्षण, असली दुर्घटना नहीं]" से शुरू, 112 और 108 पर कभी अपने-आप कॉल नहीं, लाल पट्टी; बंद करने के लिए दो बार पक्का।
  2. परीक्षण नंबर केवल `mobile/test-contacts.local.json` (git में नहीं)। "परीक्षण संपर्क भरें" केवल debug APK में।
  3. कोई key, keystore या पासवर्ड git में नहीं।
- अनुमति-द्वार और Android स्क्रीनों के शब्द `src/i18n.js` से आते हैं (build में `i18n.json` बनती है)। `mobile/scripts/gate-strings.js` अब केवल ऐप का नाम बनाता है; `res/values*/strings.xml` हाथ से न बदलें।
- **दो संस्करण (product flavors, `dist`):** **lite** (SEND_SMS, CALL_PHONE, READ_PHONE_STATE, MODIFY_AUDIO_SETTINGS नहीं; `src/lite/AndroidManifest.xml` में `tools:node="remove"`; `BuildConfig.LITE`; गिनती के बाद `Emergency.kt` का `LiteSend` SMS ऐप (सारे नंबर, पूरा संदेश) और फिर डायलर खोलता है; फोन लॉक हो तो खुलने पर; Android 14+ में दूसरा ऐप केवल हमारी सामने वाली स्क्रीन से खुल सकता है) WhatsApp से बाँटने के लिए; **full** (अपने-आप SMS और कॉल) USB या Play Internal testing के लिए। Play Protect की आधिकारिक रोक-सूची: RECEIVE_SMS, READ_SMS, BIND_NOTIFICATION_LISTENER_SERVICE, BIND_ACCESSIBILITY_SERVICE (ये कभी न जोड़ें)।
- APK बनाना: `mobile` फ़ोल्डर में `npm run apk` (वेब-फ़ाइलें कॉपी, sync, फिर lite और full debug APK)। JDK 21 चाहिए; स्क्रिप्ट उसे अपने-आप ढूँढती है। APK: `mobile/android/app/build/outputs/apk/{lite,full}/debug/app-{lite,full}-debug.apk`
- Release: keystore एक बार `node mobile/scripts/make-keystore.js` से (पासवर्ड आशीष खुद टर्मिनल में डालते हैं, Claude कभी नहीं देखे या रखे), `mobile/keystore/rakshak-release.jks`, पासवर्ड `mobile/android/local.properties` की RELEASE_ पंक्तियों में। फिर `mobile` में `npm run release`: `mobile/release-files/Rakshak-beta-0.6-{lite,full}.apk` और `-full.aab`। keystore/, release-files/, local.properties git में कभी नहीं। Play के कदम: `docs/play_internal_testing.md`
- Kotlin परीक्षण: `mobile/android` में `.\gradlew.bat testLiteDebugUnitTest testFullDebugUnitTest` (अपेक्षित: दोनों में 21 परीक्षण सही, Kotlin पहचान 10/11, JS से फ़र्क 0)
- Mappls key केवल `mobile/android/local.properties` में `MAPPLS_KEY=...`; key न हो तो OpenStreetMap। key कोड में कभी नहीं।
- 112 पर SMS का बटन नहीं है: पक्का सरकारी तरीका नहीं मिला।
- iOS: `mobile/ios/` में ढाँचा; Mac और Xcode चाहिए, जाँच नहीं हुई।
- Emulator: API 28 और 35 पर बटन-जाँच full 53/53, lite 55/55, असली swipe लॉक-स्क्रीन के साथ (औज़ार `locksettings set-disabled false` करता है; जाँच से पहले emulator में SIM (`gsm.sim.state` = LOADED) देखें) (README में तालिका)। बाकी: API 30/33/34 (image डाउनलोड होनी है), असली फोन पर परीक्षण (`results/phone_test_checklist.md`)।
- emulator पर परीक्षण दुर्घटना: `adb root`, फिर `adb shell am start-foreground-service -n in.tylo.rakshak/.GuardService -a in.tylo.rakshak.GUARD_SIM` (केवल परीक्षण मोड में चलता है)

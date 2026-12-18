# Google Play Console पर Internal testing से रक्षक बाँटना

Internal testing से रक्षक का **full** संस्करण (अपने-आप SMS और कॉल) जाँचने वालों तक Google Play से पहुँचता है। Play से इंस्टॉल हुए ऐप को Play Protect "सीधे इंस्टॉल" वाली रोक नहीं लगाता, इसलिए WhatsApp या फ़ाइल वाली दिक्कत नहीं आती।

ध्यान दें: नीचे की बातें Google की उस समय की नीतियों पर आधारित हैं। Play Console की स्क्रीनें और नियम बदलते रहते हैं, इसलिए हर कदम पर Play Console में लिखी बात ही अंतिम मानें।

## पहले से क्या चाहिए

1. **Google Play developer खाता:** https://play.google.com/console पर बनता है, एक बार का शुल्क 25 अमेरिकी डॉलर। पहचान की जाँच (सरकारी पहचान-पत्र, पता, फोन) में कुछ दिन लग सकते हैं।
   - खाता "Personal" (व्यक्तिगत) हो, तो आम लोगों के लिए (Production) ऐप डालने से पहले कम से कम 12 जाँचने वालों के साथ लगातार 14 दिन का Closed test ज़रूरी है। Internal testing पर यह शर्त नहीं है।
   - "Organization" खाते के लिए D-U-N-S नंबर चाहिए।
2. **हस्ताक्षर वाली AAB फ़ाइल:** Google Play नए ऐप के लिए APK नहीं, AAB (Android App Bundle) लेता है।
   - `mobile` फ़ोल्डर में `npm run release` चलाएँ। यह `mobile/release-files/Rakshak-beta-0.6-full.aab` बनाता है (release keystore से हस्ताक्षरित)।
   - यही keystore Play पर "upload key" बनती है। इसे और इसका पासवर्ड कभी न खोएँ (README का "release keystore" हिस्सा देखें)।

## कदम

1. Play Console खोलें → **Create app**।
   - App name: `रक्षक` (या `TYLO Rakshak`)
   - Default language: हिंदी
   - App या game: App · Free या paid: Free
   - नीतियों वाले दोनों खाने पढ़कर ✔ करें → **Create app**।
2. बाईं ओर **Test and release › Testing › Internal testing** → **Create new release**।
3. **App signing:** पहली बार पूछे जाने पर "Use Google-generated key" (Play App Signing) चुनें। हमारी keystore तब केवल अपलोड के लिए रहती है।
4. **App bundles:** `Rakshak-beta-0.6-full.aab` यहाँ खींचकर डालें।
   - Release name अपने-आप "9 (0.6.0-beta)" आएगा।
   - Release notes (हिंदी): "बीटा 0.6: परीक्षण संस्करण। परीक्षण मोड शुरू से चालू: हर SMS '[परीक्षण, असली दुर्घटना नहीं]' से शुरू, 112 और 108 पर कभी अपने-आप कॉल नहीं।"
5. **Testers** टैब → **Create email list** → जाँचने वालों के Gmail पते डालें (Internal testing में अधिकतम 100) → सहेजें, और सूची पर ✔ करें।
6. **Save** → **Review release** → **Start rollout to Internal testing**।
7. Play Console जो-जो माँगे, वह भरें (बाईं ओर **Policy and programs › App content**)। रक्षक के लिए ये ख़ास हैं:
   - **Privacy policy:** एक सार्वजनिक पेज का लिंक, जिसमें लिखा हो कि नाम, संपर्क और चिकित्सा जानकारी केवल फोन में रहती है, और केवल लोकेशन OpenStreetMap को जाती है (सड़क और अस्पताल के लिए)।
   - **Permissions declaration (SMS):** SEND_SMS के लिए Google की नीति में "Physical safety / emergency alerts" (आपात स्थिति में SMS अलर्ट भेजने वाले ऐप) एक मान्य उपयोग है। फ़ॉर्म में यही चुनें और बताएँ कि दुर्घटना पहचानने पर आपात संपर्कों को SMS जाता है। एक छोटा वीडियो माँगा जा सकता है (परीक्षण दुर्घटना → 15 सेकंड → SMS)।
   - **Location permissions (हर समय लोकेशन):** बताएँ कि यात्रा में स्क्रीन बंद होने पर भी दुर्घटना की जगह के लिए चाहिए, और वीडियो।
   - **Full-screen intent (Android 14+):** लॉक-स्क्रीन पर दुर्घटना-अलार्म के लिए।
   - **Foreground service types:** location और microphone, कारण के साथ।
   - **Data safety:** लोकेशन (सड़क और अस्पताल खोजने के लिए OpenStreetMap को), बाकी कुछ इकट्ठा नहीं होता।
   - **Content rating, Target audience:** प्रश्नावली भरें (18+ चुनना ठीक है)।
8. Rollout के बाद **Internal testing › Testers** में **Copy link** दबाएँ। यह लिंक जाँचने वालों को भेजें।
9. जाँचने वाले अपने फोन पर उसी Gmail से लिंक खोलें → **Accept invite** → **Download it on Google Play** → इंस्टॉल।

## नया संस्करण भेजना

1. `mobile/android/app/build.gradle` में versionCode 1 बढ़ाएँ (Play वही versionCode दोबारा नहीं लेता)।
2. `npm run release` से नई AAB बनाएँ (वही keystore)।
3. Internal testing → **Create new release** → नई AAB → **Start rollout**। जाँचने वालों के फोन पर Play से अपडेट आ जाएगा।

## ध्यान रखें

- Play से बँटा ऐप भी **परीक्षण मोड** में ही शुरू होता है। असली उपयोग से पहले Play की SMS और लोकेशन वाली घोषणाएँ मंज़ूर होनी चाहिए।
- Play पर lite संस्करण की ज़रूरत नहीं: Play से इंस्टॉल हुए full संस्करण को Play Protect की "सीधे इंस्टॉल" वाली रोक नहीं लगती।
- keystore, पासवर्ड और `local.properties` कभी git में या किसी चैट में न डालें।

// अनुमति-द्वार (Android) के शब्द, 5 भाषाओं में। इसी से res/values*/strings.xml बनते हैं।
// कोई शब्द बदलना हो तो यहीं, पाँचों भाषाओं में एक साथ बदलें, फिर: node scripts/gate-strings.js
'use strict';
const fs = require('fs');
const path = require('path');

const S = {
  hi: {
    gate_title: 'रक्षक को ये अनुमतियाँ चाहिए',
    gate_sub: 'दुर्घटना के समय आपकी मदद के लिए। हर अनुमति क्यों चाहिए, नीचे लिखा है। आपका नाम और संपर्क केवल इसी फोन में रहते हैं।',
    gate_required: '(ज़रूरी)',
    gate_need_loc: 'सटीक लोकेशन के बिना रक्षक आगे नहीं बढ़ सकता।',
    gate_optional: 'बाकी अनुमतियाँ न मिलें, तब भी ऐप चलेगा, पर वह सुविधा काम नहीं करेगी।',
    p_loc_h: 'सटीक लोकेशन',
    p_loc_why: 'दुर्घटना की सही जगह आपके परिवार और 112 तक पहुँचाने के लिए।',
    p_bg_h: 'हर समय लोकेशन',
    p_bg_why: 'फोन जेब में हो और स्क्रीन बंद हो, तब भी पहरा चलता रहे। अगले पन्ने पर "हर समय अनुमति दें" चुनें।',
    p_mic_h: 'माइक',
    p_mic_why: '"मैं ठीक हूँ" बोलकर अलार्म रोकने के लिए। कुछ भी रिकॉर्ड नहीं होता।',
    p_notif_h: 'सूचनाएँ',
    p_notif_why: 'पहरा चालू होने और दुर्घटना के अलार्म की सूचना दिखाने के लिए।',
    p_sms_h: 'SMS भेजना',
    p_sms_why: 'दुर्घटना होने पर आपके आपात संपर्कों को संदेश भेजने के लिए।',
    p_call_h: 'फोन करना',
    p_call_why: 'संदेश के बाद आपके आपात संपर्कों को कॉल करने के लिए।',
    p_fsi_h: 'लॉक-स्क्रीन पर पूरी स्क्रीन अलार्म',
    p_fsi_why: 'फोन लॉक हो, तब भी अलार्म और राहवीर कार्ड पूरी स्क्रीन पर दिखें। अगले पन्ने पर रक्षक के लिए इसे चालू करें।',
    st_ok: 'मिल गई',
    st_no: 'अभी नहीं मिली',
    st_denied: 'मना कर दी गई। सेटिंग में "अनुमतियाँ" खोलकर चालू करें।',
    st_na: 'इस Android में इसकी अलग अनुमति ज़रूरी नहीं',
    st_bg_first: 'पहले सटीक लोकेशन की अनुमति दें।',
    btn_allow: 'अनुमति दें',
    btn_settings: 'सेटिंग खोलें',
    btn_special: 'विशेष ऐक्सेस खोलें',
    btn_continue: 'आगे बढ़ें',
  },
  en: {
    gate_title: 'Rakshak needs these permissions',
    gate_sub: 'To help you after an accident. Each one says why it is needed. Your name and contacts stay only on this phone.',
    gate_required: '(required)',
    gate_need_loc: 'Rakshak cannot continue without precise location.',
    gate_optional: 'The app still works without the other permissions, but that feature will not.',
    p_loc_h: 'Precise location',
    p_loc_why: 'To send the exact accident spot to your family and 112.',
    p_bg_h: 'Location all the time',
    p_bg_why: 'So the watch keeps running with the phone in your pocket and the screen off. On the next page choose "Allow all the time".',
    p_mic_h: 'Microphone',
    p_mic_why: 'To stop the alarm by saying "I am fine". Nothing is recorded.',
    p_notif_h: 'Notifications',
    p_notif_why: 'To show that the watch is on, and the accident alarm.',
    p_sms_h: 'Send SMS',
    p_sms_why: 'To send a message to your emergency contacts after an accident.',
    p_call_h: 'Make phone calls',
    p_call_why: 'To call your emergency contacts after the message.',
    p_fsi_h: 'Full-screen alarm on the lock screen',
    p_fsi_why: 'So the alarm and the Rahveer card show full screen even when the phone is locked. Turn it on for Rakshak on the next page.',
    st_ok: 'Granted',
    st_no: 'Not granted yet',
    st_denied: 'Denied. Open Settings, then "Permissions", and turn it on.',
    st_na: 'Not needed separately on this Android version',
    st_bg_first: 'Allow precise location first.',
    btn_allow: 'Allow',
    btn_settings: 'Open settings',
    btn_special: 'Open special access',
    btn_continue: 'Continue',
  },
  bn: {
    gate_title: 'রক্ষকের এই অনুমতিগুলো দরকার',
    gate_sub: 'দুর্ঘটনার সময় আপনাকে সাহায্য করার জন্য। প্রতিটি অনুমতি কেন দরকার, নিচে লেখা আছে। আপনার নাম ও যোগাযোগ শুধু এই ফোনেই থাকে।',
    gate_required: '(জরুরি)',
    gate_need_loc: 'সঠিক লোকেশন ছাড়া রক্ষক এগোতে পারবে না।',
    gate_optional: 'বাকি অনুমতি না পেলেও অ্যাপ চলবে, কিন্তু সেই সুবিধা কাজ করবে না।',
    p_loc_h: 'সঠিক লোকেশন',
    p_loc_why: 'দুর্ঘটনার সঠিক জায়গা আপনার পরিবার ও 112-এ পৌঁছে দিতে।',
    p_bg_h: 'সবসময় লোকেশন',
    p_bg_why: 'ফোন পকেটে থাকলে আর স্ক্রিন বন্ধ থাকলেও পাহারা চলবে। পরের পাতায় "সবসময় অনুমতি দিন" বেছে নিন।',
    p_mic_h: 'মাইক',
    p_mic_why: '"আমি ঠিক আছি" বলে অ্যালার্ম থামাতে। কিছুই রেকর্ড হয় না।',
    p_notif_h: 'বিজ্ঞপ্তি',
    p_notif_why: 'পাহারা চালু থাকার আর দুর্ঘটনার অ্যালার্মের বিজ্ঞপ্তি দেখাতে।',
    p_sms_h: 'SMS পাঠানো',
    p_sms_why: 'দুর্ঘটনা হলে আপনার জরুরি যোগাযোগদের বার্তা পাঠাতে।',
    p_call_h: 'ফোন করা',
    p_call_why: 'বার্তার পরে আপনার জরুরি যোগাযোগদের ফোন করতে।',
    p_fsi_h: 'লক-স্ক্রিনে পুরো স্ক্রিন অ্যালার্ম',
    p_fsi_why: 'ফোন লক থাকলেও অ্যালার্ম আর রাহবীর কার্ড পুরো স্ক্রিনে দেখাতে। পরের পাতায় রক্ষকের জন্য এটি চালু করুন।',
    st_ok: 'পাওয়া গেছে',
    st_no: 'এখনও পাওয়া যায়নি',
    st_denied: 'না করা হয়েছে। সেটিংসে "অনুমতি" খুলে চালু করুন।',
    st_na: 'এই Android-এ আলাদা অনুমতি লাগে না',
    st_bg_first: 'আগে সঠিক লোকেশনের অনুমতি দিন।',
    btn_allow: 'অনুমতি দিন',
    btn_settings: 'সেটিংস খুলুন',
    btn_special: 'বিশেষ অ্যাক্সেস খুলুন',
    btn_continue: 'এগিয়ে যান',
  },
  mr: {
    gate_title: 'रक्षकला या परवानग्या हव्यात',
    gate_sub: 'अपघाताच्या वेळी तुमच्या मदतीसाठी. प्रत्येक परवानगी का हवी, ते खाली लिहिले आहे. तुमचे नाव आणि संपर्क फक्त याच फोनमध्ये राहतात.',
    gate_required: '(आवश्यक)',
    gate_need_loc: 'अचूक लोकेशनशिवाय रक्षक पुढे जाऊ शकत नाही.',
    gate_optional: 'बाकी परवानग्या मिळाल्या नाहीत तरी अ‍ॅप चालेल, पण ती सुविधा काम करणार नाही.',
    p_loc_h: 'अचूक लोकेशन',
    p_loc_why: 'अपघाताची नेमकी जागा तुमच्या कुटुंबाला आणि 112 ला पोहोचवण्यासाठी.',
    p_bg_h: 'नेहमी लोकेशन',
    p_bg_why: 'फोन खिशात असला आणि स्क्रीन बंद असली तरी पहारा चालू राहावा. पुढच्या पानावर "नेहमी परवानगी द्या" निवडा.',
    p_mic_h: 'माइक',
    p_mic_why: '"मी ठीक आहे" बोलून अलार्म थांबवण्यासाठी. काहीही रेकॉर्ड होत नाही.',
    p_notif_h: 'सूचना',
    p_notif_why: 'पहारा चालू असल्याची आणि अपघाताच्या अलार्मची सूचना दाखवण्यासाठी.',
    p_sms_h: 'SMS पाठवणे',
    p_sms_why: 'अपघात झाल्यावर तुमच्या आपत्कालीन संपर्कांना संदेश पाठवण्यासाठी.',
    p_call_h: 'फोन करणे',
    p_call_why: 'संदेशानंतर तुमच्या आपत्कालीन संपर्कांना कॉल करण्यासाठी.',
    p_fsi_h: 'लॉक-स्क्रीनवर पूर्ण स्क्रीन अलार्म',
    p_fsi_why: 'फोन लॉक असला तरी अलार्म आणि राहवीर कार्ड पूर्ण स्क्रीनवर दिसावे. पुढच्या पानावर रक्षकसाठी हे चालू करा.',
    st_ok: 'मिळाली',
    st_no: 'अजून मिळाली नाही',
    st_denied: 'नाकारली. सेटिंगमध्ये "परवानग्या" उघडून चालू करा.',
    st_na: 'या Android मध्ये याची वेगळी परवानगी लागत नाही',
    st_bg_first: 'आधी अचूक लोकेशनची परवानगी द्या.',
    btn_allow: 'परवानगी द्या',
    btn_settings: 'सेटिंग उघडा',
    btn_special: 'विशेष अ‍ॅक्सेस उघडा',
    btn_continue: 'पुढे चला',
  },
  ta: {
    gate_title: 'ரக்ஷக்கிற்கு இந்த அனுமதிகள் தேவை',
    gate_sub: 'விபத்தின்போது உங்களுக்கு உதவ. ஒவ்வொரு அனுமதியும் ஏன் தேவை என்று கீழே உள்ளது. உங்கள் பெயரும் தொடர்புகளும் இந்த ஃபோனில் மட்டுமே இருக்கும்.',
    gate_required: '(கட்டாயம்)',
    gate_need_loc: 'துல்லியமான இருப்பிடம் இல்லாமல் ரக்ஷக் தொடர முடியாது.',
    gate_optional: 'மற்ற அனுமதிகள் இல்லாவிட்டாலும் ஆப் இயங்கும், ஆனால் அந்த வசதி வேலை செய்யாது.',
    p_loc_h: 'துல்லியமான இருப்பிடம்',
    p_loc_why: 'விபத்து நடந்த சரியான இடத்தை உங்கள் குடும்பத்துக்கும் 112-க்கும் அனுப்ப.',
    p_bg_h: 'எப்போதும் இருப்பிடம்',
    p_bg_why: 'ஃபோன் பையில் இருந்து திரை அணைந்திருந்தாலும் கண்காணிப்பு தொடர. அடுத்த பக்கத்தில் "எப்போதும் அனுமதி" என்பதைத் தேர்ந்தெடுக்கவும்.',
    p_mic_h: 'மைக்',
    p_mic_why: '"நான் நலமாக இருக்கிறேன்" என்று சொல்லி அலாரத்தை நிறுத்த. எதுவும் பதிவு செய்யப்படாது.',
    p_notif_h: 'அறிவிப்புகள்',
    p_notif_why: 'கண்காணிப்பு இயங்குவதையும் விபத்து அலாரத்தையும் அறிவிப்பாகக் காட்ட.',
    p_sms_h: 'SMS அனுப்புதல்',
    p_sms_why: 'விபத்து நடந்தால் உங்கள் அவசரத் தொடர்புகளுக்குச் செய்தி அனுப்ப.',
    p_call_h: 'அழைப்பு செய்தல்',
    p_call_why: 'செய்திக்குப் பிறகு உங்கள் அவசரத் தொடர்புகளை அழைக்க.',
    p_fsi_h: 'பூட்டுத் திரையில் முழுத்திரை அலாரம்',
    p_fsi_why: 'ஃபோன் பூட்டியிருந்தாலும் அலாரமும் ராஹ்வீர் அட்டையும் முழுத்திரையில் தெரிய. அடுத்த பக்கத்தில் ரக்ஷக்கிற்கு இதை இயக்கவும்.',
    st_ok: 'கிடைத்தது',
    st_no: 'இன்னும் கிடைக்கவில்லை',
    st_denied: 'மறுக்கப்பட்டது. அமைப்புகளில் "அனுமதிகள்" திறந்து இயக்கவும்.',
    st_na: 'இந்த Android-இல் தனி அனுமதி தேவையில்லை',
    st_bg_first: 'முதலில் துல்லியமான இருப்பிட அனுமதி தரவும்.',
    btn_allow: 'அனுமதி கொடு',
    btn_settings: 'அமைப்புகளைத் திற',
    btn_special: 'சிறப்பு அணுகலைத் திற',
    btn_continue: 'தொடரவும்',
  },
};

// ऐप का नाम हर भाषा में (वेब-ऐप के splash_word जैसा)
const NAME = { hi: 'रक्षक', en: 'Rakshak', bn: 'রক্ষক', mr: 'रक्षक', ta: 'ரக்ஷக்' };

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/'/g, "\\'").replace(/"/g, '\\"');
}

// जाँच: हर भाषा में वही कुंजियाँ, कोई खाली नहीं, केवल अंग्रेज़ी अंक
const keys = Object.keys(S.hi);
let bad = 0;
for (const l of Object.keys(S)) {
  for (const k of keys) {
    const v = S[l][k];
    if (!v || !v.trim()) { console.error('खाली या गायब: ' + l + '.' + k); bad++; }
    else if (/[\u0966-\u096F\u09E6-\u09EF\u0BE6-\u0BEF]/.test(v)) { console.error('भारतीय अंक: ' + l + '.' + k); bad++; }
  }
  for (const k of Object.keys(S[l])) if (!keys.includes(k)) { console.error('फ़ालतू कुंजी: ' + l + '.' + k); bad++; }
}
if (bad) process.exit(1);

const RES = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
// hi सबसे पहली भाषा है, इसलिए वही मूल (values/) में; बाकी अपनी-अपनी values-xx/ में
const DIRS = { hi: 'values', en: 'values-en', bn: 'values-bn', mr: 'values-mr', ta: 'values-ta' };
for (const l of Object.keys(DIRS)) {
  const out = path.join(RES, DIRS[l]);
  fs.mkdirSync(out, { recursive: true });
  const lines = ['<?xml version="1.0" encoding="utf-8"?>',
    '<!-- अपने-आप बना: mobile/scripts/gate-strings.js। हाथ से न बदलें। -->', '<resources>'];
  if (l === 'hi') {
    lines.push('    <string name="app_name">रक्षक</string>',
      '    <string name="title_activity_main">रक्षक</string>',
      '    <string name="package_name" translatable="false">in.tylo.rakshak</string>',
      '    <string name="custom_url_scheme" translatable="false">in.tylo.rakshak</string>');
  } else {
    lines.push('    <string name="app_name">' + NAME[l] + '</string>',
      '    <string name="title_activity_main">' + NAME[l] + '</string>');
  }
  for (const k of keys) lines.push('    <string name="' + k + '">' + esc(S[l][k]) + '</string>');
  lines.push('</resources>', '');
  fs.writeFileSync(path.join(out, 'strings.xml'), lines.join('\n'), 'utf8');
}
console.log('अनुमति-द्वार के शब्द: ' + keys.length + ' कुंजियाँ × 5 भाषाएँ, सही');

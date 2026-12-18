/*
 * TYLO रक्षक: आपात नंबरों की सूची, हर नंबर का स्रोत साथ में।
 * नियम: कोई भी नंबर अपनी ओर से न गढ़ें। नया नंबर तभी जोड़ें जब उसका सरकारी स्रोत हो।
 * नाम (label) src/i18n.js से आते हैं; यहाँ केवल नंबर, कुंजी और स्रोत।
 * ब्राउज़र और Node.js, दोनों में चलता है।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloHelplines = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const HELPLINES = {
    112: {
      num: '112',
      key: 'hl_112',
      source: 'ERSS (Emergency Response Support System), गृह मंत्रालय, भारत सरकार',
      url: 'https://112.gov.in/',
    },
    108: {
      num: '108',
      key: 'hl_108',
      source: 'आपात एम्बुलेंस सेवा, राष्ट्रीय स्वास्थ्य मिशन (राज्यों द्वारा चलाई जाती है)',
      url: 'https://nhm.gov.in/',
    },
    1033: {
      num: '1033',
      key: 'hl_1033',
      source: 'NHAI राष्ट्रीय राजमार्ग हेल्पलाइन (आकाशवाणी समाचार, सितंबर 2026: "NHAI to upgrade 1033 National Highway Helpline")',
      url: 'https://newsonair.gov.in/nhai-to-upgrade-1033-national-highway-helpline-with-advanced-technology/',
    },
  };

  // दूसरी सरकारी कड़ियाँ (नंबर नहीं)
  const LINKS = {
    eraktkosh: {
      url: 'https://eraktkosh.mohfw.gov.in/',
      source: 'e-RaktKosh, स्वास्थ्य और परिवार कल्याण मंत्रालय (mohfw.gov.in का सरकारी पता)',
    },
  };

  /*
   * राहवीर और मदद-स्क्रीन की योजना और कानून वाली पंक्तियों (i18n: rv_p1, rv_p2, rv_p3, rv_src) के स्रोत।
   * बीटा 0.6 (दिसंबर 2026) में दोबारा मिलाए गए। जो पक्का नहीं मिला, वह ऐप से हटाया गया:
   * "पुलिस को 24 घंटे में सूचना" वाली समय-सीमा किसी सरकारी स्रोत में नहीं मिली, इसलिए हटाई।
   */
  const SCHEMES = {
    rahveer: {
      fact: 'राहवीर (नेक मददगार) को हर दुर्घटना पर ₹25,000; कई मददगार हों तो राशि बराबर बँटती है',
      source: 'सड़क परिवहन और राजमार्ग मंत्रालय, Scheme Guidelines on RahVeer (2025)',
      url: 'https://morth.nic.in/sites/default/files/Scheme-Guidelines-on-RahVeer.pdf',
    },
    sec134a: {
      fact: 'धारा 134A: नेक मददगार पर मदद करते समय हुई चूक के लिए कोई दीवानी या आपराधिक कार्रवाई नहीं',
      source: 'मोटर वाहन अधिनियम 1988, धारा 134A (मोटर वाहन (संशोधन) अधिनियम 2019 से जोड़ी गई, 1 अक्टूबर 2020 से लागू), India Code',
      url: 'https://indiacode.nic.in/bitstream/123456789/1798/1/A1988-59.pdf',
    },
    pmrahat: {
      fact: 'PM-RAHAT: हर पात्र घायल को नामित अस्पताल में दुर्घटना की तारीख से 7 दिन तक ₹1.5 लाख तक कैशलेस इलाज',
      source: 'PIB, सड़क परिवहन और राजमार्ग मंत्रालय: "Government Launches PM RAHAT" (फ़रवरी 2026)',
      url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2228172',
    },
    cashless2025: {
      fact: 'कैशलेस इलाज की योजना: S.O. 2015(E), 5 मई 2025; ₹1.5 लाख, 7 दिन, नामित अस्पताल',
      source: 'लोकसभा अतारांकित प्रश्न 4751 का उत्तर, सड़क परिवहन और राजमार्ग मंत्रालय (अगस्त 2025)',
      url: 'https://eparlib.sansad.in/bitstream/123456789/2996727/1/AU4751_QK7Bbv.pdf',
    },
  };

  /**
   * सड़क के वर्ग के हिसाब से नंबरों का क्रम।
   *   nh (राष्ट्रीय राजमार्ग): 1033 सबसे ऊपर, फिर 112 और 108
   *   expressway: केवल 112 और 108 (1033 नहीं; एक्सप्रेसवे कंट्रोल रूम अगले संस्करण में)
   *   sh (राज्य राजमार्ग), normal, unknown: 112 सबसे ऊपर, फिर 108
   */
  function forRoadClass(cls) {
    if (cls === 'nh') return ['1033', '112', '108'];
    return ['112', '108'];
  }

  return { HELPLINES, LINKS, SCHEMES, forRoadClass };
});

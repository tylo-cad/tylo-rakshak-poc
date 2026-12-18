/*
 * DIGIPIN: डाक विभाग (India Post) का 10 अक्षर वाला डिजिटल पता।
 * यह India Post की सार्वजनिक, ओपन-सोर्स DIGIPIN विधि पर आधारित है:
 * भारत को अक्षांश 2.5° से 38.5° और देशांतर 63.5° से 99.5° के बॉक्स में लेकर
 * हर स्तर पर 4x4 ग्रिड में बाँटा जाता है; 10 स्तर = लगभग 4 मीटर का खाना।
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TyloDigipin = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GRID = [
    ['F', 'C', '9', '8'],
    ['J', '3', '2', '7'],
    ['K', '4', '5', '6'],
    ['L', 'M', 'P', 'T'],
  ];
  const B = { minLat: 2.5, maxLat: 38.5, minLon: 63.5, maxLon: 99.5 };

  function encode(lat, lon) {
    if (lat < B.minLat || lat > B.maxLat || lon < B.minLon || lon > B.maxLon) return null;
    let minLat = B.minLat, maxLat = B.maxLat, minLon = B.minLon, maxLon = B.maxLon;
    let code = '';
    for (let level = 1; level <= 10; level++) {
      const latDiv = (maxLat - minLat) / 4;
      const lonDiv = (maxLon - minLon) / 4;
      let row = 3 - Math.floor((lat - minLat) / latDiv);
      let col = Math.floor((lon - minLon) / lonDiv);
      row = Math.max(0, Math.min(row, 3));
      col = Math.max(0, Math.min(col, 3));
      code += GRID[row][col];
      if (level === 3 || level === 6) code += '-';
      maxLat = minLat + latDiv * (4 - row);
      minLat = minLat + latDiv * (3 - row);
      minLon = minLon + lonDiv * col;
      maxLon = minLon + lonDiv;
    }
    return code;
  }

  return { encode };
});

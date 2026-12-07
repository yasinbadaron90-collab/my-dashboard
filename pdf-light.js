// ════════════════════════════════════════════════════════════════════
// WHITE PDFs (v154a). Every dark-themed PDF export (statements, reports) paints a
// near-black page first, then draws light text on it. This file wraps jsPDF so that,
// when a document paints a full dark page, the page becomes white and every colour
// drawn after it is converted for white paper: dark text, light lines, pale tints.
// Builders keep their own dark-theme colours; nothing to change in them.
// Light-themed exports never paint a dark full page, so they are not touched.
// jsPDF is loaded on demand (from jspdf.umd.min.js in the app since v154h), so this hooks window.jspdf.jsPDF the moment
// the library assigns it (before any builder can use it).
// ════════════════════════════════════════════════════════════════════
(function(){
  var DARK_PAGE_MAX = 40;

  function toRGB(a){
    if(a.length >= 3 && typeof a[0] === 'number') return [a[0], a[1], a[2]];
    if(a.length === 1 && typeof a[0] === 'number') return [a[0], a[0], a[0]];
    return null; // hex strings, CMYK, etc.: leave as they are
  }
  function mx(c){ return Math.max(c[0], c[1], c[2]); }
  function mn(c){ return Math.min(c[0], c[1], c[2]); }
  function lum(c){ return 0.299*c[0] + 0.587*c[1] + 0.114*c[2]; }
  function r(v){ return Math.max(0, Math.min(255, Math.round(v))); }
  function isGrey(c){ return mx(c) - mn(c) <= 8; }

  // Text: light-on-dark becomes dark-on-light. Greys flip (dim stays secondary).
  function mapText(c){
    if(isGrey(c)){ var v = (c[0] + c[1] + c[2]) / 3; var o = r(30 + (255 - v) * 0.55); return [o, o, o]; }
    var f = Math.min(0.62, 100 / Math.max(1, lum(c)));
    return [r(c[0]*f), r(c[1]*f), r(c[2]*f)];
  }
  // Fills: near-black becomes white, dark cards become faint grey, dark tints become pale tints.
  function mapFill(c){
    var m = mx(c);
    if(isGrey(c)) return m <= 70 ? (function(){ var o = 255 - r(m * 0.4); return [o, o, o]; })() : c;
    if(m <= 45){
      var h = [c[0]/m, c[1]/m, c[2]/m], s = 0.10 + 0.12 * (m / 70);
      return [r(255 - (255 - 255*h[0]) * s), r(255 - (255 - 255*h[1]) * s), r(255 - (255 - 255*h[2]) * s)];
    }
    if(m <= 120) return [r(255 - (255 - c[0]) * 0.45), r(255 - (255 - c[1]) * 0.45), r(255 - (255 - c[2]) * 0.45)];
    return c; // bright accent stripes stay
  }
  // Lines: dark hairlines become light grey; coloured lines darken.
  function mapDraw(c){
    if(isGrey(c)){ var o = r(255 - ((c[0]+c[1]+c[2])/3) * 0.6); return [o, o, o]; }
    if(mx(c) <= 70) return mapFill(c);
    var f = Math.min(0.62, 100 / Math.max(1, lum(c)));
    return [r(c[0]*f), r(c[1]*f), r(c[2]*f)];
  }

  function wrapDoc(doc){
    var sf = doc.setFillColor, st = doc.setTextColor, sd = doc.setDrawColor, rect = doc.rect;
    var brightFill = false, light = false, rawFill = [255,255,255], rawText = [0,0,0], rawDraw = [0,0,0];
    function applyAll(){
      sf.apply(doc, mapFill(rawFill)); st.apply(doc, mapText(rawText)); sd.apply(doc, mapDraw(rawDraw));
    }
    doc.setFillColor = function(){
      var c = toRGB(arguments); if(c){ rawFill = c; brightFill = !isGrey(c) && mx(c) > 120; }
      return (light && c) ? sf.apply(doc, mapFill(c)) : sf.apply(doc, arguments);
    };
    doc.setTextColor = function(){
      var c = toRGB(arguments); if(c) rawText = c;
      if(light && c && brightFill && lum(c) < 90) return st.apply(doc, [c[0], c[1], c[2]]);
      return (light && c) ? st.apply(doc, mapText(c)) : st.apply(doc, arguments);
    };
    doc.setDrawColor = function(){
      var c = toRGB(arguments); if(c) rawDraw = c;
      return (light && c) ? sd.apply(doc, mapDraw(c)) : sd.apply(doc, arguments);
    };
    doc.rect = function(x, y, w, h, style){
      if(!light && x === 0 && y === 0 && w >= 200 && h >= 280 && style === 'F' && mx(rawFill) <= DARK_PAGE_MAX){
        light = true;
        sf.call(doc, 255, 255, 255);
        var out = rect.apply(doc, arguments);
        applyAll(); // colours chosen before the page was painted
        return out;
      }
      if(light && x === 0 && y === 0 && w >= 200 && h >= 280 && style === 'F'){ var keep = rawFill; sf.call(doc, 255, 255, 255); var o2 = rect.apply(doc, arguments); sf.apply(doc, mapFill(keep)); return o2; }
      return rect.apply(doc, arguments);
    };
    return doc;
  }

  function wrapLib(Orig){
    if(typeof Orig !== 'function' || Orig.__ybLight) return Orig;
    function Wrapped(){
      var doc = Reflect.construct(Orig, arguments);
      return wrapDoc(doc);
    }
    Wrapped.prototype = Orig.prototype;
    Object.keys(Orig).forEach(function(k){ try { Wrapped[k] = Orig[k]; } catch(e){} });
    Wrapped.API = Orig.API;
    Wrapped.__ybLight = true;
    return Wrapped;
  }

  function hookExports(obj){
    var stored = obj.jsPDF;
    try {
      Object.defineProperty(obj, 'jsPDF', {
        configurable: true, enumerable: true,
        get: function(){ return stored; },
        set: function(v){ stored = wrapLib(v); }
      });
      if(stored) stored = wrapLib(stored);
    } catch(e){}
  }

  // window.jspdf is assigned by the library's UMD wrapper before it fills in its exports.
  var current = window.jspdf;
  try {
    Object.defineProperty(window, 'jspdf', {
      configurable: true, enumerable: true,
      get: function(){ return current; },
      set: function(v){ current = v; if(v && typeof v === 'object') hookExports(v); }
    });
    if(current) hookExports(current);
  } catch(e){}

  window._ybPdfLight = { mapText: mapText, mapFill: mapFill, mapDraw: mapDraw, wrapLib: wrapLib };
})();

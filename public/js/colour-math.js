/* Colour helpers. The temperature and brightness statements are moved
   unchanged from the original app; CIELAB is new, for SHIMMER and GREY. */

import { ALL_SHADES } from "./data.js";

export function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16)
  };
}

export function relLuminance(hex) {
  const c = hexToRgb(hex);
  function lin(v) {
    v = v / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function labelColour(hex) {
  return relLuminance(hex) > 0.45 ? "#111" : "#eee";
}

export function hexToHsl(hex) {
  const c = hexToRgb(hex);
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return { h: h, s: s, l: l };
}

export function tempCategory(hex) {
  const h = hexToHsl(hex).h;
  if (h < 60 || h >= 300) return "warm";
  if (h >= 180 && h < 300) return "cool";
  return "neutral";
}

export function perceivedLuminance(hex) {
  const c = hexToRgb(hex);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
}

export function temperatureStatement(hexA, hexB) {
  const a = tempCategory(hexA), b = tempCategory(hexB);
  if (a === "warm" && b === "warm") return "Two warms, different intensities";
  if (a === "cool" && b === "cool") return "Two cools, different depths";
  if ((a === "warm" && b === "cool") || (a === "cool" && b === "warm")) return "Warm meeting cool";
  if (a === "neutral" && b === "neutral") return "Two neutrals, transitional territory";
  const other = a === "neutral" ? b : a;
  return other === "warm" ? "A neutral meeting warm" : "A neutral meeting cool";
}

/* Thresholds derived from the pairwise distribution across the shade list,
   so the three brightness categories stay roughly equally likely. */
const BRIGHTNESS_THRESHOLDS = (function () {
  const diffs = [];
  for (let i = 0; i < ALL_SHADES.length; i++) {
    for (let j = i + 1; j < ALL_SHADES.length; j++) {
      diffs.push(Math.abs(perceivedLuminance(ALL_SHADES[i].hex) - perceivedLuminance(ALL_SHADES[j].hex)));
    }
  }
  diffs.sort((a, b) => a - b);
  return {
    low: diffs[Math.floor(diffs.length / 3)],
    high: diffs[Math.floor(diffs.length * 2 / 3)]
  };
})();

export function brightnessStatement(hexA, hexB) {
  const diff = Math.abs(perceivedLuminance(hexA) - perceivedLuminance(hexB));
  if (diff < BRIGHTNESS_THRESHOLDS.low) return "Very close in brightness — watch for the edge to soften";
  if (diff <= BRIGHTNESS_THRESHOLDS.high) return "Some separation — a little depth between them";
  return "Strong separation — real depth, no ambiguity";
}

/* ---------- CIELAB (D65, sRGB) ---------- */

const XN = 0.95047, YN = 1.0, ZN = 1.08883;

function srgbToLinear(v) {
  v = v / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v) {
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
}

function f(t) {
  return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
}

function fInv(t) {
  const t3 = t * t * t;
  return t3 > 216 / 24389 ? t3 : (116 * t - 16) / (24389 / 27);
}

export function hexToLab(hex) {
  const c = hexToRgb(hex);
  const r = srgbToLinear(c.r), g = srgbToLinear(c.g), b = srgbToLinear(c.b);
  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b;
  const fx = f(x / XN), fy = f(y / YN), fz = f(z / ZN);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function toHex2(n) {
  const s = n.toString(16);
  return s.length < 2 ? "0" + s : s;
}

export function labToHex(lab) {
  const fy = (lab.L + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  const x = XN * fInv(fx), y = YN * fInv(fy), z = ZN * fInv(fz);
  const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const g = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z;
  const b = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return "#" + toHex2(linearToSrgb(r)) + toHex2(linearToSrgb(g)) + toHex2(linearToSrgb(b));
}

export function lightnessL(hex) {
  return hexToLab(hex).L;
}

export function chroma(hex) {
  const lab = hexToLab(hex);
  return Math.sqrt(lab.a * lab.a + lab.b * lab.b);
}

/* Same hue and chroma, lightness moved by delta L*. Clipped to sRGB. */
export function shiftLightness(hex, delta) {
  const lab = hexToLab(hex);
  return labToHex({ L: Math.min(100, Math.max(0, lab.L + delta)), a: lab.a, b: lab.b });
}

/* Neutral grey with the same L*. */
export function greyOf(hex) {
  const L = lightnessL(hex);
  return labToHex({ L: L, a: 0, b: 0 });
}

/* About 8 L* apart or less, a shared edge between two hues can start to
   shimmer. Approximate: a rule of thumb, not a measurement. */
export const SHIMMER_L_THRESHOLD = 8;

/* PUSH / PULL: warmer, lighter and more saturated colours tend to advance.
   Returns one plain line, worded as a tendency. */
export function advanceStatement(a, b) {
  const warmth = { warm: 1, neutral: 0, cool: -1 };
  const reasonsA = [], reasonsB = [];
  const wa = warmth[tempCategory(a.hex)], wb = warmth[tempCategory(b.hex)];
  if (wa > wb) reasonsA.push("warmer"); else if (wb > wa) reasonsB.push("warmer");
  const la = lightnessL(a.hex), lb = lightnessL(b.hex);
  if (la - lb > 5) reasonsA.push("lighter"); else if (lb - la > 5) reasonsB.push("lighter");
  const ca = chroma(a.hex), cb = chroma(b.hex);
  if (ca - cb > 10) reasonsA.push("more saturated"); else if (cb - ca > 10) reasonsB.push("more saturated");
  if (reasonsA.length === reasonsB.length) {
    if (reasonsA.length === 0) return "Neither has a clear pull forward. They tend to sit on the same plane.";
    return a.name + " is " + reasonsA.join(" and ") + ", " + b.name + " is " + reasonsB.join(" and ") + ": neither clearly tends to come forward.";
  }
  const lead = reasonsA.length > reasonsB.length ? a : b;
  const reasons = reasonsA.length > reasonsB.length ? reasonsA : reasonsB;
  return lead.name + " tends to come forward (" + reasons.join(", ") + ").";
}

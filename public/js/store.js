/* localStorage access. Every read tolerates missing or broken values;
   every write is wrapped so a full or blocked store never breaks the UI. */

import { KEYS } from "./migrate.js";

export { KEYS };

export function getJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const v = JSON.parse(raw);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

export function setJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

export function getRaw(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

export function setRaw(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}

export function getArray(key) {
  const v = getJSON(key, []);
  return Array.isArray(v) ? v : [];
}

export function getObject(key) {
  const v = getJSON(key, {});
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

export function allFthKeys() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("fth-") === 0) out[k] = localStorage.getItem(k);
  }
  return out;
}

export function makeId(prefix) {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return (prefix || "") + window.crypto.randomUUID();
  }
  return (prefix || "") + Date.now() + "-" + Math.floor(Math.random() * 100000);
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatShortDate(ts) {
  const d = new Date(ts);
  return d.getDate() + " " + MONTH_NAMES[d.getMonth()];
}

export function formatDateKey(key) {
  /* "2026-12-05" -> "5 Dec 2026" */
  const parts = (key || "").split("-");
  if (parts.length !== 3) return key || "";
  return parseInt(parts[2], 10) + " " + MONTH_NAMES[parseInt(parts[1], 10) - 1] + " " + parts[0];
}

export function localDateKey(d) {
  d = d || new Date();
  const m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}

/* Tiny event bus so views can refresh each other without import cycles. */
const listeners = {};
export function on(name, fn) {
  (listeners[name] = listeners[name] || []).push(fn);
}
export function emit(name, payload) {
  (listeners[name] || []).forEach((fn) => { try { fn(payload); } catch (e) { console.error(e); } });
}

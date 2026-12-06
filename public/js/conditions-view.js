/* The CONDITIONS strip on FIELD (one plain line) and the CONDITIONS view it opens:
   today and the next 6 days hour by hour, and the hides that get sun or a shadow edge today. */

import { on, emit } from "./store.js";
import { openSheet, closeSheet } from "./nav.js";
import {
  conditionsLine, daySummary, dayHours, sunDay, hourWords, hhmm, londonParts, addDays, dayName
} from "./conditions.js";
import { getWeather, weatherStatus, refreshWeather } from "./weather.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* section 4 plugs the light tracker in here: returns DOM for today's hide windows */
let hidesToday = null;
export function setHidesTodayRenderer(fn) {
  hidesToday = fn;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function statusLine(status, now) {
  if (!status.fetchedAt) return status.failed ? "Couldn't get the forecast. Sun times only." : "Getting the forecast…";
  const when = londonParts(status.fetchedAt).dateKey === londonParts(now).dateKey
    ? hhmm(status.fetchedAt)
    : dayName(londonParts(status.fetchedAt).dateKey) + " " + hhmm(status.fetchedAt);
  return status.failed ? "Couldn't update. Forecast from " + when + "." : "Forecast updated " + when + ".";
}

export function renderStrip() {
  const btn = document.getElementById("conditions-strip");
  if (!btn) return;
  btn.textContent = conditionsLine(getWeather(), Date.now());
}

function dayHeading(dateKey, i) {
  const [, m, d] = dateKey.split("-").map(Number);
  const label = dayName(dateKey) + " " + d + " " + MONTHS[m - 1];
  return i === 0 ? "TODAY, " + label.toUpperCase() : label.toUpperCase();
}

function renderSheet() {
  const body = document.getElementById("conditions-body");
  const weather = getWeather();
  const now = Date.now();
  body.innerHTML = "";

  const top = el("div", "sheet-section");
  top.appendChild(el("div", "settings-title cond-title", "CONDITIONS"));
  top.appendChild(el("div", "cond-now", conditionsLine(weather, now)));
  const st = el("div", "cond-status", statusLine(weatherStatus(), now));
  top.appendChild(st);
  body.appendChild(top);

  /* hides with the light tracker (section 4) */
  const hides = el("div", "sheet-section cond-hides");
  hides.appendChild(el("div", "family-label", "HIDES TODAY"));
  const content = hidesToday ? hidesToday(weather, now) : null;
  if (content) hides.appendChild(content);
  else hides.appendChild(el("div", "settings-note", "No hide has the light tracker set up. Set one up on a hide's page in DESK > LOCATIONS AND HIDES."));
  body.appendChild(hides);

  /* today and the next 6 days, hour by hour */
  const today = londonParts(now).dateKey;
  for (let i = 0; i < 7; i++) {
    const dateKey = addDays(today, i);
    const sec = el("div", "sheet-section cond-day");
    sec.appendChild(el("div", "family-label", dayHeading(dateKey, i)));
    sec.appendChild(el("div", "cond-day-summary", daySummary(weather, dateKey)));
    const day = sunDay(dateKey);
    const list = el("div", "cond-hours");
    dayHours(weather, dateKey).forEach((c) => {
      /* daylight hours, and the hour either side */
      if (!day.sunrise || c.start < day.sunrise - 3600000 || c.start > day.sunset) return;
      if (i === 0 && c.start + 3600000 <= now) return;
      const row = el("div", "cond-hour");
      row.appendChild(el("span", "cond-hour-time", hhmm(c.start)));
      const words = hourWords(c);
      const w = el("span", "cond-hour-words");
      words.forEach((word) => w.appendChild(el("span", "cond-tag cond-" + word.toLowerCase().replace(/[^a-z]+/g, "-"), word === "?" ? "no forecast" : word)));
      row.appendChild(w);
      list.appendChild(row);
    });
    sec.appendChild(list);
    body.appendChild(sec);
  }

  const credit = el("div", "sheet-section cond-credit");
  credit.textContent = "Weather data by Open-Meteo.com (CC BY 4.0), for Brockley, hour by hour. Sun position from SunCalc, worked out on this phone.";
  body.appendChild(credit);
}

export function openConditions() {
  renderSheet();
  openSheet(document.getElementById("conditions-sheet"));
  emit("conditions-opened");
  refreshWeather(false);
}

export function initConditionsView() {
  document.getElementById("conditions-strip").addEventListener("click", openConditions);
  document.getElementById("conditions-close").addEventListener("click", () => closeSheet(document.getElementById("conditions-sheet")));
  on("weather-changed", () => {
    renderStrip();
    if (document.getElementById("conditions-sheet").classList.contains("active")) renderSheet();
  });
  renderStrip();
  /* the line changes as the day goes on */
  setInterval(renderStrip, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") renderStrip();
  });
}

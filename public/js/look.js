/* LOOK tab. Behaviour carried over from the original app. */

import { KEYS, getObject, setJSON, getRaw, setRaw, on } from "./store.js";
import { SHADE_BY_NAME, SHADE_NAME_REGEX } from "./data.js";
import { drawPair, applyFeedback, findPrompt } from "./engine.js";
import { getPools, getDecks } from "./decks.js";
import { loadSelectedLensIds, activePaces } from "./lenses.js";
import { getLogEntries, saveLogEntries, addLogEntry, entryShadeLabel } from "./log.js";
import { ensureWakeLockForLook, getCurrentView, onViewShown } from "./nav.js";
import { count } from "./usage.js";
import { retire, markNotFit, exclusions } from "./curation.js";
import { tagMap } from "./condition-tags.js";
import { conditionsAt } from "./conditions.js";
import { getWeather } from "./weather.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

let lookBodyEl;
let currentContainerId = null;
let currentAttentionId = null;
const recentContainerIds = [];
const recentAttentionIds = [];
let goToShade = function () {};

/* ---------- scores ---------- */
function loadScores() {
  return getObject(KEYS.scores);
}

/* ---------- weekly GO BACK ---------- */
function loadLastReturnTs() {
  const n = parseInt(getRaw(KEYS.lastReturn), 10);
  return isNaN(n) ? 0 : n;
}

function isWeeklyReturnDue() {
  return (Date.now() - loadLastReturnTs()) >= WEEK_MS;
}

function pickReturnEntry() {
  const logEntries = getLogEntries();
  if (logEntries.length === 0) return null;
  let unreturned = logEntries.filter((e) => !e.returned);
  if (unreturned.length === 0) {
    /* full cycle complete: recycle everything */
    logEntries.forEach((e) => { e.returned = false; });
    saveLogEntries();
    unreturned = logEntries.slice();
  }
  unreturned.sort((a, b) => a.timestamp - b.timestamp);
  return unreturned[0];
}

/* ---------- rendering ---------- */
function renderShadeLinkedText(el, text) {
  el.innerHTML = "";
  let lastIndex = 0;
  let match;
  SHADE_NAME_REGEX.lastIndex = 0;
  while ((match = SHADE_NAME_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      el.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const span = document.createElement("span");
    span.className = "shade-link";
    span.textContent = match[0];
    span.dataset.shade = match[0];
    el.appendChild(span);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    el.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function renderPair(container, attention) {
  goBackShowing = false;
  currentContainerId = container.id;
  currentAttentionId = attention.id;

  lookBodyEl.innerHTML =
    '<div class="look-container-text" id="look-container-text"></div>' +
    '<div class="look-divider"></div>' +
    '<div class="look-attention-text" id="look-attention-text"></div>' +
    '<div class="look-feedback-row">' +
    '<button class="look-feedback-btn" id="feedback-keep-btn">kept it</button>' +
    '<button class="look-feedback-btn" id="feedback-skip-btn">skip</button>' +
    '<button class="look-feedback-btn look-more-btn" id="look-more-btn" aria-label="More" aria-expanded="false">&middot;&middot;&middot;</button>' +
    '</div>' +
    '<div class="look-more" id="look-more" hidden>' +
    '<button class="look-more-item" data-curate="retire-container">retire container</button>' +
    '<button class="look-more-item" data-curate="retire-attention">retire attention</button>' +
    '<button class="look-more-item" data-curate="not-fit">doesn\'t fit</button>' +
    '</div>' +
    '<div class="look-cond-note" id="look-cond-note"></div>' +
    '<div class="look-note" id="look-note"></div>';

  renderShadeLinkedText(document.getElementById("look-container-text"), container.text);
  renderShadeLinkedText(document.getElementById("look-attention-text"), attention.text);
}

function renderNoDecks() {
  currentContainerId = null;
  currentAttentionId = null;
  lookBodyEl.innerHTML = '<div class="look-justwalk-text">No decks switched on. Turn one on in settings.</div>';
}

/* the conditions this hour (from the cached forecast and the sun), for the draw */
export function currentConditions(now) {
  return conditionsAt(getWeather(), now || Date.now());
}

export function renderWheelPair() {
  const pair = drawPair(getPools(), {
    activePaces: activePaces(),
    selectedLensCount: loadSelectedLensIds().length,
    scores: loadScores(),
    exclusions: exclusions(),
    recentC: recentContainerIds,
    recentA: recentAttentionIds,
    conditions: currentConditions(),
    conditionTags: tagMap()
  });
  if (!pair) {
    renderNoDecks();
    return;
  }
  renderPair(pair.container, pair.attention);
  const noteEl = document.getElementById("look-cond-note");
  if (noteEl) noteEl.textContent = pair.note || "";
}

/* Open LOOK on a specific pair (from a notification tap). */
export function showPairByIds(containerId, attentionId) {
  const decks = getDecks();
  const c = findPrompt(decks, containerId);
  const a = findPrompt(decks, attentionId);
  if (!c || !a) return false;
  renderPair(c, a);
  return true;
}

function renderJustWalk() {
  goBackShowing = false;
  currentContainerId = null;
  currentAttentionId = null;
  lookBodyEl.innerHTML = '<div class="look-justwalk-text">No prompt. Just look.</div>';
}

function renderGoBack(entry) {
  currentContainerId = null;
  currentAttentionId = null;

  const label = entryShadeLabel(entry);
  const entryText = label
    ? (entry.note ? label + " — " + entry.note : label)
    : (entry.note || "");

  lookBodyEl.innerHTML =
    '<div class="look-goback-heading">GO BACK.</div>' +
    '<div class="look-goback-entry" id="look-goback-entry"></div>' +
    '<div class="look-goback-tagline">Shoot it differently than last time.</div>';

  document.getElementById("look-goback-entry").textContent = entryText;
  count("goback-shown");
  goBackSeen = false;
  goBackShowing = true;
  if (getCurrentView() === "look") seeGoBack();
}

/* GO BACK opened: FIELD seen while it was showing (once each time) */
let goBackShowing = false, goBackSeen = false;
function seeGoBack() {
  if (!goBackShowing || goBackSeen) return;
  goBackSeen = true;
  count("goback-opened");
}

export function renderLookInitial() {
  if (isWeeklyReturnDue()) {
    const entry = pickReturnEntry();
    if (entry) {
      entry.returned = true;
      saveLogEntries();
      setRaw(KEYS.lastReturn, String(Date.now()));
      renderGoBack(entry);
      return;
    }
  }
  renderWheelPair();
}

function flash(btn) {
  btn.style.color = "#eee";
  setTimeout(() => { btn.style.color = ""; }, 500);
}

/* ---------- "what did you walk past?" ---------- */
function checkWalkedPastBanner(bannerEl) {
  const logEntries = getLogEntries();
  if (logEntries.length === 0) {
    bannerEl.style.display = "none";
    return;
  }
  const mostRecentTs = Math.max.apply(null, logEntries.map((e) => e.timestamp));
  bannerEl.style.display = (Date.now() - mostRecentTs <= SIX_HOURS_MS) ? "" : "none";
}

export function initLook(opts) {
  goToShade = opts.goToShade;
  onViewShown((key) => { if (key === "look") seeGoBack(); });
  lookBodyEl = document.getElementById("look-body");
  const lookViewEl = document.getElementById("view-look");

  document.getElementById("look-next-btn").addEventListener("click", () => {
    renderWheelPair();
    ensureWakeLockForLook();
  });

  document.getElementById("just-walk-btn").addEventListener("click", () => {
    renderJustWalk();
    ensureWakeLockForLook();
  });

  lookBodyEl.addEventListener("click", (e) => {
    const shadeTarget = e.target.closest ? e.target.closest(".shade-link") : null;
    if (shadeTarget) {
      const shade = SHADE_BY_NAME[shadeTarget.dataset.shade];
      if (shade) goToShade(shade.name, shade.hex);
      return;
    }
    if (e.target.id === "look-more-btn") {
      const menu = document.getElementById("look-more");
      menu.hidden = !menu.hidden;
      e.target.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
      return;
    }
    const curate = e.target.dataset ? e.target.dataset.curate : null;
    if (curate && currentContainerId && currentAttentionId) {
      let note = "";
      if (curate === "retire-container") {
        retire(currentContainerId);
        note = "Container retired.";
      } else if (curate === "retire-attention") {
        retire(currentAttentionId);
        note = "Attention retired.";
      } else if (curate === "not-fit") {
        markNotFit(currentContainerId, currentAttentionId);
        note = "That pair won't come up again.";
      }
      renderWheelPair();
      const noteEl = document.getElementById("look-note");
      if (noteEl) noteEl.textContent = note + " Undo in Settings > Decks.";
      return;
    }
    if (e.target.id === "feedback-keep-btn" || e.target.id === "feedback-skip-btn") {
      if (!currentContainerId && !currentAttentionId) return;
      const scores = applyFeedback(loadScores(), [currentContainerId, currentAttentionId], e.target.id === "feedback-keep-btn");
      setJSON(KEYS.scores, scores);
      count(e.target.id === "feedback-keep-btn" ? "keep" : "skip");
      flash(e.target);
    }
  });

  /* swipe up anywhere on the LOOK screen draws a new pair */
  let startX = 0, startY = 0, startT = 0, tracking = false;
  lookViewEl.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    tracking = true;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startT = Date.now();
  }, { passive: true });
  lookViewEl.addEventListener("touchend", (e) => {
    if (!tracking) return;
    tracking = false;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const dt = Date.now() - startT;
    if (dy < -50 && Math.abs(dx) < 60 && dt < 800) {
      renderWheelPair();
      ensureWakeLockForLook();
    }
  }, { passive: true });

  /* walked-past banner */
  const bannerEl = document.getElementById("walked-banner");
  const inputEl = document.getElementById("walked-input");
  document.getElementById("walked-dismiss-btn").addEventListener("click", () => {
    bannerEl.style.display = "none";
  });
  function submitWalkedPast() {
    const val = inputEl.value.trim();
    if (!val) return;
    addLogEntry(null, "[walked past] " + val);
    inputEl.value = "";
    bannerEl.style.display = "none";
  }
  document.getElementById("walked-submit-btn").addEventListener("click", submitWalkedPast);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitWalkedPast();
  });
  checkWalkedPastBanner(bannerEl);

  /* if a deck is switched off while one of its prompts is showing, draw again */
  on("decks-changed", () => {
    if (!currentContainerId) return;
    const pools = getPools();
    const all = pools.containers.concat(pools.lensContainers, pools.attentions);
    const stillOn = (id) => all.some((p) => p.id === id);
    if (!stillOn(currentContainerId) || !stillOn(currentAttentionId)) renderWheelPair();
  });
}

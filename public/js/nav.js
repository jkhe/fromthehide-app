/* Bottom menu (FIELD and DESK), the DESK list, and the screen wake lock (FIELD only).
   Internally FIELD is still the "look" view, so old links and notifications land on it. */

const views = {};
let currentView = "look";
let wakeLock = null;
const viewListeners = [];

/* Screens opened from the DESK list. Each keeps its own markup and behaviour. */
export const DESK_VIEWS = ["colour", "lens", "log", "locations"];
/* DESK items that open a sheet over the DESK list rather than a screen. */
const deskActions = {};

/* settings and review register how they open, so nav.js needs no imports from them */
export function registerDeskAction(key, fn) {
  deskActions[key] = fn;
}

/* called with the view key whenever a screen is shown (used for usage counts) */
export function onViewShown(fn) {
  viewListeners.push(fn);
}

export function openDeskItem(key) {
  if (DESK_VIEWS.indexOf(key) !== -1) {
    switchView(key);
    return;
  }
  if (deskActions[key]) {
    if (currentView !== "desk") switchView("desk");
    deskActions[key]();
    viewListeners.forEach((fn) => fn(key));
  }
}

export function registerViews() {
  ["look", "desk"].concat(DESK_VIEWS).forEach((k) => {
    views[k] = document.getElementById("view-" + k);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });
  document.querySelectorAll(".desk-item").forEach((btn) => {
    btn.addEventListener("click", () => openDeskItem(btn.dataset.desk));
  });
  document.querySelectorAll("[data-desk-back]").forEach((btn) => {
    btn.addEventListener("click", () => switchView("desk"));
  });
  /* Overlays stop above the bottom menu, so the menu always works. */
  const nav = document.querySelector(".bottom-nav");
  const setNavHeight = () => {
    if (nav) document.documentElement.style.setProperty("--nav-h", nav.offsetHeight + "px");
  };
  setNavHeight();
  window.addEventListener("resize", setNavHeight);
  window.addEventListener("orientationchange", setNavHeight);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && currentView === "look") ensureWakeLockForLook();
  });
}

export function getCurrentView() {
  return currentView;
}

/* Close every open overlay through its own close control, so each one tidies up as usual. */
export function closeAllOverlays() {
  document.querySelectorAll(".sheet.active").forEach((sheet) => {
    const btn = sheet.querySelector(".sheet-close");
    if (btn) btn.click();
    sheet.classList.remove("active");
  });
  const lensDone = document.querySelector(".lens-overlay.active #lens-overlay-done-btn");
  if (lensDone) lensDone.click();
  document.querySelectorAll(".swatch-full.active, .lens-overlay.active").forEach((el) => el.classList.remove("active"));
}

/* the bottom-menu item a view belongs to */
export function navGroupFor(key) {
  return key === "look" ? "look" : "desk";
}

export function switchView(key) {
  if (!views[key]) key = "look";
  closeAllOverlays();
  const group = navGroupFor(key);
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === group);
  });
  currentView = key;
  Object.keys(views).forEach((k) => {
    views[k].classList.toggle("active", k === currentView);
  });
  if (currentView === "look") ensureWakeLockForLook();
  else releaseWakeLock();
  viewListeners.forEach((fn) => fn(key));
}

export function ensureWakeLockForLook() {
  if (currentView !== "look") return;
  if (!("wakeLock" in navigator)) return;
  if (wakeLock) return;
  navigator.wakeLock.request("screen").then((lock) => {
    wakeLock = lock;
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  }).catch(() => {});
}

export function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

/* Simple sub-tab switching shared by COLOUR and LOCATIONS. */
export function wireSubnav(selector, dataKey, panes) {
  const btns = document.querySelectorAll(selector);
  function select(key) {
    btns.forEach((b) => b.classList.toggle("active", b.dataset[dataKey] === key));
    Object.keys(panes).forEach((k) => panes[k].classList.toggle("active", k === key));
  }
  btns.forEach((btn) => btn.addEventListener("click", () => select(btn.dataset[dataKey])));
  return select;
}

export function openSheet(el) {
  el.classList.add("active");
}

export function closeSheet(el) {
  el.classList.remove("active");
}

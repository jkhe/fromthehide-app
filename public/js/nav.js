/* Bottom-nav switching and the screen wake lock (LOOK only). */

const views = {};
let currentView = "look";
let wakeLock = null;

export function registerViews() {
  ["look", "colour", "lens", "log", "locations"].forEach((k) => {
    views[k] = document.getElementById("view-" + k);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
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

export function switchView(key) {
  closeAllOverlays();
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === key);
  });
  currentView = key;
  Object.keys(views).forEach((k) => {
    views[k].classList.toggle("active", k === currentView);
  });
  if (currentView === "look") ensureWakeLockForLook();
  else releaseWakeLock();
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

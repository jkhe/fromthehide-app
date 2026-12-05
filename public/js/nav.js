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
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && currentView === "look") ensureWakeLockForLook();
  });
}

export function getCurrentView() {
  return currentView;
}

export function switchView(key) {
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

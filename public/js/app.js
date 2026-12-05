/* from.the.hide: startup. */

import { textToIdMap } from "./engine.js";
import { migrateLocalStorage } from "./migrate.js";
import { loadDecks } from "./decks.js";
import { initLog } from "./log.js";
import { initLook, renderLookInitial, showPairByIds } from "./look.js";
import { initColour, goToShadeInColour } from "./colour.js";
import { initLensTab } from "./lens.js";
import { initLocations } from "./locations.js";
import { initSettings } from "./settings.js";
import { registerViews, switchView, ensureWakeLockForLook } from "./nav.js";

/* Keep in step with CACHE_NAME in sw.js. */
export const APP_VERSION = "22";

function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((already) => {
      if (!already) return navigator.storage.persist();
      return true;
    }).catch(() => {});
  }
}

function pairFromUrl() {
  const params = new URLSearchParams(location.search);
  const c = params.get("c"), a = params.get("a");
  if (!c || !a) return null;
  history.replaceState(null, "", location.pathname);
  return { c: c, a: a };
}

function wireServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const line = document.getElementById("update-line");
  let reloading = false;
  let userAskedToReload = false;

  function showUpdate(worker) {
    line.hidden = false;
    line.onclick = () => {
      userAskedToReload = true;
      line.textContent = "updating…";
      worker.postMessage({ type: "SKIP_WAITING" });
    };
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!userAskedToReload || reloading) return;
    reloading = true;
    location.reload();
  });

  /* a notification tapped while the app is already open */
  navigator.serviceWorker.addEventListener("message", (e) => {
    const msg = e.data || {};
    if (msg.type === "open-pair" && msg.c && msg.a) {
      switchView("look");
      showPairByIds(msg.c, msg.a);
    }
  });

  navigator.serviceWorker.register("sw.js").then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener("statechange", () => {
        if (nw.state === "installed" && navigator.serviceWorker.controller) showUpdate(nw);
      });
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") reg.update().catch(() => {});
    });
  }).catch(() => {});
}

async function start() {
  requestPersistence();
  wireServiceWorker();

  let decks = [];
  try {
    decks = await loadDecks();
  } catch (e) {
    decks = [];
  }

  /* Only migrate once the decks are known: score ids come from them. */
  if (decks.length > 0) {
    try {
      migrateLocalStorage(localStorage, textToIdMap(decks));
    } catch (e) {
      console.error("Migration failed; data left as it was.", e);
    }
  }

  registerViews();
  initLog();
  initLook({ goToShade: (name, hex) => goToShadeInColour(name, hex, switchView) });
  initColour();
  initLensTab();
  initLocations();
  initSettings(APP_VERSION);

  const pair = pairFromUrl();
  if (!(pair && showPairByIds(pair.c, pair.a))) {
    if (decks.length === 0) {
      document.getElementById("look-body").innerHTML =
        '<div class="look-justwalk-text">The prompts didn\'t load. Open the app once with a connection.</div>';
    } else {
      renderLookInitial();
    }
  }
  ensureWakeLockForLook();
}

start();

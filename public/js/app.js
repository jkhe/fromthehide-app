/* from.the.hide: startup. */

import { textToIdMap } from "./engine.js";
import { migrateLocalStorage } from "./migrate.js";
import { loadDecks } from "./decks.js";
import { initLog } from "./log.js";
import { initLook, renderLookInitial, showPairByIds } from "./look.js";
import { initColour, goToShadeInColour, openPairingByNames } from "./colour.js";
import { initLensTab } from "./lens.js";
import { initLocations } from "./locations.js";
import { initSettings } from "./settings.js";
import { loadReview } from "./review.js";
import { registerViews, switchView, ensureWakeLockForLook } from "./nav.js";
import { initWeather } from "./weather.js";
import { initConditionsView } from "./conditions-view.js";
import { loadConditionSuggestions } from "./condition-tags.js";

/* Keep in step with CACHE_NAME in sw.js. */
export const APP_VERSION = "33";

function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((already) => {
      if (!already) return navigator.storage.persist();
      return true;
    }).catch(() => {});
  }
}

/* A notification opens the app on /?c=&a= (prompt pair) or /?pa=&pb= (colour pairing). */
function linkFromUrl() {
  const params = new URLSearchParams(location.search);
  const c = params.get("c"), a = params.get("a");
  const pa = params.get("pa"), pb = params.get("pb");
  if (!(c && a) && !(pa && pb)) return null;
  history.replaceState(null, "", location.pathname);
  return c && a ? { c: c, a: a } : { pa: pa, pb: pb };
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
    if (msg.type === "open-colour" && msg.pa && msg.pb) {
      openPairingByNames(msg.pa, msg.pb, switchView);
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

  await Promise.all([loadReview(), loadConditionSuggestions()]);

  /* Only migrate once the decks are known: score ids come from them. */
  if (decks.length > 0) {
    try {
      migrateLocalStorage(localStorage, textToIdMap(decks));
    } catch (e) {
      console.error("Migration failed; data left as it was.", e);
    }
  }

  registerViews();
  initConditionsView();
  initWeather();
  initLog();
  initLook({ goToShade: (name, hex) => goToShadeInColour(name, hex, switchView) });
  initColour();
  initLensTab();
  initLocations();
  initSettings(APP_VERSION);

  const link = linkFromUrl();
  const shownPair = !!(link && link.c && showPairByIds(link.c, link.a));
  if (!shownPair) {
    if (decks.length === 0) {
      document.getElementById("look-body").innerHTML =
        '<div class="look-justwalk-text">The prompts didn\'t load. Open the app once with a connection.</div>';
    } else {
      renderLookInitial();
    }
  }
  if (link && link.pa) openPairingByNames(link.pa, link.pb, switchView);
  ensureWakeLockForLook();
}

start();

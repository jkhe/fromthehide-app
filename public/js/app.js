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
import { initLightTracker, openHideLight } from "./light-tracker.js";
import { initUsage, count } from "./usage.js";
import { onViewShown, getCurrentView } from "./nav.js";
import { on } from "./store.js";

/* Keep in step with CACHE_NAME in sw.js. */
export const APP_VERSION = "36";

function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then((already) => {
      if (!already) return navigator.storage.persist();
      return true;
    }).catch(() => {});
  }
}

/* A notification opens the app on /?c=&a= (prompt pair, on FIELD), /?pa=&pb= (colour
   pairing) or /?light=<hide id> (a hide's light tracker); &n=<kind> says which kind was tapped. */
function linkFromUrl() {
  const params = new URLSearchParams(location.search);
  const c = params.get("c"), a = params.get("a");
  const pa = params.get("pa"), pb = params.get("pb");
  const light = params.get("light");
  const kind = params.get("n");
  if (kind) count("notif:" + kind);
  if (kind && !(c && a) && !(pa && pb) && !light) history.replaceState(null, "", location.pathname);
  if (!(c && a) && !(pa && pb) && !light) return null;
  history.replaceState(null, "", location.pathname);
  if (c && a) return { c: c, a: a };
  if (pa && pb) return { pa: pa, pb: pb };
  return { light: light };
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
    if (msg.type === "notification-tap" && msg.kind) count("notif:" + msg.kind);
    if (msg.type === "open-pair" && msg.c && msg.a) {
      switchView("look");
      showPairByIds(msg.c, msg.a);
    }
    if (msg.type === "open-colour" && msg.pa && msg.pb) {
      openPairingByNames(msg.pa, msg.pb, switchView);
    }
    if (msg.type === "open-light" && msg.light) {
      switchView("locations");
      openHideLight(msg.light);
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
  /* usage counts (this phone only) */
  initUsage();
  onViewShown((key) => count("screen:" + (key === "look" ? "field" : key)));
  on("conditions-opened", () => count("conditions"));
  on("light-correction", () => count("light-correction"));
  initConditionsView();
  initWeather();
  initLog();
  initLook({ goToShade: (name, hex) => goToShadeInColour(name, hex, switchView) });
  initColour();
  initLensTab();
  initLightTracker();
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
  if (link && link.light) {
    switchView("locations");
    openHideLight(link.light);
  }
  if (getCurrentView() === "look") count("screen:field");
  ensureWakeLockForLook();
}

start();

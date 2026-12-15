# from.the.hide

A personal photography practice tool for a street and colour photographer.
It's a Progressive Web App used from the iPhone Home Screen. Everything
except notifications works fully offline once it has loaded once.

Live: **https://app.fromthehide.uk** (Cloudflare Workers).
The old address, https://cute-kheer-31fd7a.netlify.app, now serves only the
final version of the original app, with an EXPORT BACKUP button and a link here.

## Structure

```
public/                  the app (served as static files)
  index.html             markup only
  css/app.css            all styles
  js/                    plain ES modules, no framework, no build step
    app.js               startup: storage.persist(), decks, migration, views, service worker
    migrate.js           versioned migration of fth- data (fth-schema-version)
    store.js             localStorage helpers, dates, tiny event bus
    engine.js            prompt engine (pure; also used by the server)
    decks.js             loads decks/*.json, enabled-deck setting
    nav.js               bottom menu (FIELD, DESK), the DESK list, wake lock on FIELD
    look.js              FIELD (the old LOOK screen; still view-look inside)
    colour.js            COLOUR: SHADES, PAIRINGS, STREET, pairing study view
    colour-math.js       temperature/brightness statements, CIELAB, push/pull wording
    lens.js, lenses.js   LENS tab and lens records
    log.js               LOG and field-log data
    locations.js         LOCATIONS: LOCAL / MINE / OCCASIONAL, sessions, HIDES, positions
    photos.js            photo store (IndexedDB), distances, Apple Maps links, session length
    photo-import.js      IMPORT PHONE PHOTOS: one suggestion per photo, each confirmed
    vendor/exif-lite.js  small EXIF reader (JPEG and HEIC: GPS, date, orientation)
    vendor/suncalc.js    SunCalc 2.1.4 (BSD-2), unchanged: sun position, sunrise, sunset, offline
    conditions.js        CONDITIONS (LIGHT, WET, MIST) hour by hour and in plain words (shared with the server)
    weather.js           the Open-Meteo forecast on the phone: fetch, cache, status
    conditions-view.js   the CONDITIONS strip on FIELD and the hour-by-hour view
    settings.js          SETTINGS: lenses, decks, notifications, backup
    backup.js            export / import (merge or replace)
    push.js              Web Push, client side
    notify-settings.js   notification defaults and summary (shared with the server)
    curation.js          RETIRE and DOESN'T FIT (stored by prompt id)
    review.js            REVIEW of flagged prompts, COPY DECISIONS
    condition-tags.js    condition tags: suggestions, your choices (REVIEW > CONDITION TAGS), sync
    data.js              shades, location lists, seed lenses and hides
  decks/index.json       which decks exist
  decks/core.json        every original prompt, verbatim, with stable ids
  decks/review.json      the flags from PROMPT_REVIEW.md, as data (built by scripts/build-review.mjs)
  decks/weather.json     the Weather deck: empty until you write its prompts
  decks/core-conditions.json  SUGGESTED condition tags for Core prompts (built by scripts/build-conditions.mjs)
  sw.js                  service worker: precache, update line, push display
  manifest.json, icons/, _headers
worker/                  the server (Cloudflare Worker)
  index.js               /api/* endpoints + cron for the weekly reminder
  webpush.js             VAPID + RFC 8291 encryption using WebCrypto only
wrangler.jsonc           Cloudflare config (assets, KV, cron, custom domain)
legacy/                  the original single-file app (served by Netlify)
netlify.toml             tells Netlify to publish legacy/
tests/                   unit, server and browser tests
PROMPT_REVIEW.md         flagged prompts (prompts themselves unchanged)
scripts/build-review.mjs turns PROMPT_REVIEW.md into public/decks/review.json
scripts/build-conditions.mjs suggests condition tags from Core's wording (public/decks/core-conditions.json)
```

## Stored data

Everything lives in `localStorage` under `fth-` keys, versioned by
`fth-schema-version` (currently `5`). On load, `migrate.js` upgrades older
data in place. Before the first migration it saves an untouched copy of every
`fth-` key in `fth-pre-v1-snapshot`; version 2 (Sigma 45mm removed) copies the
two lens keys to `fth-pre-v2-snapshot` first; version 3 (notification days and
windows) copies `fth-push` to `fth-pre-v3-snapshot` first; version 4 (every hide
gets a stable id, so photos can be linked to it) copies `fth-hides` to
`fth-pre-v4-snapshot` first; version 5 (the Weather deck switched on) copies
`fth-decks-enabled` to `fth-pre-v5-snapshot` first. Import does the same in `fth-pre-import-snapshot`.

| Key | Contents |
|---|---|
| `fth-prompt-scores` | `{ promptId: score }` (kept it +1, skip -0.5, floor -2) |
| `fth-prompt-scores-unmatched` | old text-keyed scores whose prompt is in no deck |
| `fth-fieldlog` | `[{ shade, shade2?, note, timestamp, returned }]` |
| `fth-last-return` | time of the last weekly GO BACK |
| `fth-lenses` | `[{ id, name, focal, focus: "AF"/"MF", pace: "reactive"/"slow", desc }]` |
| `fth-lenses-today` | lens ids out today (missing = all) |
| `fth-session-count`, `fth-last-opened-date` | "Nth time out" |
| `fth-locations-removed` | ids unticked from the list |
| `fth-locations-custom` | `[{ id, name, section }]` (MINE) |
| `fth-location-sessions` | `{ locationId: [{ id, date, minutes, notes, instinctive, considered, createdAt }] }` |
| `fth-hides` | `[{ id, name, note, timestamp, locationId?, lat?, lon?, light? }]` (`light`: the light tracker, see below) |
| `fth-location-geo` | `{ locationId: { lat, lon, at } }` optional positions of locations |
| `fth-decks-enabled` | deck ids switched on |
| `fth-prompts-retired` | `[{ id, at }]` prompts never drawn again (LOOK > ··· > RETIRE) |
| `fth-pairs-notfit` | `[{ c, a, at }]` container + attention pairs never drawn together (DOESN'T FIT) |
| `fth-review` | `{ decisions: { id: { d: "keep"/"retire", at } }, later: [id] }` prompt REVIEW |
| `fth-condition-tags` | `{ decisions: { id: { tags: ["NEEDS SUN", …], at } }, later: [id] }` your condition tags (`[]` = ANY) |
| `fth-push`, `fth-last-backup` | this device only; never taken from a backup |
| `fth-weather` | cached forecast `{ fetchedAt, time: [ms], cloud_cover, direct_radiation, … }`; not in backups |
| `fth-buildings` | `{ hideId: { fetchedAt, lat, lon, buildings: [{ h, src, pts }], counts } }` OpenStreetMap outlines per set-up hide; not in backups |
| `fth-usage` | `{ start: "YYYY-MM-DD", days: { "YYYY-MM-DD": { key: n } } }` usage counts, this phone only; in EXPORT (a merge keeps this phone's) |

**Backups.** Settings > Backup > EXPORT writes `from-the-hide-backup-YYYY-MM-DD.json`
(the share sheet on iPhone): `{ app, format, exportedAt, schemaVersion, data: { key: rawString } }`.
IMPORT shows counts, then asks MERGE or REPLACE. Old-app backups are migrated as they come in.
Photo thumbnails are not in the backup file (see below); positions and hide ids are.

**Photos.** LOCATIONS > HIDES > IMPORT PHONE PHOTOS opens the photo library
(`<input type=file accept="image/*" multiple>`, no `capture`). iOS strips the
location unless you tap Options in the picker and switch Location on. The app
reads GPS and DateTimeOriginal with `vendor/exif-lite.js` (written for this app,
no network), makes a JPEG thumbnail about 400px on the long edge, and keeps
only that, in IndexedDB database `fth-photos`, store `photos`
(`{ id, placeKey: "hide:<id>" | "loc:<id>", thumbData, thumbType, width, height,
lat, lon, hasGps, takenMs, dateKey, minutes, fileName, importedAt }`). Nothing is
uploaded. Each photo gets a suggestion that waits for a tap: within
`MATCH_RADIUS_M` (50m, in `photos.js`) of a hide or location with a position,
ATTACH HERE; otherwise CREATE HIDE (named by you) with its position; no GPS,
said plainly, and attach it by hand. Photos attached to one location on one day
suggest that day's session length (first to last photo, nearest 5 minutes). A
duration you typed is never changed. "open in Maps" links go to
`maps.apple.com`; there are no map tiles or map services in the app.

## Deck format

`public/decks/<id>.json`:

```json
{
  "id": "core",
  "title": "Core",
  "essay": "",
  "containers":     [{ "id": "core-c001", "text": "…", "pace": "any|reactive|slow", "axis": "veil" }],
  "attentions":     [{ "id": "core-a001", "text": "…", "axis": "veil" }],
  "lensContainers": [{ "id": "core-l01", "text": "…" }]
}
```

- `conditions` (optional, any prompt): the conditions it is for, e.g.
  `{ "id": "weather-c001", "text": "…", "pace": "any", "axis": "veil", "conditions": ["WET"] }`.
  Tags: `NEEDS SUN`, `NEEDS DARK`, `LOW SUN`, `WET`, `MIST`. Leave it out (or `[]`) for ANY.
  Core has no `conditions` fields: its tags are suggested in `decks/core-conditions.json`
  and chosen on the phone. A deck's own field beats a suggestion; your choice in
  REVIEW > CONDITION TAGS beats both.

- Ids are permanent: scores are stored against them. Never reuse or renumber
  an id; add new ones at the end.
- An attention is drawn from the same `axis` as its container.
- `pace`: `any` always; `reactive`/`slow` only when a lens with that pace is out today.
- Lens containers join the pool when two or more lenses are out.
- RETIRED prompts and DOESN'T FIT pairs are left out of LOOK and of notifications
  (the phone sends its lists to the server with its settings). Deck files are
  never edited. If a container has no fitting attention left, the engine falls
  back to another axis, then to a same-axis pair marked DOESN'T FIT, then to any
  attention, so it never runs out.
- To add a deck: add the file, list it in `decks/index.json`, and add it to
  `ASSETS` in `sw.js` so it works offline.

## Conditions

FIELD starts with one plain line, e.g. "Rain until 13:00, then broken sun on wet
ground. Low sun from 14:40. Sunset 15:53." Tapping it opens today and the next 6
days hour by hour.

- **Sun**: `vendor/suncalc.js`, worked out on the phone, so it works offline.
  Checked against timeanddate.com for London within 2 minutes, both sides of the
  clock changes (`tests/conditions.test.mjs`).
- **Weather**: Open-Meteo's hourly forecast for one point (`WEATHER_POINT`, Brockley),
  yesterday to 6 days ahead, no API key. Fetched on opening the app when the cache is
  over an hour old, kept in `fth-weather`, used from the cache when it can't update
  (the view says when it was last updated). Open-Meteo's free API is for
  non-commercial use (no ads, no subscriptions), up to 10,000 calls a day, data under
  CC BY 4.0: the credit is at the foot of the CONDITIONS view.
- Each hour gets CONDITIONS in three parts. Thresholds are named constants at the top
  of `public/js/conditions.js`:

| | | constant |
|---|---|---|
| LIGHT: DARK | sun below -0.833 degrees (sunrise/sunset) | `SUN_UP_DEG` |
| LIGHT | the duller of two readings: direct sun and cloud cover | |
| direct sun | Open-Meteo `direct_radiation` for the hour against a clear sky with the sun at the same height: half or more SUN, a quarter to a half BROKEN, under a quarter FLAT | `SUN_MIN_BEAM`, `BROKEN_MIN_BEAM` |
| cloud cover | up to 30% SUN, up to 75% BROKEN, over 75% FLAT | `CLEAR_CLOUD_PCT`, `BROKEN_CLOUD_PCT` |
| near the horizon | when the sun stays under 6 degrees all hour, the clear-sky figure is too small to compare with, so LIGHT comes from cloud cover alone | `BEAM_RELIABLE_ALT_DEG` |
| LOW SUN | sun up and at or below 12 degrees | `LOW_SUN_DEG` |
| WET: RAIN | 0.2 mm or more in the hour, or a rain, drizzle, shower, snow or thunder code | `RAIN_MIN_MM`, `PRECIP_CODES` |
| WET: JUST RAINED | dry now, rain in the previous 2 hours | `JUST_RAINED_HOURS` |
| MIST | visibility under 2,000 m, or fog codes 45/48 | `MIST_VISIBILITY_M`, `FOG_CODES` |

  Open-Meteo's sums (direct sun, rain) cover the hour before their timestamp, so the hour
  13:00-14:00 reads the 14:00 row; cloud cover and visibility are read at 13:00.
  Without a forecast, DARK and LOW SUN still come from the sun.

## Prompts that follow the conditions

The draw on FIELD (and in notifications) uses the conditions of this hour
(`conditionsAt`: the cached forecast, with DARK and LOW SUN from the sun at this
minute). Rules in `judgeConditions` in `public/js/engine.js`:

- FLAT: NEEDS SUN and LOW SUN prompts are left out.
- SUN or BROKEN: everything, NEEDS SUN weighted x2 (`SUN_WEIGHT`). LOW SUN prompts
  only while the sun is low (x2, `LOW_SUN_WEIGHT`).
- DARK: NEEDS DARK weighted x3 (`DARK_WEIGHT`); ANY still drawn; no sun prompts.
  NEEDS DARK prompts are only drawn after dark.
- RAIN or JUST RAINED: WET prompts x3 (`WET_WEIGHT`). MIST: MIST prompts x3
  (`MIST_WEIGHT`). WET and MIST prompts are only ever drawn in those conditions.
- No forecast: drawn as before (NEEDS SUN included, no extra weight), never a WET or
  MIST prompt; DARK and LOW SUN still apply because they come from the sun.
- Several tags on one prompt must all be met; their weights multiply with the
  kept it / skip weight. Pace, scores, cooldown, RETIRED and DOESN'T FIT are unchanged.
- If the light rules ever left nothing to draw they are relaxed; WET and MIST never are.
- A small line under the prompt says when the conditions changed the draw, e.g.
  "Raining: wet prompts first." or "Flat light: sun prompts left out."

Suggested tags (`node scripts/build-conditions.mjs`) come from words such as shadow,
sun, silhouette, into the light (NEEDS SUN), night, only light source, still lit when
everything else has gone (NEEDS DARK), gives up for the day, leftover light (LOW SUN).
12 Core prompts get a suggestion; none is WET or MIST. REVIEW > CONDITION TAGS goes
through every prompt, suggested ones first, with SAVE, ANY and LATER; COPY DECISIONS
includes the choices.

## Light tracker

For a few hides: when direct sun, or a shadow edge, falls on the thing you watch.
DESK > LOCATIONS AND HIDES > a hide's light line opens its page.

- **Setting up**: the hide's POSITION (USE MY LOCATION, FROM A PHOTO with GPS, or
  typed) and its TARGET: what you watch, its direction from you (a dial, or AIM:
  hold the phone flat and point its top at it, using the compass), its distance and
  width, WALL or GROUND, and which way a wall faces (FACING ME, or ANOTHER WAY with
  its own dial). Stored on the hide in `fth-hides` as
  `light: { target: { label, bearing, distance, kind, facing, width }, obs: [{ at, sun }] }`.
- **Three layers** (`public/js/light-geom.js`, shared with the server; constants at the top):
  1. *Sun and surface* (always, offline): can the sun reach the face at all, and is
     it raking (within 25 degrees of the surface, `RAKING_DEG`)?
  2. *Buildings*: OpenStreetMap outlines within 200 m (`BUILDING_RADIUS_M`), fetched
     once per hide from Overpass (`public/js/buildings.js`, `overpass.private.coffee`
     first, then `overpass-api.de`) and kept in `fth-buildings` (not exported or
     backed up: it can be fetched again). Height from `height`, else `building:levels`
     x 3 m, else 9 m; the hide page says how many buildings had no height. Every 5
     minutes from sunrise to sunset, the sun's ray from 12 points along the target
     (`TARGET_POINTS`) and from where you stand is checked against every building
     that could block it. Approximate.
  3. *What you saw*: SUN ON IT NOW / NO SUN ON IT NOW, kept with the time. Where the
     prediction was wrong, the buildings in that direction of the sun (10-degree
     slices, `BUCKET_DEG`) are raised or lowered just enough to agree, by 0.5 m
     more (`CORRECTION_MARGIN_M`); with no building that way, a skyline height for
     that slice is used instead. Sun seen on a face the sun can't reach is not used
     (check the target's direction).
- **Windows**: sun on the target is at least half its points lit
  (`SUN_ON_MIN_SHARE`); a shadow edge is lit and shaded points with the change in
  the middle half of the target (`EDGE_END_SHARE`). Shorter than 10 minutes is left
  out. Each says whether you are in sun, and "would be lit, but forecast overcast"
  when every forecast hour it touches is FLAT.
- The page shows TODAY (a strip and lines) and the NEXT 7 DAYS; CONDITIONS > HIDES
  TODAY lists every set-up hide.
- **What the server gets**: for up to 5 set-up hides, the position, the target,
  your observations and the windows worked out on the phone for today and the next
  7 days (resent when they change, and at least every 6 hours when the app is
  opened). Never the hide's name, notes, photos or log. Settings says so.

## Usage counts

Counted on the phone only (`public/js/usage.js`), per London day, never sent to
the server: opens of each FIELD and DESK screen (SETTINGS and REVIEW included),
KEPT IT and SKIP, GO BACK shown and "opened" (FIELD seen while it was showing:
GO BACK has nothing to tap), CONDITIONS opened, notification taps by kind (the
service worker adds `n=<kind>` to the link, or tells an open app), hide light
corrections, LOG entries added, location sessions added (by hand or from
photos) and photos imported. Settings > USAGE lists the last 4 weeks and since
the start, with the start date; after 4 weeks of counting it also lists what
wasn't used in the last 4 weeks. RESET COUNTS asks first, then starts again from
today.

## Prompt review and decisions

- PROMPT_REVIEW.md is the source. After editing it, run
  `node scripts/build-review.mjs` (a test fails if review.json is out of date).
- Settings > Decks > REVIEW shows one flagged prompt at a time with KEEP,
  RETIRE and LATER. COPY DECISIONS copies, as JSON, every retired prompt,
  every DOESN'T FIT pair and every review decision, with the prompt texts.
  Paste that into a Claude Code session to apply it to the deck files.

## Releasing a change

1. Bump `CACHE_NAME` in `public/sw.js` **and** `APP_VERSION` in `public/js/app.js`
   (e.g. v22 to v23). Otherwise the phone keeps the cached version.
2. If you added a file under `public/`, add it to `ASSETS` in `sw.js`.
3. Push to `main`. Cloudflare builds and deploys automatically. The phone
   shows "update available, tap to reload" next time the app is opened.

Netlify only builds when `legacy/` changes (the `ignore` rule in
`netlify.toml`), so ordinary pushes cost no Netlify credits.

## Notifications (Web Push)

- Settings > Notifications > ENABLE (iPhone: only works from the Home Screen app).
- The phone's subscription and its notification settings are stored in Cloudflare KV.
- A Cron Trigger runs every 5 minutes. The worker works out London local time
  itself, so BST and GMT are both right.
- **Through the day** (on by default): 1-3 a day at random times on the days
  switched on (all seven by default), inside that day's window: WEEKDAYS
  (default 16:30-19:00) or WEEKENDS (default 09:00-18:00). HOLIDAY mode, with
  a from and until date, turns every day on and gives it weekend hours. Times
  are at least an hour apart where the window allows (closer in a short
  window). They are planned the first time the cron sees a new London day; a
  time missed by over an hour (phone off, push service down) is skipped.
  Each one is, at random, either
  - a prompt pair: one axis-matched CONTAINER + ATTENTION from the decks that
    are switched on; tapping it opens LOOK on that pair (`/?c=<containerId>&a=<attentionId>`), or
  - a colour pairing: two random shades with their temperature and brightness
    statements; tapping it opens the pairing view (`/?pa=<shade>&pb=<shade>`).
  Either kind can be switched off. The defaults live in
  `public/js/notify-settings.js`, shared by the app and the server.
- **Every notification starts with the conditions line** FIELD shows
  (`conditionsLine` in `public/js/conditions.js`, shared), as its title. Prompt
  pairs are drawn with the same condition rules as FIELD for the conditions at
  that moment, using your CONDITION TAGS choices (synced), a deck's own
  `conditions` field and `core-conditions.json`. If the rules leave nothing to
  draw, the pair is drawn without them.
- **DAY AHEAD** (replaces the weekly reminder; on by default, Saturday and
  Sunday 08:30, any days and time): the day in one or two sentences
  (`daySummary`) as the title, and a pair drawn for the day's main conditions
  (`mainConditions`). Due from the chosen time for an hour, once a day. Not
  counted in the daily maximum. A phone that had the weekly reminder at its
  default gets Saturday and Sunday; a day or time you had chosen is kept
  (`dayAheadFromWeekly` in `public/js/notify-settings.js`; `fth-push` itself
  isn't rewritten).
- **CONDITIONS CHANGE** (its own switch, on by default): in daylight and inside
  the day's window, when (1) rain is forecast to stop within the hour with SUN or
  BROKEN after ("Rain stopping about 14:00, sun after. Wet ground until about
  16:00."), (2) MIST now or within the hour ("Mist from about 10:00, clearing
  about 11:00."), or (3) the first SUN or BROKEN hour comes after at least two
  FLAT daylight hours (`CHANGE_FLAT_HOURS`; "Sun from about 13:00 after a grey
  morning."). Each once a day, at most 2 a day (`CHANGE_MAX_PER_DAY`), counted in
  the daily maximum. The change is the title and the conditions line the body.
  Rules: `conditionChanges` in `public/js/conditions.js`.
- **LIGHT WINDOW** (its own switch, on by default; needs a set-up hide): "Shadow
  edge on the Krust wall 14:20-14:50." or "Sun on the Krust wall 14:20-15:40.",
  sent within the hour before the window starts (`LIGHT_LEAD_MIN`) when the
  forecast for that hour is SUN or BROKEN. Shadow edges first, at most one per hide
  a day, only inside the day's window, and counting towards the day's maximum
  (`worker/light.js`). If the phone's windows don't cover today (the app not opened
  for a week), the server works out sun-and-surface windows from the same position,
  target and observations. Tapping it opens the hide's page (`/?light=<hideId>`).
  TEST LIGHT WINDOW sends the next window.
- The server keeps the same hourly Open-Meteo forecast in KV (`weather` key),
  fetched at most once an hour, only when a notification is due or could be
  (`worker/server-weather.js`); every 15 minutes while it fails, and a forecast
  up to 12 hours old is used meanwhile. With none, the title says "No forecast."
  and the sun times, as FIELD does.
- SEND TEST sends one of the random kinds straight away.
- Order each cron run: DAY AHEAD, LIGHT WINDOW, CONDITIONS CHANGE, then the
  random ones, which stop for the day once the daily maximum is reached.
- iPhone notifications are text only: a colour pairing shows the shade names,
  and the colours themselves appear when you tap it.
- Expired subscriptions (404/410 from the push service) are deleted.
- To add a notification type, add an entry to `NOTIFICATION_TYPES` in
  `worker/index.js` with `isDue()`, `build()` and `markSent()` (and `prepare()`
  for per-day state).

### Environment

Set these as **secrets** on the Worker (Cloudflare dashboard > Workers & Pages >
fromthehide-app > Settings > Variables and Secrets). Never commit them.

| Name | What |
|---|---|
| `VAPID_PUBLIC_KEY` | base64url, 65-byte uncompressed P-256 public key |
| `VAPID_PRIVATE_KEY` | base64url, 32-byte private key |
| `VAPID_SUBJECT` | (plain var in `wrangler.jsonc`) contact URL sent to push services |

Generate a new pair with:

```bash
node -e 'const c=require("crypto");const {privateKey}=c.generateKeyPairSync("ec",{namedCurve:"P-256"});const j=privateKey.export({format:"jwk"});console.log("VAPID_PUBLIC_KEY="+Buffer.concat([Buffer.from([4]),Buffer.from(j.x,"base64url"),Buffer.from(j.y,"base64url")]).toString("base64url"));console.log("VAPID_PRIVATE_KEY="+j.d)'
```

Changing the keys means every phone has to turn notifications off and on again.

Bindings: `ASSETS` (static files) and `FTH_KV` (created on the first deploy,
id pinned in `wrangler.jsonc`). Everything fits the Workers Free plan: 10 ms CPU per request
or cron run, 5 cron triggers per account, and KV free limits.

## Tests

```bash
node --test tests/*.test.mjs
```

This covers the migration (on fake real-shaped data from the old app), the
engine, backup merge and replace, colour maths, push encryption (checked by an
independent decryptor), VAPID, London time and the cron, and the EXIF reader
(JPEG both byte orders, HEIF, a real HEIC from macOS in `tests/fixtures/`).

The working copy lives at `~/Code/fromthehide-app` (not in Google Drive: Drive
sync and git don't mix). The browser tests need Playwright, installed once
outside the repo in `~/Code/test-tools` (`npm i playwright` there, then
`npx playwright install webkit chromium`). They use iPhone-sized viewports:

Or run everything with `sh tests/run-all.sh`.

```bash
python3 -m http.server 8731 --directory public &
python3 -m http.server 8732 --directory legacy &
export PW_FROM=~/Code/test-tools/
node tests/e2e.mjs http://127.0.0.1:8731 webkit
node tests/e2e.mjs http://127.0.0.1:8731 chromium
node tests/e2e-sw.mjs
node tests/e2e-mobile.mjs http://127.0.0.1:8731
node tests/e2e-features.mjs http://127.0.0.1:8731
node tests/e2e-legacy.mjs http://127.0.0.1:8732 http://127.0.0.1:8731
```

Local server with the Worker: `npx wrangler dev`. Put the keys in a
`.dev.vars` file, which is git-ignored.

## Install on iPhone

Open https://app.fromthehide.uk in Safari, then Share > Add to Home Screen,
and open it from the Home Screen icon.

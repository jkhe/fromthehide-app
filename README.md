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
    settings.js          SETTINGS: lenses, decks, notifications, backup
    backup.js            export / import (merge or replace)
    push.js              Web Push, client side
    notify-settings.js   notification defaults and summary (shared with the server)
    curation.js          RETIRE and DOESN'T FIT (stored by prompt id)
    review.js            REVIEW of flagged prompts, COPY DECISIONS
    data.js              shades, location lists, seed lenses and hides
  decks/index.json       which decks exist
  decks/core.json        every original prompt, verbatim, with stable ids
  decks/review.json      the flags from PROMPT_REVIEW.md, as data (built by scripts/build-review.mjs)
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
```

## Stored data

Everything lives in `localStorage` under `fth-` keys, versioned by
`fth-schema-version` (currently `4`). On load, `migrate.js` upgrades older
data in place. Before the first migration it saves an untouched copy of every
`fth-` key in `fth-pre-v1-snapshot`; version 2 (Sigma 45mm removed) copies the
two lens keys to `fth-pre-v2-snapshot` first; version 3 (notification days and
windows) copies `fth-push` to `fth-pre-v3-snapshot` first; version 4 (every hide
gets a stable id, so photos can be linked to it) copies `fth-hides` to
`fth-pre-v4-snapshot` first. Import does the same in `fth-pre-import-snapshot`.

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
| `fth-hides` | `[{ id, name, note, timestamp, locationId?, lat?, lon? }]` |
| `fth-location-geo` | `{ locationId: { lat, lon, at } }` optional positions of locations |
| `fth-decks-enabled` | deck ids switched on |
| `fth-prompts-retired` | `[{ id, at }]` prompts never drawn again (LOOK > ··· > RETIRE) |
| `fth-pairs-notfit` | `[{ c, a, at }]` container + attention pairs never drawn together (DOESN'T FIT) |
| `fth-review` | `{ decisions: { id: { d: "keep"/"retire", at } }, later: [id] }` prompt REVIEW |
| `fth-push`, `fth-last-backup` | this device only; never taken from a backup |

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
- **Weekly** (on by default, Saturday 08:30): a prompt pair. Due from the chosen
  time for an hour, sent once that day.
- SEND TEST sends one of the random kinds straight away.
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

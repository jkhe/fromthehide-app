# from.the.hide: current state of the app

Last updated: 6 December 2026 (version 36).
For the photography project chats on claude.ai, which can't see the Claude Code
sessions where the app is built. Upload this file to the project's knowledge
again whenever it changes.

## What it is

A personal practice tool for street and colour photography, used as an app
from the iPhone Home Screen. Live at https://app.fromthehide.uk. Everything
works offline except notifications, fresh weather and fetching building
outlines; without a connection the app uses the last forecast it has, and
the sun times are always worked out on the phone.

The old address (cute-kheer-31fd7a.netlify.app) only shows the old app with an
EXPORT BACKUP button and a link to the new one.

## Screens

The bottom menu has two items, FIELD and DESK. There is no settings gear any
more.

- **FIELD** (was LOOK): what you use outside.
  - At the top, one plain conditions line, e.g. "Rain until 13:00, then
    broken sun on wet ground. Low sun from 14:40. Sunset 15:53." Tapping it
    opens CONDITIONS: today and the next 6 days hour by hour, and HIDES TODAY
    (light windows for set-up hides).
  - Under it, the lenses out today in one short line.
  - Draws one CONTAINER (where or what to look at) and one ATTENTION (what to
    notice) from the prompt decks, suited to the conditions (see Conditions).
    A small line says when the conditions changed the draw. Swipe up for a new
    pair. The screen stays awake on FIELD.
  - KEPT IT makes a prompt come up more often; SKIP makes it come up less.
  - A quiet "···" control holds three more actions:
    - RETIRE CONTAINER: that container is never drawn again.
    - RETIRE ATTENTION: that attention is never drawn again.
    - DOESN'T FIT: those two are never drawn together.
  - Each of these draws a new pair at once and can be undone in Settings > Decks.
  - JUST WALK shows no prompt.
  - Shade names in prompts link to that colour.
- **DESK**: a list with COLOUR, LOG, LOCATIONS AND HIDES, LENSES, REVIEW and
  SETTINGS. Each screen has "< DESK" to go back.
- **COLOUR**:
  - SHADES: 112 shades in families, including Grey.
  - PAIRINGS: logged two-shade pairs.
  - STREET: pairs logged with their place and note.
  - The pairing view has four modes: PUSH / PULL (which colour advances),
    SHIMMER (lightness difference, with a slider and a flag when the edge may
    shimmer), SURROUND and PROPORTION. It also has SWAP and GREY (see the pair
    in greyscale).
  - Tapping a colour opens it full screen. Tap again or use the bottom menu to
    close it.
- **LENSES**: choose which lenses are out today. The choice changes which
  prompts appear: reactive or slow pace, plus lens-specific containers when
  two or more lenses are out.
- **LOG**: a field log of a shade, an optional second shade (a pairing) and a
  note. There is a weekly GO BACK.
- **LOCATIONS**:
  - LOCAL: Brockley, Forest Hill, Sydenham, New Cross.
  - MINE: your own locations.
  - OCCASIONAL: other places, by section.
  - Each location keeps sessions: date, minutes, notes, and counts of
    instinctive and considered shots.
  - A location can have a position (from a photo, or typed as latitude,
    longitude), photos, and an "open in Maps" link (Apple Maps).
  - HIDES: places to wait and watch from. Each can have a position, photos and
    an "open in Maps" link, and a light tracker (see Light tracker).
  - IMPORT PHONE PHOTOS (in HIDES): see Photos below.
- **REVIEW** (on DESK, and in Settings > Decks): two queues, FLAGGED prompts
  and CONDITION TAGS (see Prompts).
- **SETTINGS** (on DESK):
  - Lenses: edit, add or delete.
  - Decks: switch decks on or off, REVIEW, RETIRED and DOESN'T FIT lists (each
    with RESTORE), COPY DECISIONS.
  - Notifications.
  - Backup: EXPORT and IMPORT, with MERGE or REPLACE.
  - USAGE: counts of what you use (see Usage).

## Lenses (seeded)

| Lens | Focus | Pace |
|---|---|---|
| Ricoh 28mm | AF | reactive |
| Voigtländer Skopar 50mm | MF | slow |
| Sigma 90mm | AF | reactive |
| Elmarit-R 135mm | MF | slow |
| APO-Telyt-R 180mm | MF | slow |

Sigma 45mm was removed (sold) in version 24.

## Prompts

- Two decks:
  - "Core": 164 containers, 94 attentions and 6 lens containers. Every
    original prompt was moved over word for word. No prompt has been reworded
    or deleted from the deck files.
  - "Weather": empty, switched on, ready for wet, mist and dark prompts.
- **Deck format, new field**: any prompt can have `"conditions": [...]` with
  the tags NEEDS SUN, NEEDS DARK, LOW SUN, WET and MIST. Left out (or `[]`)
  means ANY. Core has no conditions fields: 12 Core prompts have suggested tags
  in a separate file (core-conditions.json), and you choose on the phone.
  Your choice beats a deck's own field, which beats a suggestion.
- Each prompt has a permanent id. Kept/skip scores, retirements and
  doesn't-fit pairs are stored against ids, on the phone.
- New decks can be added as files: same format, switched on in Settings.
- Containers and attentions are paired by an axis tag. When drawing an
  attention, the app tries in this order, so it never runs out:
  1. same axis, not retired, not marked doesn't fit with this container
  2. any axis, not retired, not marked doesn't fit
  3. same axis, not retired
  4. any attention that isn't retired
  5. any attention
- **REVIEW** (Settings > Decks): the flags from PROMPT_REVIEW.md are now data
  (168 flags on 142 prompts). Categories: feeling not action, arbitrary number,
  duplicates GO BACK, near-duplicate, contradiction, stranger risk or privacy,
  your safety, axis fit.
  - One prompt at a time, with the reasons it was flagged.
  - KEEP, RETIRE or LATER. Progress shows as "n of 142 reviewed".
- **CONDITION TAGS** (REVIEW): every prompt one at a time, suggested ones
  first, with toggles for the five tags and SAVE, ANY or LATER. Progress shows
  as "n of 264 tagged · suggested: n of 12".
- **COPY DECISIONS** copies retired prompts, doesn't-fit pairs, review
  decisions and condition tags as JSON. This is the way to bring decisions back into a chat or a
  Claude Code session, for example to decide whether the deck files should
  change.

## Conditions

- Sun times and sun height come from SunCalc, on the phone, so they work
  offline. Checked against timeanddate.com for London within 2 minutes, both
  sides of the clock changes.
- Weather: Open-Meteo's hourly forecast for one point in Brockley, fetched
  when the app opens if the last one is over an hour old. Free for
  non-commercial use; the credit is at the foot of CONDITIONS.
- Each hour gets:
  - LIGHT: SUN, BROKEN, FLAT or DARK (from the share of the hour with bright
    sun; near the horizon, from cloud cover), plus LOW SUN when the sun is
    12 degrees up or lower.
  - WET: RAIN, JUST RAINED (dry, but rain in the last 2 hours) or DRY.
  - MIST: visibility under 2 km, or a fog code.
- Prompts follow the conditions:
  - FLAT: no NEEDS SUN or LOW SUN prompts.
  - SUN or BROKEN: NEEDS SUN prompts weighted x2; LOW SUN prompts only while
    the sun is low.
  - DARK: NEEDS DARK prompts weighted x3; they only appear after dark.
  - RAIN or JUST RAINED: WET prompts x3. MIST: MIST prompts x3. WET and MIST
    prompts never appear in other conditions.
  - With no forecast, DARK and LOW SUN still come from the sun.

## Light tracker

- For a few hides: when direct sun, or a shadow edge, falls on the thing you
  watch from there. DESK > LOCATIONS AND HIDES > HIDES > a hide's light line.
- Set-up: the hide's POSITION (USE MY LOCATION, FROM A PHOTO, or typed) and its
  TARGET: a label, the direction from you (a dial, or AIM with the compass),
  distance, width, WALL or GROUND, and which way a wall faces.
- Three layers:
  1. sun and surface (always, offline);
  2. buildings: OpenStreetMap outlines and heights within 200 m, fetched once
     per hide. Where a building has no height, 3 m a floor or 9 m is used,
     and the page says how many;
  3. what you saw: SUN ON IT NOW / NO SUN ON IT NOW corrects the hide for that
     direction of the sun.
- The page shows the prediction now, TODAY as a strip and lines (sun on it,
  raking light, shadow edge, whether you are in sun, "would be lit, but
  forecast overcast"), and the NEXT 7 DAYS.

## Notifications

- **Every notification starts with the conditions line** (as its title), the
  same one FIELD shows. Prompt pairs in notifications follow the conditions
  in the same way as FIELD.
- **Through the day**: random times, 1-3 a day by default (min and max
  changeable). Each is either:
  - a prompt pair: tapping it opens FIELD on that pair, or
  - a colour pairing: two random shades plus a warm/cool line and a
    light/dark line. Tapping it opens the pairing view.
  - Either kind can be switched off.
- Day switches, Monday to Sunday, all on by default.
- Two windows, each changeable (at least an hour long):
  - WEEKDAYS 16:30-19:00
  - WEEKENDS 09:00-18:00
- **Holiday mode**: a from and until date. On holiday every day uses the
  weekend window, even weekdays and days switched off, so there can be several
  through the day.
- Settings shows a one-line summary, e.g. "1-3 a day. Weekdays 16:30-19:00,
  weekends 09:00-18:00."
- Times are London time, and the clock changes are handled.
- Notifications never use a retired prompt or a doesn't-fit pair.
- **DAY AHEAD** (replaced Weekly): the day's conditions in a sentence or two,
  and a pair drawn for the day's main conditions. Any days, at a chosen time;
  Saturday and Sunday 08:30 by default. Not counted in the daily maximum.
- **LIGHT WINDOW** (own switch): sun or a shadow edge due on a set-up hide's
  target within the hour, when the forecast for that hour is sun or broken
  sun. At most one per hide a day. Tapping it opens the hide's light tracker.
  TEST LIGHT WINDOW sends the next one.
- **CONDITIONS CHANGE** (own switch): rain stopping within the hour with sun
  after, mist, or the first sun after a grey morning. At most 2 a day.
- LIGHT WINDOW and CONDITIONS CHANGE only come inside your days and windows,
  in daylight, and count towards the daily maximum.
- iPhone notifications are text only, so a colour pairing shows the names and
  you see the colours when you tap it.
- Notifications only work from the Home Screen app added from Safari.

## Photos

- LOCATIONS > HIDES > IMPORT PHONE PHOTOS opens the photo library. In the
  picker, tap Options and switch Location on: iOS removes the location
  otherwise.
- The app reads the photo's GPS position and time taken on the phone. It keeps
  only a small thumbnail (about 400px). Photos are never uploaded.
- Every photo gets a suggestion, and nothing is saved until you tap:
  - within 50m of a hide or location with a position: ATTACH HERE
  - nowhere near: name it and CREATE HIDE, with that position and date
  - no location in the photo: it says so, and you can attach it by hand
- Two or more photos at one location on one day suggest that day's session
  length, from the first to the last photo. A duration you typed is never
  changed.
- Thumbnails are stored on this phone only, not in backup files. Positions and
  everything else are in backups.
- No maps are shown in the app. "open in Maps" opens Apple Maps.

## Usage

- Counted on the phone only, per day, never sent to the server: opens of each
  FIELD and DESK screen, KEPT IT and SKIP, GO BACK shown (and FIELD seen while
  it showed), CONDITIONS opened, notification taps by kind, hide light
  corrections, LOG entries, location sessions added and photos imported.
- Settings > USAGE lists the last 4 weeks and since the start. After 4 weeks of
  counting it also lists what wasn't used in the last 4 weeks. RESET COUNTS
  asks first. The counts are in EXPORT backups.

## Data

- Everything is stored on the phone (localStorage; photo thumbnails in
  IndexedDB). The server holds the notification subscription and its
  settings; the ids of retired and doesn't-fit prompts and your condition tags,
  so notifications match the phone; for up to 5 set-up hides, their position,
  target, your SUN ON IT / NO SUN observations and the light times worked out
  on the phone (never a hide's name, notes, photos or the log); and the hourly
  forecast.
- The forecast and building outlines are caches: not in backups.
- Stored data is versioned (schema 5) and migrated on load. A snapshot is taken
  before each migration.
- Backups are JSON files from Settings > Backup.

## How it is built

- Repo: github.com/jkhe/fromthehide-app. Plain HTML, CSS and JavaScript with no
  framework.
- Hosted on Cloudflare Workers (free plan). Pushing to main deploys it.
- The phone shows "update available, tap to reload" when a new version is ready.
- Changes are made in Claude Code, working on a clone of the repo at
  ~/Code/fromthehide-app on the Mac (moved out of Google Drive in December
  2026). Tests: `sh tests/run-all.sh`, including iPhone-sized browser tests.

## Open questions and ideas

- Parked, not started: colour from photos, a smarter GO BACK, joining the
  tabs, walk routes, learning from selects, bus arrivals, best weeks of the
  year, notebook text.
- Condition tags: work through REVIEW > CONDITION TAGS on the phone. The
  Weather deck is empty until prompts are written for it.
- Usage: after 4 weeks, look at "Not used in the last 4 weeks" to decide what
  to cut.

- Prompt review: work through REVIEW on the phone, then COPY DECISIONS and
  bring the JSON to a chat to decide what, if anything, changes in the deck.
- Prompt pairing coherence: DOESN'T FIT now records bad pairs as you meet
  them. Hand-picked fits for each container are still an option.
- Design notes from The Design of Everyday Things (from the website design
  chat): not yet applied to the app. Paste them into a Claude Code session to
  act on them.
- Photography app ideas for income: discussed in the claude.ai project. Not
  part of the app yet.

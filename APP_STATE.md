# from.the.hide: current state of the app

Last updated: 5 December 2026 (version 30).
For the photography project chats on claude.ai, which can't see the Claude Code
sessions where the app is built. Upload this file to the project's knowledge
again whenever it changes.

## What it is

A personal practice tool for street and colour photography, used as an app
from the iPhone Home Screen. Live at https://app.fromthehide.uk. Everything
works offline except notifications.

The old address (cute-kheer-31fd7a.netlify.app) only shows the old app with an
EXPORT BACKUP button and a link to the new one.

## Tabs

- **LOOK**: draws one CONTAINER (where or what to look at) and one ATTENTION
  (what to notice) from the prompt decks. Swipe up for a new pair.
  - KEPT IT makes a prompt come up more often; SKIP makes it come up less.
  - A quiet "···" control holds three more actions:
    - RETIRE CONTAINER: that container is never drawn again.
    - RETIRE ATTENTION: that attention is never drawn again.
    - DOESN'T FIT: those two are never drawn together.
  - Each of these draws a new pair at once and can be undone in Settings > Decks.
  - JUST WALK shows no prompt.
  - Shade names in prompts link to that colour.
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
- **LENS**: choose which lenses are out today. The choice changes which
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
    an "open in Maps" link.
  - IMPORT PHONE PHOTOS (in HIDES): see Photos below.
- **Settings** (top right):
  - Lenses: edit, add or delete.
  - Decks: switch decks on or off, REVIEW, RETIRED and DOESN'T FIT lists (each
    with RESTORE), COPY DECISIONS.
  - Notifications.
  - Backup: EXPORT and IMPORT, with MERGE or REPLACE.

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

- One deck, "Core": 164 containers, 94 attentions and 6 lens containers. Every
  original prompt was moved over word for word. No prompt has been reworded or
  deleted from the deck files.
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
- **COPY DECISIONS** copies retired prompts, doesn't-fit pairs and review
  decisions as JSON. This is the way to bring decisions back into a chat or a
  Claude Code session, for example to decide whether the deck files should
  change.

## Notifications

- **Through the day**: random times, 1-3 a day by default (min and max
  changeable). Each is either:
  - a prompt pair: tapping it opens LOOK on that pair, or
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
- **Weekly**: a prompt pair, Saturday 08:30 by default. Unchanged.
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

## Data

- Everything is stored on the phone (localStorage; photo thumbnails in
  IndexedDB). The server only holds the notification subscription, its
  settings, and the ids of retired and doesn't-fit prompts so notifications
  can leave them out.
- Stored data is versioned (schema 4) and migrated on load. A snapshot is taken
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

- Prompt review: work through REVIEW on the phone, then COPY DECISIONS and
  bring the JSON to a chat to decide what, if anything, changes in the deck.
- Prompt pairing coherence: DOESN'T FIT now records bad pairs as you meet
  them. Hand-picked fits for each container are still an option.
- Design notes from The Design of Everyday Things (from the website design
  chat): not yet applied to the app. Paste them into a Claude Code session to
  act on them.
- Photography app ideas for income: discussed in the claude.ai project. Not
  part of the app yet.

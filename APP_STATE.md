# from.the.hide: current state of the app

Last updated: 5 December 2026 (version 24).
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
  (what to notice) from the prompt decks. Swipe up for a new pair. KEPT IT
  makes a prompt come up more often; SKIP makes it come up less. JUST WALK
  shows no prompt. Shade names in prompts link to that colour.
- **COLOUR**:
  - SHADES: 112 shades in families, including Grey.
  - PAIRINGS: logged two-shade pairs.
  - STREET: pairs logged with their place and note.
  - The pairing view has four modes: PUSH / PULL (which colour advances),
    SHIMMER (lightness difference, with a slider and a flag when the edge may
    shimmer), SURROUND and PROPORTION. It also has SWAP and GREY (see the pair
    in greyscale).
- **LENS**: choose which lenses are out today. The choice changes which
  prompts appear: reactive or slow pace, plus lens-specific containers when
  two or more lenses are out.
- **LOG**: a field log of a shade, an optional second shade (a pairing) and a
  note. There is a weekly GO BACK.
- **LOCATIONS**:
  - LOCAL: Brockley, Forest Hill, Sydenham, New Cross.
  - MINE: your own locations.
  - OCCASIONAL: other places, by section.
  - Each location keeps sessions with date, minutes, notes, and counts of
    instinctive and considered shots.
  - HIDES: places to wait and watch from.
- **Settings** (top right):
  - Lenses: edit, add or delete.
  - Decks: switch decks on or off.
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
  original prompt was moved over word for word.
- Each prompt has a permanent id. Kept/skip scores are stored against it.
- New decks can be added as files: same format, switched on in Settings.
- Containers and attentions are paired by an axis tag. Some pairs read badly
  together. The proposed fix is to hand-pick which attentions fit each
  container, without rewording any prompt. Not decided yet.
- Flagged prompts are listed in PROMPT_REVIEW.md in the repo (none changed).

## Notifications

- **Through the day**: 1-3 a day at random times between 09:00 and 19:00
  (changeable). Each is either:
  - a prompt pair: tapping it opens LOOK on that pair, or
  - a colour pairing: two random shades plus a warm/cool line and a
    light/dark line. Tapping it opens the pairing view.
  - Either kind can be switched off.
- **Weekly**: a prompt pair, Saturday 08:30 by default.
- iPhone notifications are text only, so a colour pairing shows the names and
  you see the colours when you tap it.

## Data

- Everything is stored on the phone (localStorage). The server only holds the
  notification subscription and its settings.
- Stored data is versioned (schema 2) and migrated on load. A snapshot is taken
  before each migration.
- Backups are JSON files from Settings > Backup.

## How it is built

- Repo: github.com/jkhe/fromthehide-app. Plain HTML, CSS and JavaScript with no
  framework.
- Hosted on Cloudflare Workers (free plan). Pushing to main deploys it.
- The phone shows "update available, tap to reload" when a new version is ready.
- Changes are made in Claude Code, working on a clone of the repo at
  ~/Code/fromthehide-app on the Mac (moved out of Google Drive in December 2026).

## Open questions and ideas

- Prompt pairing coherence: the hand-picked fits, above.
- Design notes from The Design of Everyday Things (from the website design
  chat): not yet applied to the app. Paste them into a Claude Code session to
  act on them.
- Photography app ideas for income: discussed in the claude.ai project. Not
  part of the app yet.

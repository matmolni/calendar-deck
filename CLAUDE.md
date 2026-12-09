# Working in this repo

CalendarDeck: Stream Deck keys (Next Event, All-Day Events) and a Stream
Deck + dial (Next Event Dial) showing the macOS Calendar (EventKit, via `scripts/calendar.js` under osascript). A fork of
derpixler's dial plugin; the key design rules are under *Rules* below.
README.md is for users: features and install only. Development notes belong
here.

## Commands

- `npm test` and `npm run typecheck` after every change.
- `npm run e2e` before calling a change done: the built bundle against a fake
  Stream Deck host (`scripts/e2e/`). Look at the boards in `e2e-out/`, and at
  real key size (`rsvg-convert -z 0.5 e2e-out/<board>.svg -o e2e-out/small.png`).
- `npm run icons` and `npm run docs:images` after changing how keys or the
  dial look: the action icon and the README pictures (`docs/images/`) are drawn
  by the real renderers.
- `npm run validate` after editing the manifest or the dial layout.
- `npm run e2e:ui` after changing `ui/calendars.html` or the inspector's `window.calendarDeck` API.
- `npm run preview` prints what the dial would show now.
- `npm run link` installs this folder into Stream Deck as a dev install (a
  symlink; restart the app the first time).
- `npm run reload` builds and restarts the plugin, checking a new process
  started (`streamdeck restart` does nothing on Stream Deck 8). `npm run watch`
  does that on every change.

## Releasing

Users install from GitHub releases: `CalendarDeck.streamDeckPlugin`, which
they open to install (the README links
`releases/latest/download/CalendarDeck.streamDeckPlugin`, so keep that name).

- Release notes are hand-written in `CHANGELOG.md`, one `## <x.y.z>` section
  per version: a concise summary for users of what was added or changed, in
  their terms (what they can now do or will notice). Not a list of commits or
  internal work; refactors, tests and tooling are left out. Write the section
  first and let the user review it before tagging.
- Version lives in `package.json`; the manifest carries it as four numbers
  (`0.2.0` → `0.2.0.0`). Never edit either by hand: `npm version <x.y.z> -m
  "Release %s"` bumps both (`preversion` refuses, before changing anything,
  without a CHANGELOG section; `version` runs `scripts/release/sync-version.mjs`), commits and tags
  `v<x.y.z>`.
- `git push --follow-tags` publishes: `.github/workflows/release.yml` runs on
  `v*` tags (Linux runner; nothing in the build needs macOS): the version's CHANGELOG section
  (`scripts/release/notes.mjs`), npm ci, typecheck, unit tests, `npm run pack`,
  then `gh release create` with the file and those notes. e2e is not run there
  (it needs rsvg-convert); run it locally before tagging.
- `npm run pack` builds `dist/CalendarDeck.streamDeckPlugin` locally. It fails
  if the manifest and package versions differ, or in CI if the tag is not
  `v<version>`. `streamdeck pack` leaves out `logs/`, drops `Nodejs.Debug`, and
  rewrites the source manifest, which the script restores.
- The plugin UUID (`com.matmolni.calendar-deck`) must never change: Stream Deck
  ties installed keys and their settings to it.
- Ask before pushing a tag: it publishes a release.

## Rules

- Keys: text ≥ 16 units on the 144 canvas, a word or figure for every
  colour-coded state, saturated state colours, black/white text by `inkOn`.
- Key SVG is drawn by Qt: no `<pattern>`, `<clipPath>` or `pathLength`
  (librsvg ignores it too; the ring uses `RING_LENGTH`); translucency only as
  `stroke-opacity`/`fill-opacity`, never 8-digit hex, which Qt reads as #AARRGGBB.
- Gestures: a hold (`LONG_PRESS_MS`) joins and fires on key-down; on an event
  without a meeting link it only flashes NO LINK and opens nothing. A tap
  opens what `tapAction` names (default: the default calendar app, the
  `webcal:` handler, which Calendar's "Default calendar app" setting sets;
  Calendar when none). The dial mirrors this: a push joins (no link: it says
  so, opens nothing), a touch-strip tap runs the same `runTap()` (`src/tap.ts`)
  on the event shown. Held on to
  `WEB_HOLD_MS`, a join that went to the app opens in the browser too; the
  dial acts on release, so a press that long skips the app.
- App links (`appUrl()` in `src/links.ts`) open through `system.openApp`
  (macOS `open`), never `streamDeck.system.openUrl`: Stream Deck drops
  non-web schemes as unknown deep links of its own. `open` failing means the
  app is missing, and the join falls back to the web link. A wrong format
  opens the app without failing: `appUrl()` notes which formats were tried
  on a real meeting; the 2-second hold is the way out for the rest.
- The key controller (`src/keys/controller.ts`) owns key state and drawing;
  `src/actions/next-event-key.ts` only forwards events.
- Side effects on the Mac go through `src/system.ts`; calendar reads through
  `CalendarStore`. Both honour `CALENDAR_DECK_SANDBOX=1`, which e2e sets: tests
  must never read the real calendar, raise the TCC prompt or open apps.
- Do not run `npm run link`, `reload`, `restart` or `watch` without being
  asked: that changes the live deck.

## How it fits together

- One probe serves every key and dial: the store queries the union of their
  calendar selections, and each narrows it with `shapeEvents()` (calendars,
  Free, declined, ended, running, duplicates). Skipping that narrowing shows
  one dial another's events.
- Rows: keys on one device with the same `groupKey` (calendars, dedupe,
  hideFree, showRunning) count off events in reading order (`assignSlots`).
  `ROW_SETTINGS` changes propagate to the row in `updateSettings`; calendars
  only via the picker's `applyToRow`. A fresh key (`configured: false`) copies
  the nearest configured key on its device.
- `+N` on a row's last key counts running events beyond the row's length.
  `rsvp` comes from the probe (`declined` dropped, `tentative`/`pending` striped).
- `Announcer` is shared by dial and keys: one chime per event id, only for
  starts witnessed after plugin start, and one chime per 5 s for simultaneous
  starts. It looks at events with `showRunning` forced on, since hiding happens
  at the start. The store's `#armBoundary` wakes on every event's start and end.
- Calendar opens on an event through its undocumented
  `ical://ekevent/<eventIdentifier>?method=show&options=more` (tried on a real
  Mac, 2026-12): it works for one-off events and for occurrences changed on
  their own (ids ending `/RID=<start, seconds since 2001>`). For any other
  occurrence of a repeating event it shows the series' first one, and no
  date form we tried (`ekevent/<date>/<id>`, a made-up `/RID=`, `%2F`) picks
  another, so `calendarEventId()` leaves those out. Selecting an event by
  AppleScript would raise an Automation prompt; not used.
- A tap's app list comes from `scanApps()` (`src/apps.ts`). *Other…* is a
  hidden `<input type="file">`: Stream Deck reports the pick as
  `C:\fakepath\` plus the URL-encoded full path, and `.app` bundles can be
  picked (confirmed on a real deck).
- The TCC prompt is attributed to Stream Deck and can be shown once per app;
  it is only raised from a hold or dial press, never at startup.
- All-day events travel apart from timed ones: the probe returns them in
  their own `allDay` list (state `allDay`), so nothing that counts down,
  chimes or arms timers sees them. They are only read while All-Day keys
  ask: `AllDayController` sets the store's reach (`setAllDayReach`) to its
  longest row, and the probe reads that many days from today's midnight
  (`CALX_ALLDAY_DAYS`). `shapeAllDay()` (`src/calendar/days.ts`) keeps Free
  events, unlike `shapeEvents()`.
- All-Day keys (`src/keys/all-day.ts`) have their own controller and rows
  (`allDayGroupKey`: calendars and dedupe); slot n is the local day n days
  from today. `AllDayKey` is `NextEventKey` under another UUID: the same
  adapter and inspector, which hides what does not apply (`.events-only`).
  A key's place in its day's events resets when the day changes.
- Before 1.0 an empty `calendarIds` meant every calendar; now it means none.
  `selectionVersion` (2 from 1.0) tells them apart, and `initialSelection()`
  turns an old empty selection into the full list the first time it appears.

## Dial layout gotchas

- 200×100 canvas. An item out of bounds, or two items overlapping at the same
  `zOrder`, blanks the whole layout silently; `npm run validate` checks both.
  Items keyed `title` or `icon` get overridden by the inspector.
- A pixmap value must be a file the device can load: an inline SVG is rejected
  and the whole feedback update fails, freezing every cell. `imgs/signal.png`
  (an event just started) and `imgs/unsure.png` (the keys' pinstripes, for an
  invitation you are unsure about) are referenced from the layout and only
  `enabled` is toggled at runtime.
- Send only changed cells (`feedbackDelta`): rewriting all cells per frame
  flickers. A scroll frame carries `evtitle` alone; a test pins it.
- `textWidth()` is calibrated to the strip font (18 px, weight 600); a test
  pins it. Title scroll timing is `DEFAULT_TITLE_TIMING`.
- The device log explains a misbehaving dial when the plugin log is silent:
  `grep -iE 'layout|feedback' ~/Library/Logs/ElgatoStreamDeck/StreamDeck.log | tail`

## Debugging on a real deck

Deep links (`open "streamdeck://plugins/message/com.matmolni.calendar-deck/<cmd>"`),
in dev builds only: `npm run pack` builds releases with `CALENDAR_DECK_RELEASE=1`,
which sets `CALENDAR_DECK_DEV` (`src/build.d.ts`) false, leaving them and debug
logging out:

- `fixture=<name>`: `allday` (all-day events over five days, with the
  sequence's timed ones), `allday-busy` (12, 7, 8, 4 and 2 a day: the side
  marks at their fullest), `sequence`, `final` (flashes in 10 s), `imminent`, `starting`, `running`, `overlap`,
  `invites`, `empty`, `stale`, `denied`, `consent`, `probe-error`. Freezes the
  probe until `fixture=live`. Sample events use `SAMPLE_CALENDAR`, so they show
  whatever calendars a key has.
- `clock=+00:04:30` / `clock=reset`: shift the plugin's clock.
- `scroll=<step>[,<hold>]`: dial title scroll timing, live.
- `dump`: logs state, each dial's and key's view, and the first events with rsvp.

Probe directly (needs Calendar access for the terminal; `status` never prompts):

```sh
P=com.matmolni.calendar-deck.sdPlugin/scripts/calendar.js
CALX_MODE=status osascript -l JavaScript $P
CALX_MODE=query CALX_DAYS=7 osascript -l JavaScript $P | jq '.events[:5]'
```

Logs: `com.matmolni.calendar-deck.sdPlugin/logs/`.

# Working in this repo

Next Meeting: Stream Deck keys and a Stream Deck + dial showing the macOS
Calendar (EventKit, via `scripts/calendar.js` under osascript). A fork of
derpixler's dial plugin; the keys follow the conventions of
~/Projects/StreamDeck/streamdeck-plugin-template (read its docs/GUIDE.md before
designing keys).

## Commands

- `npm test` and `npm run typecheck` after every change.
- `npm run e2e` before calling a change done; look at the boards in
  `e2e-out/`, and at real key size (`rsvg-convert -z 0.5 e2e-out/<board>.svg -o small.png`).
- `npm run icons` after changing `src/render/key.ts`.
- `npm run validate` after editing the manifest.
- `npm run e2e:ui` after changing `ui/calendars.html` or the inspector's `window.nextMeeting` API.

## Rules

- Keys: text ≥ 16 units on the 144 canvas, a word or figure for every
  colour-coded state, saturated state colours, black/white text by `inkOn`.
- Gestures: a hold (`LONG_PRESS_MS`) joins and fires on key-down; a tap is
  reserved and must stay a no-op until an action is agreed for it.
- The key controller (`src/keys/controller.ts`) owns key state and drawing;
  `src/actions/next-meeting-key.ts` only forwards events.
- Side effects on the Mac go through `src/system.ts`; calendar reads through
  `CalendarStore`. Both honour `NEXT_MEETING_SANDBOX=1`, which e2e sets: tests
  must never read the real calendar, raise the TCC prompt or open apps.
- Do not run `npm run link`, `reload`, `restart` or `watch` without being
  asked: that changes the live deck.

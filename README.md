# Next Meeting for Stream Deck

Shows your next meetings from the macOS Calendar on Stream Deck keys and on a
Stream Deck + dial, counts down to each one, and joins it when you hold the key.

It reads the calendars you already have in Calendar.app (iCloud, Google,
Exchange, CalDAV), so there are no feed URLs to set up, and time zones,
daylight saving time and recurring meetings come out right.

## Install

You need macOS 12 or later, Stream Deck 7.1 or later, and
[Node.js](https://nodejs.org) 20 or later.

```sh
git clone https://github.com/matmolni/elgato-streamdeck-next-meeting-from-ical.git
cd elgato-streamdeck-next-meeting-from-ical
npm install
npm run link
```

Then quit and reopen the Stream Deck app. **Next Meeting Key** and **Next
Meeting** (the dial) appear under *Next Meeting* in the action list.

`npm run link` installs the plugin from this folder. To install it on another
Mac instead, build a package and open it there:

```sh
npm run build
npx streamdeck pack com.matmolni.next-meeting.sdPlugin
```

**Calendar access.** The plugin does not ask on its own. The first key shows
*Hold to allow* (the dial: *Press to allow access*); do that and macOS asks
whether Elgato Stream Deck may access your calendars. If you said no, the same
key or dial opens System Settings → Privacy & Security → Calendars instead.

## Keys

```
 ╭──────────────╮  ╭──────────────╮  ╭──────────────╮
 │ 09:11  (JOIN)│  │ 09:39      ▶ │  │ 11:09        │
 │     1:30     │  │    30 min    │  │    2h 0m     │
 │ Sprint Review│  │  Design Crit │  │ 1:1 with Lead│
 ╰──────────────╯  ╰──────────────╯  ╰──────────────╯
   next / now         the one after     and after that
```

- **The figure** is the time until the meeting: `2h 15m`, `25 min`, a `m:ss`
  countdown in the last ten minutes, `tomorrow` or `in 3 d` further out. Once a
  meeting has started the key says `NOW` and how many minutes are left.
- **The ring** fills as the start approaches, then shows how much of a running
  meeting has gone. Blue is more than an hour away, amber within the hour,
  orange within 15 minutes; in the last two minutes the whole key turns red.
  A running meeting is green.
- **JOIN** shows when holding the key joins right now; a small camera means
  the meeting has a link.
- **Hold** the key (half a second) to join the meeting: Teams, Zoom, Meet,
  Webex and other links are recognised. A meeting without a link opens
  Calendar. A **tap** does nothing, on purpose: it is kept free for a later
  feature.

**Rows of keys.** Put several Next Meeting keys next to each other and they
count off your calendar: the first shows the next (or current) meeting, the
second the one after it, and so on, left to right, top to bottom. Move or
remove a key and the others re-order. A key you add takes the settings of the
key nearest to it, and changing a filter, link or sound setting on one key
changes it for its whole row. Keys with different calendars form separate rows,
so a work row and a home row can share a page. In a key's settings, **Keys on
this page** shows which row the key is in and can copy its settings to every
other key on the page.

**Overlapping meetings.** A running meeting keeps its key until it ends;
nothing jumps ahead of it, because only you know which of two overlapping
meetings you are in. A row shows overlapping meetings side by side, and when
more meetings are running than the row has keys, the last key shows **+N**
for the ones it has no room for.

**Invitations.** Meetings you declined are not shown. Ones you answered
*maybe* to, or have not answered yet, are shown with faint diagonal stripes.

## Dial (Stream Deck +)

```
┌──────────────────────────┐
│ ×8 Team (Alex)      NEXT │   calendar · ×N when duplicates were merged
│ Sprint Review            │   meeting title
│ 12 min             10:30 │   countdown · start time
│ ████████████░░░░░░░░░░░░ │   time bar
└──────────────────────────┘
```

- **Rotate** to browse the upcoming meetings; after 20 seconds (adjustable)
  the display returns to the next one. **Press** to join the meeting shown.
- The countdown and bar change colour like the keys: blue, amber, orange, red
  in the last two minutes, green while running. When a meeting starts the
  whole strip turns red for two minutes.
- Long titles scroll.
- Invitations you have not accepted show *Maybe ·* before the calendar name.

## Settings

Each key and dial has its own settings; keys in a row share theirs.

- **Calendars.** *Choose…* opens a window with a search box, the calendars
  grouped by account, and all/none per account. At first only your own
  calendars are selected, not ones colleagues share with you. For a key in a
  row, *Also change the other keys in this row* (on by default) keeps the row
  together.
- **Collapse duplicates.** The same meeting on several calendars shows once,
  with `×N` on the dial.
- **Hide events marked "Free".**
- **Meeting links.** *Room base URL*: when a meeting's location is only a room
  path such as `/DevDaily`, joining opens it under this address. *Extra meeting
  hosts*: links to your own video platform that should count as join links.
- **Keep a meeting that is running now at the front.** Turn off to always count
  down to the next meeting that has not started yet.
- **Sound.** A system sound when any of your meetings starts, including ones
  that overlap the meeting on screen. Meetings starting together chime once.

All-day events are not shown.

## Credits

A fork of
[derpixler/elgato-streamdeck-next-meeting-from-ical](https://github.com/derpixler/elgato-streamdeck-next-meeting-from-ical),
which built the dial and the Calendar reader. This fork adds the keys and
installs alongside the original under its own plugin ID.

## License

MIT

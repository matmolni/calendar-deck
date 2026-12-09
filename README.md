# CalendarDeck

Your calendar on Stream Deck: the next events from the macOS Calendar on keys
and on a Stream Deck + dial, with a countdown to each one, and all-day events
on keys of their own. Hold a key to join an event's online meeting; tap it to
open the event in your calendar.

<img src="docs/images/keys-row.png" width="544" alt="Three Next Event keys in a row: a red key with JOIN for an event starting in 1:30, an amber key 25 minutes out, and a blue key 2 hours 10 minutes out">

It reads the calendars you already have in Calendar.app (iCloud, Google,
Exchange, CalDAV), so there are no feed URLs to set up, and time zones,
daylight saving time and recurring events come out right.

## Install

You need macOS 14 (Sonoma) or later and Stream Deck 7.1 or later.

1. Download
   [CalendarDeck.streamDeckPlugin](https://github.com/matmolni/calendar-deck/releases/latest/download/CalendarDeck.streamDeckPlugin)
   from the [latest release](https://github.com/matmolni/calendar-deck/releases/latest).
2. Open the downloaded file. Stream Deck asks whether to install CalendarDeck.
3. In the Stream Deck app, find **CalendarDeck** in the action list and drag
   **Next Event** or **All-Day Events** onto a key, or **Next Event Dial** onto
   a Stream Deck + dial.

To update, download the new release and open it the same way. Your keys and
dials keep their settings.

**Calendar access.** The plugin does not ask on its own. The first key shows
*Hold to allow* (the dial: *Press to allow access*); do that and macOS asks
whether Elgato Stream Deck may access your calendars. If you said no, the same
key or dial opens System Settings → Privacy & Security → Calendars instead.
macOS gives the access to Stream Deck itself, so other Stream Deck plugins can
read your calendars too once it is granted. CalendarDeck reads them only on
your Mac and sends nothing anywhere.

## Keys

<img src="docs/images/key-countdown.png" width="1264" alt="Key faces from tomorrow and over an hour (grey) through within the hour (blue), 30 minutes (yellow), 10 minutes (orange) and the last two minutes (red) to a running event (green)">

- **The title** fills the middle of the key, as large as it fits, over up to
  three lines.
- **The time left** sits below it: `in 2:15h`, `in 25min`, `in 30sec` in
  the last half minute, `tomorrow` or `in 3 days` further out. Once an event
  has started the key says `NOW` and how long is left (`12min left`).
- **The colour** says how close it is. More than an hour away the key is grey;
  then blue within the hour, yellow within 30 minutes, orange within 10, and in
  the last two minutes the whole key turns red. In the last 10 seconds it
  flashes (you can turn that off). A running event is green.
- **The ring** fills as the start approaches, then shows how much of a running
  event has gone.
- **A small camera** means the event has a meeting link; it turns into
  **JOIN** in the last two minutes and while the event runs. Either way,
  holding the key joins.
- **Hold** the key (half a second) to join the event's online meeting: Teams,
  Zoom, Meet, Webex, Discord channels and other links are recognised. Teams,
  Zoom and Discord open straight in their app when it is installed, otherwise
  in the browser; keep holding (2 seconds) to open the meeting in the browser
  as well. Holding a key whose event has no meeting link only shows
  **NO LINK**.
- **Tap** the key to open your calendar app: the one chosen as *Default
  calendar app* in Calendar's settings, which is Calendar unless you changed
  it. Calendar opens on the key's event (most repeating events just open
  Calendar). A tap can open another app or a web page instead, or nothing
  (see *Settings*).

**Rows of keys.** Put several Next Event keys next to each other and they
count off your calendar: the first shows the next (or current) event, the
second the one after it, and so on, left to right, top to bottom. Move or
remove a key and the others re-order. A key you add takes the settings of the
key nearest to it, and changing any setting but the calendars on one key
changes it for its whole row (the calendar picker offers to change the row
too). Keys with different calendars form separate rows,
so a work row and a home row can share a page. In a key's settings, **Keys on
this page** shows which row the key is in and can copy its settings to every
other key on the page.

**Overlapping events.** A running event keeps its key until it ends;
nothing jumps ahead of it, because only you know which of two overlapping
events you are in. A row shows overlapping events side by side, and when
more events are running than the row has keys, the last key shows **+N**
for the ones it has no room for.

<img src="docs/images/key-overlap.png" width="364" alt="Two keys showing running events; the second shows +2 for two more running events">

**Invitations.** Invitations you declined are not shown. Ones you answered
*maybe* to, or have not answered yet, are shown with faint diagonal stripes.

<img src="docs/images/key-invitations.png" width="544" alt="The same event accepted, answered maybe and not answered; the last two have faint diagonal stripes">

**STALE** at the top of a key means the calendar could not be read just now;
the key shows what was last read until it can.

## All-day events

<img src="docs/images/all-day-row.png" width="904" alt="Five All-Day Events keys: today, the first of two events, a three-day trip, with its first day lit in a bar of three days; tomorrow and Wednesday the same trip, the next day lit each time; Thursday with nothing on, a faint calendar page with the date; Friday a birthday">

The **All-Day Events** key shows today's all-day events: holidays,
birthdays, trips, days off.

- **The title** fills the middle; the top says which day it is.
- **Several on one day:** the key shows one at a time. Both sides of its
  frame carry a dot per event, and the dot for the one shown is lit: the top
  one first. On a day with more than seven, a dot stands for the first and
  the last, and for the rest a lit dot slides down the bar between them. **Tap** for the next; after the last it starts over.
- **Over several days:** a bar of days below the title, this day lit, with
  the days before and after it (up to three each way; it fades out when the
  event goes on longer). Its ends are rounded right over on the event's
  first and last day.
- **One day:** below the title is the event's calendar.
- **Nothing on:** a faint calendar page with the date.
- **Hold** the key to open your calendar app on the event shown, or what its
  *Hold* setting says.

**Rows of days.** Put several All-Day Events keys next to each other and they
count off days: the first is today, the next tomorrow, and the ones after are
named by weekday (from a week out, with the date: `Wed 16`). They form rows
the way Next Event keys do, and the two kinds can share a page.

## Dial (Stream Deck +)

<img src="docs/images/dial.png" width="894" alt="Four dial strips: an event 2 hours away in grey, one 9 minutes away in orange, one that just started with the strip turned red, and a running event in green">

- **Rotate** to browse the upcoming events; after 20 seconds (adjustable)
  the display returns to the next one. **Press** to join the online meeting of
  the event shown, in its app when there is one; press for 2 seconds to join
  in the browser instead. An event without a meeting link only says so.
- **Tap the touch strip** to open your calendar app on the event shown, as
  tapping a key does (the *Tap* setting applies to dials too).
- The top line shows the calendar, with `×N` when the same event was on
  several calendars; then the title, the countdown and the start time (or the
  end time, while running), and a bar that fills as the start approaches.
- The countdown reads like the keys' (`in 25min`), and it and the bar change
  colour at the same moments: grey with an empty bar more than an hour away,
  then blue, amber within 30 minutes, orange within 10, red in the last two
  minutes, flashing red in the last 10 seconds, green while running. When an event starts the
  whole strip turns red for two minutes.
- Long titles scroll.
- Invitations you answered *maybe* to show *Maybe ·* before the calendar name,
  ones you have not answered *Invite ·*; both get the keys' faint stripes.
  *Stale ·* means the calendar could not be read just now.

## Settings

Each key and dial has its own settings; keys in a row share theirs.

- **Calendars.** *Choose…* opens a window with a search box, the calendars
  grouped by account, *Select all*, *Clear all*, and all/none per account. A
  key or dial shows only the calendars ticked. At first your own calendars are
  ticked, not ones colleagues share with you; an All-Day Events key also gets
  Birthdays and holiday calendars. For a key in a
  row, *Also change the other keys in this row* (on by default) keeps the row
  together.
- **Collapse duplicates.** The same event on several calendars shows once,
  with `×N` on the dial.
- **Hide events marked "Free".**
- **Meeting links.** *Room base URL*: when an event's location is only a room
  path such as `/DevDaily`, joining opens it under this address. *Extra meeting
  hosts*: links to your own video platform that should count as join links.
- **Keep an event that is running now at the front.** Turn off to always count
  down to the next event that has not started yet.
- **Sound.** A system sound when any of your events starts, including ones
  that overlap the event on screen. Events starting together chime once.
- **Flash red in the last 10 seconds** (on by default). Turn off for a key or
  dial that stays steady red until the event starts.
- **Tap.** What tapping a key, or a dial's touch strip, opens: your calendar app (the
  default), another app (calendar apps are listed first; *Other…* picks any
  app on your Mac), a web page such as your calendar on the web, or nothing.

Next Event keys and the dial count down to timed events; all-day events show
on All-Day Events keys. Their settings are the calendars, *Collapse
duplicates* and *Hold*; events marked "Free" are always shown there, since
holidays and birthdays usually are.

## Credits

CalendarDeck started as a fork of
[derpixler/elgato-streamdeck-next-meeting-from-ical](https://github.com/derpixler/elgato-streamdeck-next-meeting-from-ical),
which built the dial and the Calendar reader. CalendarDeck adds the keys and
installs alongside the original under its own plugin ID.

## License

MIT

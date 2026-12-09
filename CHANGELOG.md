# Changelog

What changed in each CalendarDeck release, for the people using it. Each
section is published as that version's release notes on GitHub.

## 1.0.0

A new key for all-day events, a clearer way to choose calendars, and a round
of fixes. CalendarDeck now needs macOS 14 (Sonoma) or later.

**The All-Day Events key** shows today's all-day events: holidays, birthdays,
trips, days off.

- The title fills the middle, the day is at the top.
- **Several on one day:** the key shows one at a time, with a dot per event
  down both sides of its frame and the one shown lit. **Tap** for the next.
  On a day with more than seven, the first and last keep their dots and a
  lit dot slides down a bar between them for the rest.
- **Events over several days** have a bar of days below the title, with
  this day lit among the days before and after it, so you can see at a
  glance whether it is the first, last or a middle day of a trip. A one-day
  event shows its calendar there instead.
- **A day with nothing on** shows a faint calendar page with the date.
- **Put several side by side** and they count off the days: today, tomorrow,
  then the days after by name.
- **Hold** the key to open your calendar app on the event shown, or whatever
  its *Hold* setting names.
- A new All-Day Events key starts with your Birthdays and holiday calendars
  ticked, along with your own.

**Choosing calendars**

- A key or dial now shows exactly the calendars ticked; with none ticked it
  shows none and says so. Keys that showed every calendar because none was
  ticked keep showing every calendar.
- The calendar picker has *Select all* and *Clear all*, and marks calendars
  you can't edit (Birthdays, subscriptions) as read-only rather than shared.

**Fixes**

- A repeating meeting now chimes every time it starts, not only on the first
  day, and the dial can be turned past the second occurrence of a meeting
  that repeats within the week.
- Events whose titles are in Cyrillic, Greek, Chinese, Japanese or other
  non-Latin scripts are no longer merged into one when they start at the
  same time. This mattered most for all-day events, such as two birthdays on
  one day.
- CalendarDeck reads your calendar far less often while a meeting runs, and
  not at all while none of its keys or dials is on screen.
- A calendar ticked in the picker shows up right away.
- If calendar access is turned off, keys and dials stop showing and chiming
  for the events read before.
- The dial says *Invite* for an invitation you haven't answered (*Maybe* is
  for ones you answered maybe to), and both get the keys' faint stripes.
- The dial's touch-strip hint in Stream Deck says what a tap opens.
- While there is no calendar data yet, the other keys of a row show a dash
  instead of saying there are no more events.
- Event titles and meeting passcodes are no longer written to the plugin's
  log files.
- After a clock change or a move to another time zone, the day changes at
  the right midnight.

## 0.4.0

Tap a key, or the dial's touch strip, to open your calendar.

- **Tap a key to open your calendar app**: the one chosen as *Default
  calendar app* in Calendar's settings, which is Calendar unless you changed
  it. Calendar opens on the event the key shows, with its details. For a
  repeating event that only works when that one occurrence was changed on its
  own; otherwise Calendar just opens.
- **Choose what a tap opens** under *Tap* in a key's or dial's settings:
  your calendar app, another app (calendar apps are listed first, and
  *Other…* picks any app on your Mac), a web page such as your calendar on
  the web, or nothing.
- **Tap the dial's touch strip** on Stream Deck + to do the same for the
  event the dial shows, including one you have rotated to.
- **Holding a key or pressing the dial on an event without a meeting link**
  now only says there is no link, instead of opening Calendar. A tap is the
  way to open it.
- **The countdown ring and the dial's bar fill evenly over the last hour**,
  like a minute hand: empty an hour before, a quarter full at 45 minutes,
  half at 30, full at the start. Before, they were already half full an hour
  out.

## 0.3.0

Join meetings straight in their app, and Discord channels as meeting links.

- **Teams, Zoom and Discord open in their app** when it is installed, without
  a browser tab and an "Open in app?" prompt first. Without the app, the
  meeting opens in the browser as before.
- **Keep holding the key for 2 seconds** to open the meeting in the browser
  as well, for when you would rather join there or the app does not land on
  the meeting. On the dial, press for 2 seconds to join in the browser.
- **Discord channel links** (`discord.com/channels/…`, as *Copy Link* gives
  them) are recognised as meeting links. Discord shows the channel; joining
  a voice channel is still a click in Discord.

## 0.2.0

A clearer key face, and colours that tell you at a glance how close an event is.

- **The event's title comes first**: it fills the middle of the key, as large
  as it fits over up to three lines, with the time left below it.
- **Times read the same way everywhere**, on keys and the dial: `in 30sec`,
  `in 25min`, `in 2:10h`, `tomorrow`, `in 3 days`, and `12min left` while an
  event runs. Seconds only appear in the last half minute.
- **New colour steps**: grey more than an hour away, then blue within the
  hour, yellow within 30 minutes, orange within 10 and red in the last two.
  The red is less pink on the Stream Deck's screen.
- **The last 10 seconds flash red**, on keys and the dial. Turn it off with
  *Flash red in the last 10 seconds* in a key's or dial's settings.
- With overlapping events, the **+N** pill now sits in the corner of the last
  key, so it still shows the time left.

## 0.1.0

The first release of CalendarDeck: your macOS Calendar on Stream Deck.

- **Next Event keys** count down to your upcoming events. Put several side by
  side and they show the next events in turn; hold a key to join the event's
  online meeting (Teams, Zoom, Meet, Webex and more).
- **Next Event Dial** for Stream Deck +: rotate to browse upcoming events,
  press to join.
- Colours tell you how close an event is, and the key turns red in the last
  two minutes. A sound plays when any of your events starts.
- When events overlap, each stays on its own key, and the last key shows
  **+N** for running events it has no room for.
- Invitations you declined are hidden; ones you haven't answered or answered
  *maybe* to are marked with faint stripes.
- Choose calendars in a searchable window grouped by account. A row of keys
  shares its settings, and a newly placed key joins the row next to it.
- Reads the calendars already in Calendar.app (iCloud, Google, Exchange,
  CalDAV): no feed URLs, and time zones and daylight saving time are handled
  correctly.

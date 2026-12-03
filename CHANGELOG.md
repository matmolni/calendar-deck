# Changelog

What changed in each CalendarDeck release, for the people using it. Each
section is published as that version's release notes on GitHub.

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

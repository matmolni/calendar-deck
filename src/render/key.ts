import type { MergedEvent } from "../calendar/store.js";
import { dataUrl, esc, inkOn, KEY } from "../lib/svg.js";
import { clockLabel, formatCountdown, urgency, urgencyFill, type Urgency } from "./timing.js";

/**
 * The Next Meeting key face, drawn on the 144-unit canvas (72 px on an MK.2).
 *
 * One big figure says how long is left; a ring round the edge fills as the
 * start approaches and, once the meeting runs, tracks how much of it has gone.
 * The colour bands and the urgency curve are the dial strip's, so a key and a
 * dial read as one plugin. Text is 16 units and up, every colour-coded state
 * carries a word or a figure, and state colours are saturated: pastels wash
 * out on the MK.2 LCD (docs: the template's GUIDE, "Make keys legible").
 */

/** Neutrals, and one saturated colour per urgency band. */
const BG = "#101216";
const TRACK = "#2a2e36";
const TEXT = "#f2f4f7";
const DIM = "#9aa1ab";
const SUB = "#c9ced6";
const AMBER = "#ffaa00";
const RED = "#ff0040";
const GREEN = "#00ff44";

const BAND: Record<Urgency, string> = {
	calm: "#0080ff",
	soon: AMBER,
	near: "#ff6600",
	imminent: RED,
	running: GREEN,
};

const FONT = `font-family="sans-serif"`;

/** The ring: a rounded square 5 units in from the edge, starting top centre. */
const RING = "M72 5 H118 A21 21 0 0 1 139 26 V118 A21 21 0 0 1 118 139 H26 A21 21 0 0 1 5 118 V26 A21 21 0 0 1 26 5 Z";
/**
 * Its length in user units: four 92-unit sides and four quarter circles of
 * radius 21. Dashes are given in these units rather than with pathLength,
 * which librsvg (and so the e2e boards) ignores.
 */
export const RING_LENGTH = 4 * 92 + 2 * Math.PI * 21;

/** Width the big figure and the title may use, inside the ring. */
const INNER = 112;

export type KeyFlash = { text: string; ok: boolean };

export type KeyEventView = {
	kind: "event";
	event: MergedEvent;
	/** Epoch ms. */
	now: number;
	/** Local midnight of the probe's "today", epoch seconds. */
	todayStart: number;
	tz: string;
	stale: boolean;
	/** A hold would open a meeting link (not just Calendar.app). */
	hasLink: boolean;
};

export type KeyMessageKind =
	| "booting"
	| "needs-consent"
	| "requesting"
	| "denied"
	| "no-calendars"
	| "misconfigured"
	| "error"
	| "empty"
	/** A later key in a row of keys, with no event left to show. */
	| "no-more";

export type KeyView = KeyEventView | { kind: KeyMessageKind; widened?: boolean };

function text(x: number, y: number, value: string, size: number, fill: string, weight = 700, anchor = "middle"): string {
	return `<text x="${x}" y="${y}" ${FONT} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(value)}</text>`;
}

/** Rough advance widths at a given size: bold digits and capitals run wide. */
function width(value: string, size: number, em = 0.58): number {
	return [...value].length * em * size;
}

/**
 * The title in at most two lines of about twelve characters: wrapped at
 * spaces, the last line cut with an ellipsis. 17 units keeps it readable at
 * 72 px while leaving the big figure the most room.
 */
export function titleLines(title: string, maxChars = 12): string[] {
	const words = title.trim().split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = "";
	for (const word of words) {
		const next = line ? `${line} ${word}` : word;
		if ([...next].length <= maxChars) {
			line = next;
			continue;
		}
		if (line) lines.push(line);
		line = word;
		if (lines.length === 2) break;
	}
	if (line && lines.length < 2) lines.push(line);
	const used = lines.join(" ").split(" ").length;
	const cut = (l: string): string => ([...l].length > maxChars ? `${[...l].slice(0, maxChars - 1).join("")}…` : l);
	const out = lines.slice(0, 2).map(cut);
	if (used < words.length && out.length > 0) {
		const last = out[out.length - 1]!;
		out[out.length - 1] = last.endsWith("…") ? last : `${[...last].slice(0, maxChars - 1).join("")}…`;
	}
	return out.length > 0 ? out : ["(no title)"];
}

function ring(color: string | null, fill: number, track = TRACK): string {
	const base = `<path d="${RING}" fill="none" stroke="${track}" stroke-width="6"/>`;
	if (!color || fill <= 0) return base;
	// Whole percent: finer steps would change the image, and send it, on every tick.
	const dash = (Math.max(2, Math.min(100, Math.round(fill))) / 100) * RING_LENGTH;
	return `${base}<path d="${RING}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${RING_LENGTH.toFixed(1)}"/>`;
}

/** The JOIN pill, top right: shown when holding the key will join now. */
function pill(label: string, bg: string): string {
	const w = 52;
	const x = 139 - 13 - w;
	return `<rect x="${x}" y="15" width="${w}" height="25" rx="12.5" fill="${bg}"/>${text(x + w / 2, 33, label, 16, inkOn(bg), 800)}`;
}

/** A small camera, top right: this event has a meeting link. */
function camera(color: string): string {
	return `<g transform="translate(104 18)"><rect x="0" y="2" width="14" height="13" rx="3" fill="${color}"/><path d="M15 6.5 L22 2.5 V14.5 L15 10.5 Z" fill="${color}"/></g>`;
}

/** The big figure, optionally followed by a smaller unit ("25" "min"). */
function figure(value: string, color: string, suffix = "", suffixColor = DIM): string {
	const suffixW = suffix ? width(suffix, 18, 0.55) + 4 : 0;
	const size = Math.max(22, Math.min(44, Math.floor((INNER - suffixW) / ([...value].length * 0.58))));
	const tail = suffix ? `<tspan font-size="18" font-weight="600" fill="${suffixColor}" dx="4">${esc(suffix)}</tspan>` : "";
	return `<text x="72" y="${size >= 36 ? 86 : 82}" ${FONT} font-size="${size}" font-weight="800" fill="${color}" text-anchor="middle">${esc(value)}${tail}</text>`;
}

function bottom(lines: string[], color: string, size = 17): string {
	const y0 = lines.length === 1 ? 121 : 112;
	return lines.map((l, i) => text(72, y0 + i * 18, l, size, color, 600)).join("");
}

/** A word in a band at the bottom, briefly, after a hold ("JOINING", "NO LINK"). */
function flashBand(flash: KeyFlash, bg: string): string {
	const fill = flash.ok ? GREEN : AMBER;
	return `<rect x="14" y="100" width="116" height="30" rx="9" fill="${fill}" stroke="${bg}" stroke-width="2"/>${text(72, 121, flash.text, 18, inkOn(fill), 800)}`;
}

/** Calendar outline with a slash: no calendar data to show. */
function noCalendar(color: string): string {
	return (
		`<g transform="translate(50 30)" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">` +
		`<rect x="2" y="7" width="40" height="34" rx="6"/><path d="M2 17 H42 M13 2 V10 M31 2 V10"/></g>` +
		`<line x1="46" y1="78" x2="98" y2="32" stroke="${BG}" stroke-width="11" stroke-linecap="round"/>` +
		`<line x1="46" y1="78" x2="98" y2="32" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`
	);
}

/** "12m", "1h 5m": time left in a running meeting. */
export function leftLabel(msLeft: number): string {
	const mins = Math.max(0, Math.ceil(msLeft / 60_000));
	if (mins < 60) return `${mins}m`;
	const h = Math.floor(mins / 60);
	const m = mins % 60;
	return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function eventFace(view: KeyEventView, flash?: KeyFlash): string {
	const { event: ev, now, stale } = view;
	const startMs = ev.start * 1000;
	const endMs = ev.end * 1000;
	const msUntil = startMs - now;
	const running = msUntil <= 0 && now < endMs;
	const dayOffset = Math.round((ev.dayStart - view.todayStart) / 86_400);
	const band = urgency(msUntil, running);
	const fill = urgencyFill(msUntil, running, startMs, endMs, now);
	const title = titleLines(ev.title);

	if (stale) {
		// The last good read, kept while the calendar can't be read: all grey,
		// with the word on the key so the grey is never mistaken for "calm".
		const countdown = running ? leftLabel(endMs - now) : formatCountdown(msUntil, false, dayOffset);
		return (
			ring(null, 0) +
			text(21, 33, "STALE", 16, AMBER, 800, "start") +
			figure(countdown, DIM) +
			bottom(title, DIM) +
			(flash ? flashBand(flash, BG) : "")
		);
	}

	if (band === "imminent") {
		// The one loud state: a saturated red key, everything else in its ink.
		const ink = inkOn(RED);
		return (
			`<rect width="${KEY}" height="${KEY}" fill="${RED}"/>` +
			ring(ink, fill, `${ink}33`) +
			// 16 beside the pill, so the two never touch.
			text(21, 33, clockLabel(ev.start, view.tz, false), view.hasLink ? 16 : 18, ink, 700, "start") +
			(view.hasLink ? pill("JOIN", ink) : "") +
			figure(formatCountdown(msUntil, false, dayOffset), ink) +
			bottom(title, ink) +
			(flash ? flashBand(flash, RED) : "")
		);
	}

	if (running) {
		return (
			ring(BAND.running, fill) +
			text(21, 33, "NOW", 18, GREEN, 800, "start") +
			(view.hasLink ? pill("JOIN", GREEN) : "") +
			figure(leftLabel(endMs - now), GREEN, "left") +
			bottom(title, SUB) +
			(flash ? flashBand(flash, BG) : "")
		);
	}

	// Later today, another day, soon or near: the clock at the top, the
	// countdown in the middle, coloured by band (calm stays white).
	const color = band === "calm" ? TEXT : BAND[band];
	const when = dayOffset >= 1 ? clockLabel(ev.start, view.tz, true) : clockLabel(ev.start, view.tz, false);
	const countdown = formatCountdown(msUntil, false, dayOffset);
	const minutes = /^(\d+) min$/.exec(countdown);
	const big = minutes ? figure(minutes[1]!, color, "min") : figure(countdown, color);
	const topSize = [...when].length > 5 ? 16 : 18;
	return (
		ring(BAND[band], fill) +
		text(21, 33, when, topSize, DIM, 700, "start") +
		(view.hasLink ? camera(band === "calm" ? DIM : color) : "") +
		big +
		bottom(title, SUB) +
		(flash ? flashBand(flash, BG) : "")
	);
}

function messageFace(view: { kind: KeyMessageKind; widened?: boolean }, flash?: KeyFlash): string {
	const band = flash ? flashBand(flash, BG) : "";
	switch (view.kind) {
		case "booting":
			return ring(null, 0) + figure("…", DIM) + bottom(["Loading"], DIM) + band;
		case "needs-consent":
			return ring(null, 0) + noCalendar(AMBER) + bottom(["Hold to", "allow"], AMBER) + band;
		case "requesting":
			return ring(null, 0) + noCalendar(DIM) + bottom(["Approve", "the dialog"], SUB) + band;
		case "denied":
			return ring(null, 0) + noCalendar(RED) + bottom(["NO ACCESS", "hold to fix"], TEXT) + band;
		case "no-calendars":
			return ring(null, 0) + noCalendar(DIM) + bottom(["No calendars", "chosen"], SUB) + band;
		case "misconfigured":
			return ring(null, 0) + noCalendar(RED) + bottom(["Plugin", "error"], TEXT) + band;
		case "error":
			return ring(null, 0) + noCalendar(AMBER) + bottom(["Calendar", "unavailable"], SUB) + band;
		case "empty":
			return (
				ring(null, 0) + figure("Free", TEXT) + bottom([view.widened ? "next 35 days" : "next 7 days"], DIM, 16) + band
			);
		case "no-more":
			return ring(null, 0) + figure("—", DIM) + bottom(["no more"], DIM, 16) + band;
	}
}

/** The key image as SVG text, for tests and the icon generator. */
export function keySvg(view: KeyView, flash?: KeyFlash): string {
	const body = view.kind === "event" ? eventFace(view, flash) : messageFace(view, flash);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${KEY} ${KEY}"><rect width="${KEY}" height="${KEY}" fill="${BG}"/>${body}</svg>`;
}

/** The key image as the base64 data URL setImage takes. */
export function keyTile(view: KeyView, flash?: KeyFlash): string {
	return dataUrl(keySvg(view, flash));
}

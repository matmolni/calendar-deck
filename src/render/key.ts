import { isUnsure, type MergedEvent } from "../calendar/store.js";
import { dataUrl, esc, inkOn, KEY } from "../lib/svg.js";
import { textWidth } from "./strip.js";
import {
	blinkLit,
	clockLabel,
	FINAL_MS,
	leftLabel,
	type TimeLabel,
	untilLabel,
	urgency,
	urgencyFill,
	type Urgency,
} from "./timing.js";

/**
 * The Next Event key face, drawn on the 144-unit canvas (72 px on an MK.2).
 *
 * The title, as large as it fits, fills the middle; the time left sits below
 * it in the band's colour, and the start time (or NOW) above. A ring round the
 * edge fills as the start approaches and, once the event runs, tracks how much
 * of it has gone. More than an hour out the key stays grey, with no ring; then
 * blue, yellow, orange and red as the start nears, and in the last seconds it
 * flashes (unless the key's `blink` setting is off).
 * The band edges and the urgency curve are the dial strip's, so a key and a
 * dial change together. Text is 16 units and up, every colour-coded state
 * carries a word or a figure, and state colours are saturated: pastels wash
 * out on the MK.2 LCD.
 */

/** Neutrals, and one saturated colour per urgency band. */
export const BG = "#101216";
export const TRACK = "#2a2e36";
/** Pinstripes on the dark key: a grey only just off the background. */
const STRIPE = "#1f2228";
export const TEXT = "#f2f4f7";
export const DIM = "#9aa1ab";
const SUB = "#c9ced6";
export const AMBER = "#ffaa00";
const YELLOW = "#ffcc00";
/**
 * Leans orange on purpose: the MK.2 LCD pulls red towards pink, and a pure
 * red there reads as magenta.
 */
const RED = "#f23f43";
const GREEN = "#00ff44";

/** Each band's colour; "later" has none, its key stays grey. */
const BAND: Record<Urgency, string> = {
	later: DIM,
	calm: "#0080ff",
	soon: YELLOW,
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

/** Width a message key's big figure may use, inside the ring. */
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
	/**
	 * Events running now that no key in the row has room for; drawn as "+N"
	 * on the row's last key.
	 */
	more?: number;
	/** Flash in the last FINAL_MS before the start (the key's `blink` setting). */
	blink?: boolean;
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
	| "no-more"
	/** A later key in a row while there is no calendar data yet; the first key says why. */
	| "no-data";

export type KeyView = KeyEventView | { kind: KeyMessageKind; widened?: boolean };

export function text(x: number, y: number, value: string, size: number, fill: string, weight = 700, anchor = "middle"): string {
	return `<text x="${x}" y="${y}" ${FONT} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(value)}</text>`;
}

/** Rough advance widths at a given size: bold digits and capitals run wide. */
function width(value: string, size: number, em = 0.58): number {
	return [...value].length * em * size;
}

/** Width the title may use on a line, inside the ring. */
const TITLE_W = 116;
/** The band between the top row and the time left, where the title is centred. */
const TITLE_TOP = 41;
const TITLE_BOTTOM = 106;
/**
 * Sizes to try, largest first, and how many lines each may take: one line can
 * be big, but two or three lines that large would crowd the time left.
 */
const TITLE_FITS: ReadonlyArray<readonly [size: number, lines: number]> = [
	[28, 1],
	[26, 1],
	[24, 2],
	[22, 2],
	[20, 3],
	[18, 3],
];

/**
 * textWidth is calibrated at weight 600; the key's bold system font runs about
 * a tenth wider (measured on the README renders).
 */
export const titleWidth = (s: string, size: number): number => textWidth(s, size) * 1.1;

/**
 * Greedy wrap at spaces into lines no wider than TITLE_W; a word wider than a
 * line on its own is split by character.
 */
function wrap(title: string, size: number): string[] {
	const fits = (s: string): boolean => titleWidth(s, size) <= TITLE_W;
	const lines: string[] = [];
	let line = "";
	for (let word of title.trim().split(/\s+/).filter(Boolean)) {
		while (!fits(word)) {
			const chars = [...word];
			let n = chars.length - 1;
			while (n > 1 && !fits(chars.slice(0, n).join(""))) n--;
			if (line) lines.push(line);
			lines.push(chars.slice(0, n).join(""));
			line = "";
			word = chars.slice(n).join("");
		}
		const next = line ? `${line} ${word}` : word;
		if (fits(next)) line = next;
		else {
			if (line) lines.push(line);
			line = word;
		}
	}
	if (line) lines.push(line);
	return lines;
}

/**
 * The title as large as the middle of the key allows: one line at 28 units,
 * wrapping to two lines at 24 and three at 20 as it shrinks to 18. Only a title that does
 * not fit three lines at 18 is cut, with an ellipsis.
 */
export function fitTitle(title: string): { lines: string[]; size: number } {
	const clean = title.trim() || "(no title)";
	// Shrink before breaking a word; break a word before cutting the title.
	const words = clean.split(/\s+/).length;
	for (const whole of [true, false]) {
		for (const [size, max] of TITLE_FITS) {
			const lines = wrap(clean, size);
			const broken = lines.join(" ").split(" ").length > words;
			if (lines.length <= max && !(whole && broken)) return { lines, size };
		}
	}
	const [size, max] = TITLE_FITS[TITLE_FITS.length - 1]!;
	const lines = wrap(clean, size).slice(0, max);
	let last = lines[lines.length - 1]!;
	while (last && titleWidth(`${last}…`, size) > TITLE_W) last = [...last].slice(0, -1).join("");
	lines[lines.length - 1] = `${last.trimEnd()}…`;
	return { lines, size };
}

/** The fitted title, centred in the band between the top row and the time left. */
export function titleBlock(title: string, color: string): string {
	const { lines, size } = fitTitle(title);
	const lh = size * 1.08;
	const cap = size * 0.72;
	const top = (TITLE_TOP + TITLE_BOTTOM) / 2 - ((lines.length - 1) * lh + cap) / 2;
	return lines.map((l, i) => text(72, Math.round(top + cap + i * lh), l, size, color, 700)).join("");
}

/**
 * Translucency is always stroke-opacity, never an 8-digit hex colour: Qt,
 * which draws keys in Stream Deck, reads #RRGGBBAA as #AARRGGBB.
 */
export function ring(color: string | null, fill: number, track = TRACK, trackOpacity = 1): string {
	const fade = trackOpacity < 1 ? ` stroke-opacity="${trackOpacity}"` : "";
	const base = `<path d="${RING}" fill="none" stroke="${track}" stroke-width="6"${fade}/>`;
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

/**
 * Faint diagonal pinstripes over the whole key, like hazard tape: an
 * invitation you said maybe to or have not answered yet. Plain lines rather
 * than a <pattern>, which Qt's SVG renderer does not support; lines running
 * off the canvas are simply cut by it.
 */
export function stripes(color = STRIPE, opacity = 1): string {
	let d = "";
	for (let x = -KEY + 9; x < KEY; x += 18) d += `M${x} ${KEY}L${x + KEY} 0`;
	const fade = opacity < 1 ? ` stroke-opacity="${opacity}"` : "";
	return `<path d="${d}" fill="none" stroke="${color}" stroke-width="6"${fade}/>`;
}

/**
 * "+2" in a pill over the bottom-right corner of the ring: events running now
 * that the row has no key for. It is drawn last, over the time left, with an
 * edge in the key's background so the two stay apart where they overlap.
 */
function moreBadge(n: number, fill: string, edge: string): string {
	const label = `+${n}`;
	const w = 22 + [...label].length * 11;
	const x = 141 - w;
	return (
		`<rect x="${x}" y="114" width="${w}" height="27" rx="13.5" fill="${fill}" stroke="${edge}" stroke-width="3"/>` +
		text(x + w / 2, 134, label, 18, inkOn(fill), 800)
	);
}

/** A small camera, top right: this event has a meeting link. */
function camera(color: string): string {
	return `<g transform="translate(104 18)"><rect x="0" y="2" width="14" height="13" rx="3" fill="${color}"/><path d="M15 6.5 L22 2.5 V14.5 L15 10.5 Z" fill="${color}"/></g>`;
}

/** A message key's big figure, optionally followed by a smaller unit ("25" "min"). */
export function figure(value: string, color: string, suffix = "", suffixColor = DIM): string {
	const suffixW = suffix ? width(suffix, 18, 0.55) + 4 : 0;
	const size = Math.max(22, Math.min(44, Math.floor((INNER - suffixW) / ([...value].length * 0.58))));
	const tail = suffix ? `<tspan font-size="18" font-weight="600" fill="${suffixColor}" dx="4">${esc(suffix)}</tspan>` : "";
	return `<text x="72" y="${size >= 36 ? 86 : 82}" ${FONT} font-size="${size}" font-weight="800" fill="${color}" text-anchor="middle">${esc(value)}${tail}</text>`;
}

/**
 * The time left, at the bottom: the figure in the band's colour, the words
 * smaller and grey, as in "in 25min" or "1:05h left". The figure shrinks only
 * for the rare label too wide for the gap between the ring's corners.
 *
 * "in", the figure with its unit, and "left" are separate <text>s, placed by
 * measured width with a gap between them: Stream Deck's renderer (Qt) drops
 * spaces at tspan edges and dx on tspans. The unit is a tspan inside the
 * figure's own text, so nothing is measured between the two.
 */
function timeLeft(label: TimeLabel, color: string, words = DIM): string {
	const small = 17;
	const gap = 4;
	const grey = `font-size="${small}" font-weight="600" fill="${words}"`;
	// Bold runs wider than textWidth's weight 600; the figure is heavier still.
	const wordW = (w: string): number => textWidth(w, small) * 1.05;
	const attached = label.unit && !label.spaced ? label.unit : "";
	const separate = [label.lead, label.spaced ? label.unit : undefined, label.tail].filter((w): w is string => Boolean(w));
	const room = 112 - wordW(attached) - separate.reduce((sum, w) => sum + wordW(w) + gap, 0);
	const size = Math.max(18, Math.min(22, Math.floor(room / ((textWidth(label.value, 1) || 1) * 1.1))));

	type Part = { body: string; attrs: string; w: number };
	const word = (w: string): Part => ({ body: esc(w), attrs: grey, w: wordW(w) });
	const core: Part = {
		body: esc(label.value) + (attached ? `<tspan ${grey}>${esc(attached)}</tspan>` : ""),
		attrs: `font-size="${size}" font-weight="800" fill="${color}"`,
		w: textWidth(label.value, size) * 1.1 + (attached ? wordW(attached) : 0),
	};
	const parts: Part[] = [
		...(label.lead ? [word(label.lead)] : []),
		core,
		...(label.spaced && label.unit ? [word(label.unit)] : []),
		...(label.tail ? [word(label.tail)] : []),
	];
	const draw = (p: Part, x: number, anchor: string): string =>
		`<text x="${x}" y="127" ${FONT} ${p.attrs} text-anchor="${anchor}">${p.body}</text>`;
	// One part ("tomorrow") needs no measuring: centre it exactly.
	if (parts.length === 1) return draw(parts[0]!, 72, "middle");
	const total = parts.reduce((sum, p) => sum + p.w, 0) + gap * (parts.length - 1);
	let x = 72 - total / 2;
	return parts
		.map((p) => {
			const out = draw(p, Math.round(x * 10) / 10, "start");
			x += p.w + gap;
			return out;
		})
		.join("");
}

function bottom(lines: string[], color: string, size = 17): string {
	const y0 = lines.length === 1 ? 121 : 112;
	return lines.map((l, i) => text(72, y0 + i * 18, l, size, color, 600)).join("");
}

/** A word in a band at the bottom, briefly, after a hold ("JOINING", "NO LINK"). */
export function flashBand(flash: KeyFlash, bg: string): string {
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

function eventFace(view: KeyEventView, flash?: KeyFlash): string {
	const { event: ev, now, stale } = view;
	const startMs = ev.start * 1000;
	const endMs = ev.end * 1000;
	const msUntil = startMs - now;
	const running = msUntil <= 0 && now < endMs;
	const dayOffset = Math.round((ev.dayStart - view.todayStart) / 86_400);
	const band = urgency(msUntil, running);
	const fill = urgencyFill(msUntil, running, startMs, endMs, now);
	const more = view.more ?? 0;
	const unsure = isUnsure(ev);
	/** The time left, with the "+N" pill over its corner when the row hides running events. */
	const foot = (time: string, badge: string, edge: string): string => time + (more > 0 ? moreBadge(more, badge, edge) : "");

	if (stale) {
		// The last good read, kept while the calendar can't be read: all grey,
		// with the word on the key so the grey is never mistaken for "calm".
		const countdown = running ? leftLabel(endMs - now) : untilLabel(msUntil, dayOffset);
		return (
			(unsure ? stripes() : "") +
			ring(null, 0) +
			text(21, 33, "STALE", 16, AMBER, 800, "start") +
			titleBlock(ev.title, DIM) +
			foot(timeLeft(countdown, DIM), DIM, BG) +
			(flash ? flashBand(flash, BG) : "")
		);
	}

	// The last seconds, flashing: every other half beat the key goes dark,
	// with the red moved to its ring, clock and countdown.
	const dark = view.blink === true && band === "imminent" && msUntil <= FINAL_MS && !blinkLit(now);

	if (band === "imminent" && !dark) {
		// The one loud state: a saturated red key, everything else in its ink.
		const ink = inkOn(RED);
		return (
			`<rect width="${KEY}" height="${KEY}" fill="${RED}"/>` +
			(unsure ? stripes(ink, 0.14) : "") +
			ring(ink, fill, ink, 0.2) +
			// 16 beside the pill, so the two never touch.
			text(21, 33, clockLabel(ev.start, view.tz, false), view.hasLink ? 16 : 18, ink, 700, "start") +
			(view.hasLink ? pill("JOIN", ink) : "") +
			titleBlock(ev.title, ink) +
			foot(timeLeft(untilLabel(msUntil, dayOffset), ink, ink), ink, RED) +
			(flash ? flashBand(flash, RED) : "")
		);
	}

	if (dark) {
		return (
			(unsure ? stripes() : "") +
			ring(RED, fill) +
			text(21, 33, clockLabel(ev.start, view.tz, false), view.hasLink ? 16 : 18, RED, 700, "start") +
			(view.hasLink ? pill("JOIN", RED) : "") +
			titleBlock(ev.title, TEXT) +
			foot(timeLeft(untilLabel(msUntil, dayOffset), RED), RED, BG) +
			(flash ? flashBand(flash, BG) : "")
		);
	}

	if (running) {
		return (
			(unsure ? stripes() : "") +
			ring(BAND.running, fill) +
			text(21, 33, "NOW", 18, GREEN, 800, "start") +
			(view.hasLink ? pill("JOIN", GREEN) : "") +
			titleBlock(ev.title, TEXT) +
			foot(timeLeft(leftLabel(endMs - now), GREEN), GREEN, BG) +
			(flash ? flashBand(flash, BG) : "")
		);
	}

	// Later today, another day, soon or near: the clock at the top, the title
	// in the middle, the time left below it in the band's colour. More than an
	// hour out ("later") it is all grey, with an empty ring.
	const color = BAND[band];
	const when = dayOffset >= 1 ? clockLabel(ev.start, view.tz, true) : clockLabel(ev.start, view.tz, false);
	const time = timeLeft(untilLabel(msUntil, dayOffset), color);
	const topSize = [...when].length > 5 ? 16 : 18;
	return (
		(unsure ? stripes() : "") +
		ring(band === "later" ? null : BAND[band], fill) +
		text(21, 33, when, topSize, DIM, 700, "start") +
		(view.hasLink ? camera(color) : "") +
		titleBlock(ev.title, TEXT) +
		foot(time, BAND[band], BG) +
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
		case "no-data":
			return ring(null, 0) + figure("—", DIM) + band;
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

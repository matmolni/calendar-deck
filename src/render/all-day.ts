import { type AllDayEvent, isUnsure } from "../calendar/store.js";
import { dataUrl, esc, KEY } from "../lib/svg.js";
import {
	AMBER,
	BG,
	DIM,
	flashBand,
	type KeyFlash,
	type KeyMessageKind,
	keySvg,
	ring,
	stripes,
	text,
	TEXT,
	titleBlock,
	titleWidth,
	TRACK,
} from "./key.js";

/**
 * The All-Day key face, on the 144-unit canvas, in the Next Event key's frame
 * (the grey ring, the top row, the title in the middle) so the two kinds sit
 * well side by side. The top row says which day the key stands for; the
 * title of one of that day's all-day events fills the middle.
 *
 * Below the title, an event over several days has a bar of day blocks, this
 * day lit: blocks before it for the days it has run, after it for the days to
 * come, rounded right over where the event starts and ends. A one-day event
 * has its calendar there instead.
 *
 * A day with several events puts a dot per event down both sides of the
 * ring, the same one lit on each side: the first at the top, moving down with
 * each tap. The sides stop short of the dots with rounded ends. A day with nothing on it shows a faint calendar leaf with
 * the date.
 */

export type AllDayDayView = {
	kind: "day";
	/** "Today", "Tomorrow", "Friday", "Wed 16". */
	label: string;
	today: boolean;
	/** Day of the month. */
	date: number;
	/** The event shown, if the day has any. */
	event?: AllDayEvent;
	/** Its place among the day's events, from 0, and how many there are. */
	index: number;
	count: number;
	/** Days the event shown runs before this day, and after it. */
	before: number;
	after: number;
	/** The last good read, kept while the calendar can't be read. */
	stale: boolean;
};

export type AllDayView =
	| AllDayDayView
	/** A later key while there is no calendar data; the first key says why. */
	| { kind: "waiting"; label: string; today: boolean }
	/** The first key without calendar data: the Next Event key's message faces. */
	| { kind: KeyMessageKind };

/** Faint, for the empty day's leaf: just off the background, as the ring track is. */
const LEAF = "#454b55";
const LEAF_DATE = "#6b727c";

/** The day's name at the top left, smaller when it is long ("Wednesday"). */
function topRow(label: string, today: boolean): string {
	// Between the ring's rounded corners: x 21 to 123.
	const size = titleWidth(label, 18) <= 102 ? 18 : 16;
	return text(21, 33, label, size, today ? TEXT : DIM, 800, "start");
}

/** Unlit segments and day blocks: a grey well off the background and the ring track. */
const UNLIT = "#5b626d";
/** The lit segment of the ring's sides. */
const LIT_SIDE = "#c9ced6";

/** The ring's straight sides run from y 26 to 118, at x 5 and 139; dots centre on the key's middle. */
const SIDE_TOP = 26;
const SIDE_BOTTOM = 118;
const MID = 72;
/** As wide as the ring's stroke. */
const DOT = 6;
/** Centre to centre; closer when many events would leave no room for the side's ends. */
const DOT_PITCH = 12;
/** The most dots a side takes; a busier day shows first, last and the rest between. */
const MAX_DOTS = 7;

/**
 * Which of the day's events is shown, of how many: a dot per event down both
 * sides of the ring, centred on the key's middle, the shown one lit on both.
 * The side is cut where the dots are and its ends rounded like them, the gap
 * between a dot and the side's end the same as between two dots.
 *
 * Past MAX_DOTS events the side is dot, dash, dot: the first event's dot and
 * the last one's where the outermost of MAX_DOTS would be, and a grey dash
 * between them. For an event in between, a lit dot sits on the dash, as far
 * along it as the event is among those between.
 */
function pageSides(index: number, count: number): string {
	if (count < 2) return "";
	const slots = Math.min(count, MAX_DOTS);
	// Room for the dots, a gap and at least a rounded end each side.
	const pitch = Math.min(DOT_PITCH, (SIDE_BOTTOM - SIDE_TOP - DOT) / (slots + 1));
	const r = DOT / 2;
	const gap = pitch - DOT;
	const top = MID - (pitch * (slots - 1)) / 2;
	const bottom = MID + (pitch * (slots - 1)) / 2;
	const cap = DOT / 2;
	// A piece of track with round ends, its caps reaching from y1 - cap to y2 + cap.
	const piece = (x: number, y1: number, y2: number, color: string): string =>
		y2 > y1
			? `<path d="M${x} ${y1.toFixed(1)} V${y2.toFixed(1)}" stroke="${color}" stroke-width="${DOT}" stroke-linecap="round"/>`
			: "";
	const dot = (x: number, y: number, lit: boolean): string =>
		`<circle cx="${x}" cy="${y.toFixed(1)}" r="${r}" fill="${lit ? LIT_SIDE : UNLIT}"/>`;
	let out = "";
	for (const x of [5, 139]) {
		out += `<path d="M${x} ${SIDE_TOP} V${SIDE_BOTTOM}" stroke="${BG}" stroke-width="8"/>`;
		// From the corners, whose arcs the far caps sit under.
		out += piece(x, SIDE_TOP, top - r - gap - cap, TRACK) + piece(x, bottom + r + gap + cap, SIDE_BOTTOM, TRACK);
		if (count <= MAX_DOTS) {
			for (let k = 0; k < count; k++) out += dot(x, top + k * pitch, k === index);
		} else {
			// The dash's round ends hold a dot exactly: the lit one slides from one to the other.
			const from = top + r + gap + cap;
			const to = bottom - r - gap - cap;
			const middle = index > 0 && index < count - 1;
			out +=
				dot(x, top, index === 0) +
				piece(x, from, to, UNLIT) +
				(middle ? dot(x, from + ((to - from) * (index - 1)) / (count - 3), true) : "") +
				dot(x, bottom, index === count - 1);
		}
	}
	return out;
}

/** A rectangle with its own corner radius on the left and on the right. */
function block(x: number, y: number, w: number, h: number, left: number, right: number): string {
	const l = Math.min(left, h / 2, w / 2);
	const r = Math.min(right, h / 2, w / 2);
	const arc = (rad: number, dx: number, dy: number): string => `a${rad} ${rad} 0 0 1 ${dx} ${dy}`;
	return (
		`M${(x + l).toFixed(1)} ${y}` +
		`H${(x + w - r).toFixed(1)}` +
		arc(r, r, r) +
		`V${y + h - r}` +
		arc(r, -r, r) +
		`H${(x + l).toFixed(1)}` +
		arc(l, -l, -l) +
		`V${y + l}` +
		arc(l, l, -l) +
		"Z"
	);
}

/** Days shown either side of the lit one; a longer event fades where it goes on. */
const BAR_REACH = 3;
const BAR_Y = 117;
const BAR_H = 10;
/** Every block's corners; the event's first and last day are rounded right over. */
const BLOCK_R = 3;
const END_R = BAR_H / 2;

/**
 * The days of an event over several, as a bar of blocks with this day lit.
 * Every block has softly rounded corners; the ends where the event starts or
 * ends are rounded right over. Where it goes on past what fits, the end block
 * is faded and keeps the soft corners.
 */
function dayBar(before: number, after: number): string {
	const b = Math.min(before, BAR_REACH);
	const a = Math.min(after, BAR_REACH);
	const n = b + a + 1;
	const x0 = 22;
	const gap = 3;
	const w = (100 - gap * (n - 1)) / n;
	let out = "";
	for (let k = 0; k < n; k++) {
		const first = k === 0;
		const last = k === n - 1;
		const faded = (first && before > BAR_REACH) || (last && after > BAR_REACH);
		const left = first && before <= BAR_REACH ? END_R : BLOCK_R;
		const right = last && after <= BAR_REACH ? END_R : BLOCK_R;
		const d = block(x0 + k * (w + gap), BAR_Y, w, BAR_H, left, right);
		out += `<path d="${d}" fill="${k === b ? TEXT : UNLIT}"${faded ? ` fill-opacity="0.45"` : ""}/>`;
	}
	return out;
}

/** One dim line at the bottom, cut to fit between the ring's corners. */
function footnote(value: string, color = DIM): string {
	let line = value;
	while ([...line].length > 1 && titleWidth(line, 16) > 104) line = [...line].slice(0, -1).join("");
	if (line !== value) line = `${line.trimEnd()}…`;
	return text(72, 127, line, 16, color, 600);
}

/** A calendar leaf with the date in it, barely there: nothing on this day. */
function emptyLeaf(date: number): string {
	return (
		`<g fill="none" stroke="${LEAF}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">` +
		`<rect x="40" y="52" width="64" height="60" rx="10"/><path d="M40 68 H104 M57 45 V56 M87 45 V56"/></g>` +
		`<text x="72" y="102" font-family="sans-serif" font-size="28" font-weight="700" fill="${LEAF_DATE}" text-anchor="middle">${esc(String(date))}</text>`
	);
}

function dayFace(view: AllDayDayView, flash?: KeyFlash): string {
	const band = flash ? flashBand(flash, BG) : "";
	const ev = view.event;
	if (!ev) return ring(null, 0) + topRow(view.label, view.today) + emptyLeaf(view.date) + band;
	// The last good read, kept while the calendar can't be read: grey, with the word on the key.
	const foot = view.stale
		? footnote("STALE", AMBER)
		: view.before + view.after > 0
			? dayBar(view.before, view.after)
			: footnote(ev.calName ?? "");
	return (
		(isUnsure(ev) ? stripes() : "") +
		ring(null, 0) +
		pageSides(view.index, view.count) +
		topRow(view.label, view.today) +
		titleBlock(ev.title, view.stale ? DIM : TEXT) +
		foot +
		band
	);
}

/** The key image as SVG text, for tests and the icon generator. */
export function allDaySvg(view: AllDayView, flash?: KeyFlash): string {
	if (view.kind !== "day" && view.kind !== "waiting") return keySvg(view, flash);
	const body =
		view.kind === "day"
			? dayFace(view, flash)
			: ring(null, 0) + topRow(view.label, view.today) + text(72, 88, "—", 36, DIM, 800) + (flash ? flashBand(flash, BG) : "");
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${KEY} ${KEY}"><rect width="${KEY}" height="${KEY}" fill="${BG}"/>${body}</svg>`;
}

/** The key image as the base64 data URL setImage takes. */
export function allDayTile(view: AllDayView, flash?: KeyFlash): string {
	return dataUrl(allDaySvg(view, flash));
}

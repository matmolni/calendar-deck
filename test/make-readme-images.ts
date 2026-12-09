/**
 * Draws the pictures in README.md with the plugin's own renderers: the key
 * faces come from keySvg(), the dial from buildFeedback() laid out with
 * layouts/next-event.json. Rerun after changing how keys or the dial look:
 *
 *   npm run docs:images
 *
 * Needs rsvg-convert (brew install librsvg). rsvg is close to, not identical
 * to, the Qt renderer in the Stream Deck app: fonts differ slightly.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CalendarState, MergedEvent, Rsvp } from "../src/calendar/store.js";
import type { AllDayEvent } from "../src/calendar/store.js";
import { type AllDayDayView, allDaySvg } from "../src/render/all-day.js";
import { type KeyEventView, keySvg, type KeyView } from "../src/render/key.js";
import { buildFeedback, textWidth } from "../src/render/strip.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLUGIN = join(ROOT, "com.matmolni.calendar-deck.sdPlugin");
const OUT = join(ROOT, "docs", "images");

// A fixed moment, in a zone without an offset in March, so the pictures are
// the same on every machine: Monday 2 March 2026, 09:05.
const TZ = "Europe/London";
const NOW = Date.parse("2026-03-02T09:05:00Z");
const TODAY = Math.round(Date.parse("2026-03-02T00:00:00Z") / 1000);
const TEAMS = "https://teams.microsoft.com/l/meetup-join/19%3aexample%40thread.v2/0";

type EventOpts = { minutes?: number; link?: boolean; rsvp?: Rsvp; calName?: string; mergedCount?: number };

function event(inMinutes: number, title: string, opts: EventOpts = {}): MergedEvent {
	const start = Math.round(NOW / 1000) + Math.round(inMinutes * 60);
	return {
		id: `${title}-${inMinutes}`,
		title,
		start,
		end: start + (opts.minutes ?? 30) * 60,
		dayStart: TODAY + Math.floor((start - TODAY) / 86_400) * 86_400,
		availability: 0,
		status: 1,
		calId: "work",
		calName: opts.calName ?? "Work",
		location: "",
		urls: opts.link === false ? [] : [TEAMS],
		mergedCount: opts.mergedCount ?? 1,
		rsvp: opts.rsvp,
	};
}

function key(ev: MergedEvent, over: Partial<KeyEventView> = {}): KeyView {
	return { kind: "event", event: ev, now: NOW, todayStart: TODAY, tz: TZ, stale: false, hasLink: ev.urls.length > 0, ...over };
}

const esc = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const inner = (svg: string): string => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

const BG = "#16181d";
const LABEL = "#9aa1ab";
const FONT = `font-family="Helvetica Neue, Helvetica, Arial, sans-serif"`;

/** A row of keys on a dark panel, each with a caption under it. */
function keyRow(cells: ({ view: KeyView; label: string } | { svg: string; label: string })[]): string {
	const size = 144;
	const gap = 36;
	const pad = 20;
	const labelH = 30;
	const width = pad * 2 + cells.length * size + (cells.length - 1) * gap;
	const step = size + gap;
	const height = pad * 2 + size + labelH;
	let body = `<rect width="${width}" height="${height}" rx="18" fill="${BG}"/>`;
	body += `<defs><clipPath id="k"><rect width="${size}" height="${size}" rx="18"/></clipPath></defs>`;
	cells.forEach((cell, i) => {
		const { label } = cell;
		const x = pad + i * step;
		const svg = "svg" in cell ? cell.svg : keySvg(cell.view);
		body += `<g transform="translate(${x.toFixed(1)} ${pad})"><g clip-path="url(#k)">${inner(svg)}</g></g>`;
		body += `<text x="${(x + size / 2).toFixed(1)}" y="${pad + size + 22}" ${FONT} font-size="13" fill="${LABEL}" text-anchor="middle">${esc(label)}</text>`;
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

type LayoutItem = {
	key: string;
	type: "pixmap" | "text" | "bar";
	rect: [number, number, number, number];
	alignment?: "left" | "right" | "center";
	color?: string;
	font?: { size: number; weight: number };
	value?: unknown;
	enabled?: boolean;
	bar_bg_c?: string;
	bar_fill_c?: string;
};

const layout = (JSON.parse(readFileSync(join(PLUGIN, "layouts", "next-event.json"), "utf8")) as { items: LayoutItem[] }).items;
/** The layout's images, inlined: the signal backdrop and the unsure-invite stripes. */
const pixmap = (file: string): string => `data:image/png;base64,${readFileSync(join(PLUGIN, file)).toString("base64")}`;

/** Cuts text to the width of its cell, with an ellipsis, as the strip does. */
function fit(text: string, width: number, size: number): string {
	const fits = (t: string): boolean => textWidth(t, size) * 1.08 <= width;
	if (fits(text)) return text;
	let cut = [...text];
	while (cut.length > 1 && !fits(`${cut.join("")}…`)) cut = cut.slice(0, -1);
	return `${cut.join("")}…`;
}

/** One dial's 200×100 touch-strip segment, from the layout and a feedback payload. */
function strip(state: CalendarState, index = 0): string {
	const feedback = buildFeedback(state, index, NOW) as Record<string, Record<string, unknown> | undefined>;
	let out = `<rect width="200" height="100" fill="#000"/>`;
	for (const item of layout) {
		const fb = feedback[item.key] ?? {};
		const [x, y, w, h] = item.rect;
		if (item.type === "pixmap") {
			if ((fb.enabled ?? item.enabled) === true) out += `<image href="${pixmap(String(item.value))}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
		} else if (item.type === "text") {
			const value = String(fb.value ?? item.value ?? "");
			if (!value) continue;
			const size = item.font?.size ?? 14;
			const anchor = item.alignment === "right" ? "end" : item.alignment === "center" ? "middle" : "start";
			const tx = anchor === "end" ? x + w : anchor === "middle" ? x + w / 2 : x;
			const ty = y + h / 2 + size * 0.36;
			out += `<text x="${tx}" y="${ty.toFixed(1)}" ${FONT} font-size="${size}" font-weight="${item.font?.weight ?? 400}" fill="${String(fb.color ?? item.color)}" text-anchor="${anchor}">${esc(fit(value, w, size))}</text>`;
		} else if (item.type === "bar" && (fb.enabled ?? true) !== false) {
			const pct = Math.max(0, Math.min(100, Number(fb.value ?? item.value ?? 0)));
			const bh = 8;
			const by = y + (h - bh) / 2;
			out += `<rect x="${x}" y="${by}" width="${w}" height="${bh}" rx="${bh / 2}" fill="${String(fb.bar_bg_c ?? item.bar_bg_c)}"/>`;
			if (pct > 0) out += `<rect x="${x}" y="${by}" width="${((w * pct) / 100).toFixed(1)}" height="${bh}" rx="${bh / 2}" fill="${String(fb.bar_fill_c ?? item.bar_fill_c)}"/>`;
		}
	}
	return out;
}

/** Dials side by side: each strip segment above its knob, captioned. */
function dialRow(cells: { state: CalendarState; index?: number; label: string }[]): string {
	const pad = 20;
	const segW = 200;
	const gap = 18;
	const width = pad * 2 + cells.length * segW + (cells.length - 1) * gap;
	const height = pad + 100 + 70 + 34;
	let body = `<rect width="${width}" height="${height}" rx="18" fill="${BG}"/>`;
	body += `<defs><clipPath id="s"><rect width="200" height="100" rx="10"/></clipPath><radialGradient id="knob" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#4a4e57"/><stop offset="1" stop-color="#1d1f24"/></radialGradient></defs>`;
	cells.forEach(({ state, index, label }, i) => {
		const x = pad + i * (segW + gap);
		body += `<g transform="translate(${x} ${pad})"><g clip-path="url(#s)">${strip(state, index)}</g></g>`;
		body += `<circle cx="${x + 100}" cy="${pad + 100 + 38}" r="26" fill="url(#knob)" stroke="#2c2f36" stroke-width="2"/>`;
		body += `<text x="${x + 100}" y="${height - 14}" ${FONT} font-size="13" fill="${LABEL}" text-anchor="middle">${esc(label)}</text>`;
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

function ready(events: MergedEvent[]): CalendarState {
	return { kind: "ready", events, allDay: [], todayStart: TODAY, tz: TZ, stale: false, widened: false, lastProbeAt: NOW };
}

function write(name: string, svg: string): void {
	const svgFile = join(OUT, `${name}.svg`);
	writeFileSync(svgFile, svg);
	// Twice the size, shown at half in the README, so it stays sharp on retina screens.
	execFileSync("rsvg-convert", ["-z", "2", "-o", join(OUT, `${name}.png`), svgFile]);
	execFileSync("rm", [svgFile]);
	console.log(`wrote docs/images/${name}.png`);
}

mkdirSync(OUT, { recursive: true });

write(
	"keys-row",
	keyRow([
		{ view: key(event(1.5, "Sprint Review")), label: "next: starting soon" },
		{ view: key(event(25, "Design Crit", { link: false })), label: "the one after" },
		{ view: key(event(130, "1:1 with Lead")), label: "and after that" },
	]),
);

write(
	"key-countdown",
	keyRow([
		{ view: key(event(24 * 60 + 85, "Planning")), label: "tomorrow" },
		{ view: key(event(135, "1:1 with Lead")), label: "over an hour" },
		{ view: key(event(40, "Design Crit")), label: "within the hour" },
		{ view: key(event(20, "Retro")), label: "within 30 min" },
		{ view: key(event(8.5, "Standup")), label: "within 10 min" },
		{ view: key(event(1.5, "Sprint Review")), label: "last 2 min" },
		{ view: key(event(-12, "Ops Daily", { minutes: 45 })), label: "running" },
	]),
);

write(
	"key-overlap",
	keyRow([
		{ view: key(event(-20, "Ops Daily", { minutes: 60 })), label: "key 1" },
		{ view: key(event(-5, "Interview", { minutes: 45, link: false }), { more: 2 }), label: "key 2: two more running" },
	]),
);

write(
	"key-invitations",
	keyRow([
		{ view: key(event(40, "Design Crit", { rsvp: "accepted" })), label: "accepted" },
		{ view: key(event(40, "Design Crit", { rsvp: "tentative" })), label: "maybe" },
		{ view: key(event(40, "Design Crit", { rsvp: "pending" })), label: "not answered" },
	]),
);

/** An All-Day key on the day `offset` days from Monday 2 March. */
function allDayKey(offset: number, label: string, over: Partial<AllDayDayView> = {}): string {
	return allDaySvg({ kind: "day", label, today: offset === 0, date: 2 + offset, index: 0, count: 0, before: 0, after: 0, stale: false, ...over });
}
const allDayEvent = (title: string, calName: string): AllDayEvent => ({
	id: title,
	title,
	start: TODAY,
	end: TODAY + 86_400,
	availability: 1,
	calId: "home",
	calName,
});
const trip = allDayEvent("Berlin Trip", "Travel");

write(
	"all-day-row",
	keyRow([
		{ svg: allDayKey(0, "Today", { event: trip, count: 2, after: 2 }), label: "today: 1 of 2, tap for next" },
		{ svg: allDayKey(1, "Tomorrow", { event: trip, count: 1, before: 1, after: 1 }), label: "tomorrow" },
		{ svg: allDayKey(2, "Wednesday", { event: trip, count: 1, before: 2 }), label: "its last day" },
		{ svg: allDayKey(3, "Thursday"), label: "nothing on" },
		{ svg: allDayKey(4, "Friday", { event: allDayEvent("Sam's birthday", "Birthdays"), count: 1 }), label: "Friday" },
	]),
);

write(
	"dial",
	dialRow([
		{ state: ready([event(130, "1:1 with Lead", { calName: "Work" })]), label: "next event" },
		{ state: ready([event(8.5, "Sprint Review", { calName: "Team", mergedCount: 8 })]), label: "within 10 min" },
		{ state: ready([event(-0.5, "Sprint Review", { calName: "Team" })]), label: "just started" },
		{ state: ready([event(-12, "Ops Daily", { minutes: 45, calName: "Work" })]), label: "running" },
	]),
);

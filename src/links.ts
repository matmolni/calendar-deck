import type { Config, RawEvent } from "./calendar/store.js";

export type MeetingLink = {
	/** The web link: what was picked, and what the browser opens. */
	url: string;
	/** The same meeting in its desktop app, for services that have one. */
	appUrl?: string;
	/** Where the link came from, for logging and for the "no link" decision. */
	kind: "join" | "extra-host" | "location" | "notes" | "room";
};

/**
 * A server channel (often a voice channel) or a DM, as Discord's "Copy Link"
 * gives it. Invites (discord.gg) are left alone: they also invite to the server.
 */
const DISCORD_CHANNEL = /^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/((?:\d+|@me)\/\d+(?:\/\d+)?)\/?(?:[?#].*)?$/i;

/** A meeting by its numeric ID. Personal links (/my/name) have no app form. */
const ZOOM_MEETING = /^https?:\/\/([\w.-]*zoom\.(?:us|com))\/j\/(\d{9,12})\/?(\?[^#]*)?(?:#.*)?$/i;

const TEAMS_MEETING = /^https?:\/\/teams\.microsoft\.com(\/(?:l\/meetup-join|meet)\/.+)$/i;

/**
 * Opened as https, a meeting link goes through the browser, which then asks to
 * hand over to the app. The app's own scheme goes straight to the meeting. None
 * of these joins by itself: Discord shows the channel, Zoom and Teams their
 * join screen as they would from the browser.
 *
 * - Discord: what discord.com's own "Open in app" opens; undocumented.
 *   Tried on a real voice channel.
 * - Zoom: Zoom's Client URL Schemes (confno required, pwd when there is one).
 *   Not yet tried on a real meeting.
 * - Teams: Microsoft's msteams: handler takes the path after the host
 *   (never "msteams:https://…"); a meeting join is not spelled out there.
 *   Tried on a real /meet/ link; /l/meetup-join/ not yet.
 */
function appUrl(url: string): string | undefined {
	const discord = DISCORD_CHANNEL.exec(url);
	if (discord) return `discord://-/channels/${discord[1]}`;
	const zoom = ZOOM_MEETING.exec(url);
	if (zoom) {
		const pwd = new URLSearchParams(zoom[3] ?? "").get("pwd");
		return `zoommtg://${zoom[1]!.toLowerCase()}/join?action=join&confno=${zoom[2]}${pwd ? `&pwd=${encodeURIComponent(pwd)}` : ""}`;
	}
	const teams = TEAMS_MEETING.exec(url);
	if (teams) return `msteams:${teams[1]}`;
	return undefined;
}

/**
 * Held this long, a join goes to the browser: a key opens the app first and
 * the browser too once reached, a dial released after it skips the app.
 */
export const WEB_HOLD_MS = 2_000;

export type Openers = {
	/** Stream Deck's openUrl: it drops non-web schemes as unknown deep links of its own. */
	web(url: string): Promise<void>;
	/** macOS open: false when no installed app handles the scheme. */
	app(url: string): Promise<boolean>;
};

/**
 * The app when the service has one and it is installed, else the browser.
 * `web` skips the app: the long hold that asks for the browser.
 */
export async function openMeetingLink(link: MeetingLink, open: Openers, web = false): Promise<"app" | "web"> {
	if (link.appUrl && !web && (await open.app(link.appUrl))) return "app";
	await open.web(link.url);
	return "web";
}

/** Applied first — these are never a join link. */
const DENY: RegExp[] = [
	/^https?:\/\/aka\.ms\//i,
	/^https?:\/\/(support|learn)\.(google|microsoft)\.com\//i,
	/^https?:\/\/teams\.microsoft\.com\/meetingOptions/i,
	/^https?:\/\/[\w.-]*zoom\.us\/(download|signin|profile)/i,
	/^https?:\/\/tel\.meet\//i,
	/^https?:\/\/(calendar\.google\.com|github\.com)\//i,
	/\.(ics|pdf|png|jpe?g|docx?)(\?|$)/i,
];

/**
 * Tier 1 — confident join links, score 100. Order within the tier breaks ties,
 * so Teams /meet/ outranks Teams /l/meetup-join/.
 *
 * Self-hosted instances cannot be guessed from a URL — a company Jitsi at
 * meet.example.com looks like any other link. Those belong in the `extraHosts`
 * setting, which scores 80 and so outranks anything merely found in the notes.
 */
const JOIN: RegExp[] = [
	/^https?:\/\/[\w.-]*\.?zoom\.(us|com)\/(j|w|s|my)\//i,
	/^https?:\/\/teams\.microsoft\.com\/(meet|l\/meetup-join|dl\/launcher)\//i,
	/^https?:\/\/teams\.live\.com\/meet\//i,
	/^https?:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i,
	/^https?:\/\/[\w.-]+\.webex\.com\/(meet|join|[\w.-]+\/j\.php)/i,
	/^https?:\/\/meet\.opentalk\.eu\/.+/i,
	/^https?:\/\/(meet\.jit\.si|jitsi\.[\w.-]+)\/.+/i,
	/^https?:\/\/whereby\.com\/.+/i,
	/^https?:\/\/[\w.-]*\.?(gotomeeting|gotomeet)\.(com|me)\//i,
	/^https?:\/\/[\w.-]*\.?(bluejeans\.com|chime\.aws)\//i,
	/^https?:\/\/app\.livestorm\.co\/[^/]+\/.+/i,
	DISCORD_CHANNEL,
];

/** A bare Jitsi room path with no host, e.g. "/DevDaily". */
const BARE_ROOM = /^\/[A-Za-z0-9_-]{2,}$/;

function hostOf(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return "";
	}
}

/**
 * Scoring, not first-match: a single Teams invite's notes contain three
 * teams.microsoft.com URLs and /meetingOptions/ comes before the real one.
 */
export function pickMeetingLink(ev: Pick<RawEvent, "urls" | "location">, cfg: Config): MeetingLink | null {
	const extras = cfg.extraHosts.map((h) => h.trim().toLowerCase()).filter(Boolean);
	const inLocation = new Set(ev.location.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []);

	type Candidate = { url: string; kind: MeetingLink["kind"]; score: number; rank: number };
	let best: Candidate | null = null;

	for (const [position, url] of ev.urls.entries()) {
		if (DENY.some((re) => re.test(url))) continue;

		const joinRank = JOIN.findIndex((re) => re.test(url));
		let score: number;
		let kind: MeetingLink["kind"];
		if (joinRank >= 0) {
			score = 100;
			kind = "join";
		} else if (extras.includes(hostOf(url))) {
			score = 80;
			kind = "extra-host";
		} else if (inLocation.has(url)) {
			score = 40;
			kind = "location";
		} else {
			score = 10;
			kind = "notes";
		}

		// Tie-break: tier order first, then location over notes, then position.
		const rank = (joinRank >= 0 ? joinRank : 99) * 1000 + (inLocation.has(url) ? 0 : 100) + position;
		if (!best || score > best.score || (score === best.score && rank < best.rank)) {
			best = { url, kind, score, rank };
		}
	}

	if (best) {
		const app = appUrl(best.url);
		return app ? { url: best.url, appUrl: app, kind: best.kind } : { url: best.url, kind: best.kind };
	}

	// The bare-room rule: location is just "/DevDaily" and there is no URL
	// anywhere in the event. One setting turns those into one-press joins.
	const loc = ev.location.trim();
	if (cfg.roomBaseUrl && BARE_ROOM.test(loc)) {
		return { url: cfg.roomBaseUrl.replace(/\/+$/, "") + loc, kind: "room" };
	}

	return null;
}

/**
 * A link as it may appear in the log: without its query or fragment, where
 * meeting passcodes (Zoom's pwd=) and tokens live. Logs are what people
 * attach to bug reports.
 */
export function loggable(url: string): string {
	const cut = url.search(/[?#]/);
	return cut < 0 ? url : `${url.slice(0, cut)}?…`;
}

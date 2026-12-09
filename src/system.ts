import { execFile } from "node:child_process";
import { loggable } from "./links.js";

/**
 * Side effects on the person's Mac: opening apps and System Settings, playing
 * a sound. With CALENDAR_DECK_SANDBOX=1 (the e2e run) they are logged instead,
 * so tests never open Calendar.app or make noise. Absolute paths throughout:
 * plugins run with a minimal, launchd-like PATH.
 */
const SANDBOX = process.env.CALENDAR_DECK_SANDBOX === "1";

export const PRIVACY_PANE = "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars";
const SOUNDS_DIR = "/System/Library/Sounds";

/**
 * The person's default calendar app: the one Calendar's own "Default calendar
 * app" setting picks, which macOS records as the handler of webcal: links.
 * Prints its path and bundle id on two lines, or nothing when no app claims the scheme.
 */
const DEFAULT_CALENDAR_APP = `ObjC.import("AppKit");
var u = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("webcal://"));
u.isNil() ? "" : u.path.js + "\\n" + ($.NSBundle.bundleWithURL(u).bundleIdentifier.js || "");`;

const APPLE_CALENDAR = "com.apple.iCal";

/**
 * Calendar's own link to an event: it opens with the event selected and its
 * details shown. Undocumented; tried on macOS 27 (see calendarEventId in the
 * key controller for which events it can reach). The id's ":", "/" and "@"
 * must stay as they are.
 */
export function calendarEventUrl(eventId: string): string {
	const path = encodeURI(eventId).replace(/[?#]/g, (c) => encodeURIComponent(c));
	return `ical://ekevent/${path}?method=show&options=more`;
}

type Log = { error(message: string, ...rest: unknown[]): unknown; info(message: string, ...rest: unknown[]): unknown };

export type System = {
	open(target: string): void;
	/**
	 * Open an app link (discord:, zoommtg:, msteams:). False when it could not
	 * be opened, which for these means no installed app handles the scheme.
	 */
	openApp(url: string): Promise<boolean>;
	/**
	 * Open the default calendar app (see DEFAULT_CALENDAR_APP), else Calendar.
	 * When that is Calendar and an event id is given, on that event.
	 */
	openCalendar(eventId?: string): void;
	/** Open an app by name or path; false when there is no such app. */
	launchApp(name: string): Promise<boolean>;
	play(soundName: string): void;
};

export function macSystem(log: Log): System {
	const run = (file: string, args: string[]): void => {
		if (SANDBOX) {
			log.info(`sandbox: not running ${file} ${args.map(loggable).join(" ")}`);
			return;
		}
		execFile(file, args, (err) => {
			if (err) log.error(`${file} ${args.map(loggable).join(" ")} failed`, err);
		});
	};
	/** `open` with these arguments; false when it failed, which means nothing opened. */
	const tryOpen = (args: string[]): Promise<boolean> => {
		// The sandbox acts as if every app were installed, so e2e can hold past
		// the app open to the browser one.
		if (SANDBOX) {
			log.info(`sandbox: not opening ${args.map(loggable).join(" ")}`);
			return Promise.resolve(true);
		}
		return new Promise((resolve) => {
			execFile("/usr/bin/open", args, (err) => {
				if (err) log.info(`nothing opened ${args.map(loggable).join(" ")}`);
				resolve(!err);
			});
		});
	};
	return {
		open: (target) => run("/usr/bin/open", [target]),
		openApp: (url) => tryOpen([url]),
		openCalendar: (eventId) => {
			if (SANDBOX) {
				log.info(`sandbox: not opening the default calendar app${eventId ? ` on ${eventId}` : ""}`);
				return;
			}
			execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", DEFAULT_CALENDAR_APP], async (err, stdout) => {
				if (err) log.error("looking up the default calendar app failed", err);
				const [app = "", bundleId = ""] = err ? [] : String(stdout).trim().split("\n");
				if (eventId && (bundleId === APPLE_CALENDAR || !app) && (await tryOpen([calendarEventUrl(eventId)]))) return;
				if (app && (await tryOpen(["-a", app]))) return;
				run("/usr/bin/open", ["-a", "Calendar"]);
			});
		},
		// A name from settings becomes a process argument: never let it read as an option.
		launchApp: (name) => (name.startsWith("-") ? Promise.resolve(false) : tryOpen(["-a", name])),
		play: (name) => {
			// The name comes from settings and becomes a process argument: keep it a bare file name.
			const safe = /^[A-Za-z0-9 _-]{1,40}$/.test(name) ? name : "Ping";
			run("/usr/bin/afplay", [`${SOUNDS_DIR}/${safe}.aiff`]);
		},
	};
}

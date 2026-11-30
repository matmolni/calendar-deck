import { execFile } from "node:child_process";

/**
 * Side effects on the person's Mac: opening apps and System Settings, playing
 * a sound. With CALENDAR_DECK_SANDBOX=1 (the e2e run) they are logged instead,
 * so tests never open Calendar.app or make noise. Absolute paths throughout:
 * plugins run with a minimal, launchd-like PATH.
 */
const SANDBOX = process.env.CALENDAR_DECK_SANDBOX === "1";

export const PRIVACY_PANE = "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars";
const SOUNDS_DIR = "/System/Library/Sounds";

type Log = { error(message: string, ...rest: unknown[]): unknown; info(message: string, ...rest: unknown[]): unknown };

export type System = {
	open(target: string): void;
	openCalendar(): void;
	play(soundName: string): void;
};

export function macSystem(log: Log): System {
	const run = (file: string, args: string[]): void => {
		if (SANDBOX) {
			log.info(`sandbox: not running ${file} ${args.join(" ")}`);
			return;
		}
		execFile(file, args, (err) => {
			if (err) log.error(`${file} ${args.join(" ")} failed`, err);
		});
	};
	return {
		open: (target) => run("/usr/bin/open", [target]),
		openCalendar: () => run("/usr/bin/open", ["-a", "Calendar"]),
		play: (name) => {
			// The name comes from settings and becomes a process argument: keep it a bare file name.
			const safe = /^[A-Za-z0-9 _-]{1,40}$/.test(name) ? name : "Ping";
			run("/usr/bin/afplay", [`${SOUNDS_DIR}/${safe}.aiff`]);
		},
	};
}

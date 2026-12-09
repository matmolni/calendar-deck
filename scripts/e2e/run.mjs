/**
 * End-to-end run of the built plugin against a fake Stream Deck host
 * (fake-streamdeck.mjs): no device, no Elgato app, no human. It starts the
 * bundle exactly as Stream Deck does, places keys and a dial, presses and
 * holds keys, and checks what the plugin sends back. Boards of the key faces
 * are rendered to e2e-out/ as PNGs when rsvg-convert is installed.
 *
 *   npm run e2e
 *
 * The plugin runs with CALENDAR_DECK_SANDBOX=1: it never starts osascript, so
 * it neither reads the real calendar nor raises the permission prompt, and it
 * never opens apps or plays sounds. Events come from the fixture deep links.
 *
 * Env: E2E_NODE (node for the plugin; default the Elgato app's bundled Node
 * if present, else this one), E2E_OUT (artifacts, default e2e-out/).
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FakeStreamDeck, sleep, STREAM_DECK_15 } from "./fake-streamdeck.mjs";
import { renderBoard } from "./render-board.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLUGIN_SRC = join(
	REPO,
	readdirSync(REPO).find((name) => name.endsWith(".sdPlugin")),
);
const MANIFEST = JSON.parse(readFileSync(join(PLUGIN_SRC, "manifest.json"), "utf8"));
const KEY_UUID = `${MANIFEST.UUID}.key`;
const DIAL_UUID = `${MANIFEST.UUID}.dial`;
const ALL_DAY_UUID = `${MANIFEST.UUID}.allday`;

/** A Stream Deck + as the Elgato app reports it: eight keys and four dials. */
const STREAM_DECK_PLUS = { id: "E2E00000000000000000000000000PLUS", name: "Stream Deck +", size: { columns: 4, rows: 2 }, type: 7 };

const out = resolve(process.env.E2E_OUT ?? join(REPO, "e2e-out"));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
mkdirSync(join(REPO, ".e2e"), { recursive: true });
const root = mkdtempSync(join(REPO, ".e2e", "r"));

const results = [];
function check(name, ok, detail = "") {
	results.push({ name, ok: Boolean(ok), detail });
	console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}
async function phase(name, fn) {
	console.log(`----  ${name}`);
	try {
		await fn();
	} catch (err) {
		check(`phase ${name} completed`, false, String(err?.message ?? err));
	}
}

/** The Node the Elgato app would run the plugin on, when it is installed. */
function elgatoNode() {
	const base = join(homedir(), "Library", "Application Support", "com.elgato.StreamDeck", "NodeJS");
	try {
		const major = `${MANIFEST.Nodejs?.Version ?? "24"}.`;
		const latest = readdirSync(base)
			.filter((v) => v.startsWith(major))
			.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
			.at(-1);
		const bin = latest && join(base, latest, "node");
		return bin && existsSync(bin) ? bin : undefined;
	} catch {
		return undefined;
	}
}

function hasRsvg() {
	try {
		execFileSync("rsvg-convert", ["--version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

// Stage the bundle like an installed plugin, never touching the source folder.
const pluginDir = join(root, `${MANIFEST.UUID}.sdPlugin`);
cpSync(PLUGIN_SRC, pluginDir, { recursive: true, filter: (src) => !/\/logs(\/|$)/.test(src.slice(PLUGIN_SRC.length)) });
if (!existsSync(join(pluginDir, MANIFEST.CodePath))) {
	throw new Error(`no ${MANIFEST.CodePath} in ${PLUGIN_SRC}; run npm run build first`);
}

const host = new FakeStreamDeck({
	pluginDir,
	nodeBin: process.env.E2E_NODE ?? elgatoNode() ?? process.execPath,
	nodeArgs: ["--no-global-search-paths", "--enable-source-maps"],
	// A launchd-like minimal environment, as the Elgato app gives plugins.
	env: {
		HOME: homedir(),
		PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
		TMPDIR: process.env.TMPDIR ?? "/tmp",
		CALENDAR_DECK_SANDBOX: "1",
	},
	devices: [STREAM_DECK_15, STREAM_DECK_PLUS],
});
const text = (context) => host.image(context)?.text ?? "";
/** Each of `words` on the key; a title may wrap over several lines. */
const shows = (context, words) =>
	words.every((w) =>
		new RegExp(`>${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").split(" ").join("(?: |</text><text[^>]*>)")}<`).test(text(context)),
	);
const fixture = (name) => host.send({ event: "didReceiveDeepLink", payload: { url: `/fixture=${name}` } });
const openUrls = () => host.messagesFromPlugin("openUrl");

/** Settings of an already configured key: one calendar (fixtures show on any), the default filters. */
const SET = { configured: true, selectionVersion: 2, calendarIds: ["work"] };
/** Same events, different filter: a row of its own. */
const OTHER = { ...SET, hideFree: false };

// The row k1–k3 is placed out of order on purpose; position decides, not placement.
const KEYS = [
	{ context: "k3", column: 3, row: 0, settings: SET },
	{ context: "k1", column: 1, row: 0, settings: SET },
	{ context: "k2", column: 2, row: 0, settings: SET },
	{ context: "solo", column: 0, row: 2, settings: OTHER },
];
const board = (name, title) => {
	if (!hasRsvg()) return;
	const cells = [...host.placed]
		.filter(([, p]) => p.device === STREAM_DECK_15.id && p.controller === "Keypad")
		.map(([context, p]) => ({ column: p.coordinates.column, row: p.coordinates.row, svg: text(context) }));
	renderBoard({ columns: 5, rows: 3, cells, title, svgFile: join(out, `${name}.svg`), pngFile: join(out, `${name}.png`) });
	console.log(`      board: ${join(out, `${name}.png`)}`);
};

try {
	await host.start();

	await phase("keys appear without calendar access", async () => {
		for (const k of KEYS) {
			host.willAppear({ context: k.context, action: KEY_UUID, coordinates: { column: k.column, row: k.row }, settings: k.settings });
		}
		host.willAppear({ context: "plus-key", action: KEY_UUID, coordinates: { column: 0, row: 0 }, settings: SET, device: STREAM_DECK_PLUS.id });
		host.willAppear({ context: "dial", action: DIAL_UUID, coordinates: { column: 0, row: 0 }, settings: SET, controller: "Encoder", device: STREAM_DECK_PLUS.id });
		await host.waitFor(() => text("k1") && text("k3"), 5000, "first images");
		await host.waitFor(() => shows("k1", ["Hold to", "allow"]), 5000, "the consent prompt");
		check("the first key of the row asks to be held for access", shows("k1", ["Hold to", "allow"]));
		check("the rest of the row stays quiet", ["k2", "k3"].every((k) => shows(k, ["—"]) && !shows(k, ["no more"]) && !shows(k, ["Hold to"])));
		board("01-no-access", "no calendar access yet");
	});

	await phase("a row of keys counts off the calendar", async () => {
		fixture("sequence");
		await host.waitFor(() => shows("k1", ["Sprint", "Review"]), 5000, "events");
		await host.waitFor(() => text("k3").includes("1:1 with"), 3000, "third event");
		check("first key: the next event", shows("k1", ["Sprint", "Review"]));
		check("second key: the one after", shows("k2", ["Design Crit"]));
		check("third key: the one after that", text("k3").includes("1:1 with"), text("k3").match(/>[^<>]{3,}</g)?.join(" "));
		check("the imminent event turns its key red", text("k1").includes('fill="#f23f43"'));
		check("a key with other filters starts its own row", shows("solo", ["Sprint", "Review"]));
		check("a key on another device starts its own row", shows("plus-key", ["Sprint", "Review"]));
		board("02-sequence", "fixture=sequence: red, amber, calm");
	});

	await phase("moving a key re-orders the row", async () => {
		host.willDisappear("k1");
		host.willAppear({ context: "k1", action: KEY_UUID, coordinates: { column: 4, row: 0 }, settings: SET });
		await host.waitFor(() => shows("k2", ["Sprint", "Review"]), 3000, "k2 first");
		check("the leftmost key now shows the next event", shows("k2", ["Sprint", "Review"]));
		check("the moved key, now last, shows the third", text("k1").includes("1:1 with"));
		board("03-moved", "k1 moved to the end of the row");
	});

	await phase("a tap opens the calendar app, a hold joins", async () => {
		const before = openUrls().length;
		await host.press("k2", 80);
		await host.waitFor(() => shows("k2", ["OPENING"]), 3000, "OPENING");
		check("a tap says OPENING", shows("k2", ["OPENING"]));
		board("04-tap", "tap on the first key");
		await sleep(700);
		check("a tap joins nothing", openUrls().length === before, `${openUrls().length - before} openUrl`);

		// The sandbox acts as if the Teams app were installed: a hold opens it
		// there (logged, not run), and the browser only when held on.
		await host.press("k2", 1200);
		await host.waitFor(() => shows("k2", ["JOINING"]), 3000, "JOINING");
		check("the key confirms with JOINING", shows("k2", ["JOINING"]));
		board("04a-joining", "hold on the first key");
		await sleep(300);
		check("a hold with the app installed leaves the browser alone", openUrls().length === before, `${openUrls().length - before} openUrl`);

		await sleep(1600); // the JOINING flash runs out
		await host.press("k2", 2600);
		await host.waitFor(() => openUrls().length > before, 3000, "openUrl");
		const sent = openUrls().at(-1);
		check("holding on opens the meeting in the browser, through Stream Deck", /^https:\/\/teams\.microsoft\.com\/l\/meetup-join/.test(sent?.msg.payload?.url ?? ""), sent?.msg.payload?.url);
		const released = host.log.filter((e) => e.dir === "out" && e.msg.event === "keyUp" && e.msg.context === "k2").at(-1);
		check("the browser opens before the key is let go", sent && released && sent.t < released.t, `open at ${sent?.t} ms, key-up at ${released?.t} ms`);
		check("the key says BROWSER", shows("k2", ["BROWSER"]));
		board("04b-browser", "long hold on the first key");

		const n = openUrls().length;
		await host.press("k3", 900);
		await host.waitFor(() => shows("k3", ["NO LINK"]), 3000, "NO LINK");
		check("holding a key without a link says so and opens no URL", openUrls().length === n && shows("k3", ["NO LINK"]));
	});

	await phase("countdowns tick, still keys are left alone", async () => {
		await sleep(2000); // let the flashes run out
		const fast = host.imageCounts.get("k2");
		const slow = host.imageCounts.get("k1");
		await sleep(3200);
		check("a key counting minutes is not repainted every second", host.imageCounts.get("k2") - fast <= 1, `${fast} → ${host.imageCounts.get("k2")}`);
		check("a key two hours out is not repainted", host.imageCounts.get("k1") === slow, `${slow} → ${host.imageCounts.get("k1")}`);
	});

	await phase("the last seconds count down and flash", async () => {
		fixture("final");
		const first = () => ["k1", "k2", "k3"].find((c) => shows(c, ["Sprint Review"]));
		await host.waitFor(() => first() && /> ?sec</.test(text(first())), 3000, "final fixture");
		const k = first();
		const before = host.imageCounts.get(k);
		await sleep(2200);
		check("the last half minute counts seconds", host.imageCounts.get(k) - before >= 2, `${before} → ${host.imageCounts.get(k)}`);
		// Jump to the last ten seconds and watch the key alternate.
		host.send({ event: "didReceiveDeepLink", payload: { url: "/clock=+00:00:12" } });
		const seen = new Set();
		for (let i = 0; i < 16; i++) {
			seen.add(text(k).includes('<rect width="144" height="144" fill="#f23f43"/>') ? "lit" : "dark");
			await sleep(100);
		}
		check("in the last ten seconds the key flashes red and dark", seen.has("lit") && seen.has("dark"), [...seen].join(","));
		host.send({ event: "didReceiveDeepLink", payload: { url: "/clock=reset" } });
		await sleep(300);
	});

	await phase("a running event", async () => {
		fixture("running");
		await host.waitFor(() => shows("k2", ["NOW"]), 3000, "NOW");
		check("the first key says NOW and the time left", shows("k2", ["NOW"]) && /> ?left</.test(text("k2")));
		check("the next key shows the event after it", text("k3").includes(">Refinement<"));
		const dialShows = (title) =>
			host
				.messagesFromPlugin("setFeedback")
				.some((m) => m.msg.context === "dial" && JSON.stringify(m.msg.payload).includes(title));
		await host.waitFor(() => dialShows("Ops Daily"), 3000, "the dial");
		check("the dial still renders, the same event", dialShows("Ops Daily"));
		board("05-running", "fixture=running");
	});

	await phase("the dial: a tap on the strip opens the calendar app, a push without a link opens nothing", async () => {
		const dialShows = (text) =>
			host
				.messagesFromPlugin("setFeedback")
				.some((m) => m.msg.context === "dial" && JSON.stringify(m.msg.payload).includes(text));
		fixture("sequence");
		await host.waitFor(() => dialShows("Sprint Review"), 3000, "the dial on the sequence");
		const before = openUrls().length;
		host.touchTap("dial");
		await host.waitFor(() => dialShows("Opening…"), 3000, "Opening…");
		check("a tap on the strip says Opening…", dialShows("Opening…"));
		check("and joins nothing", openUrls().length === before, `${openUrls().length - before} openUrl`);

		host.rotate("dial", 2);
		await host.waitFor(() => dialShows("1:1 with"), 3000, "browsed to the third event");
		await sleep(900); // past the dial's press debounce
		await host.push("dial");
		await host.waitFor(() => dialShows("No link"), 3000, "No link");
		check("pushing on an event without a link says so", dialShows("No link"));
		check("and opens nothing", openUrls().length === before, `${openUrls().length - before} openUrl`);
	});

	await phase("overlapping events and unsure invitations", async () => {
		fixture("overlap");
		await host.waitFor(() => shows("k3", ["Vendor Call"]) && text("k1").includes(">+1<"), 3000, "overlap fixture");
		const plus = (c) => text(c).match(/>\+(\d+)</)?.[1];
		check("a row of three shows the first three running events", shows("k3", ["Vendor Call"]) && shows("k1", ["Interview"]));
		check("its last key counts the one it has no room for", plus("k1") === "1", plus("k1"));
		check("the other keys in the row carry no count", !plus("k2") && !plus("k3"));
		check("a single key counts every running event it hides", plus("solo") === "3", plus("solo"));
		check("an unanswered invitation is striped", text("k3").includes("M-135 144L9 0"));
		check("an accepted one is not", !text("k2").includes("M-135 144L9 0"));
		check("a declined invitation shows nowhere", ["k1", "k2", "k3", "solo", "plus-key"].every((c) => !text(c).includes("Board Prep")));
		board("06-overlap", "fixture=overlap: four running, one unanswered; +1 on the row's last key");
	});

	await phase("the calendar picker can set a whole row", async () => {
		host.propertyInspectorDidAppear("k2");
		await host.waitFor(() => host.messagesFromPlugin("sendToPropertyInspector").length > 0, 3000, "calendars for the inspector");
		const sent = host.messagesFromPlugin("sendToPropertyInspector").at(-1)?.msg.payload;
		check("the inspector learns the key is in a row of 3", sent?.rowSize === 3, JSON.stringify(sent));

		host.sendToPlugin("k2", { event: "applyToRow", calendarIds: ["work", "team"] });
		await host.waitFor(() => host.settings.get("k3")?.calendarIds?.length === 2, 3000, "row settings saved");
		const ids = (c) => JSON.stringify(host.settings.get(c)?.calendarIds);
		check("every key in the row gets the calendars", ["k1", "k2", "k3"].every((c) => ids(c) === '["work","team"]'), ["k1", "k2", "k3"].map(ids).join(" "));
		check("a key in another row keeps its own", ids("solo") === '["work"]', ids("solo"));
		check("the inspector learns how many keys the page has", sent?.pageSize === 4 && sent?.position === 1, JSON.stringify(sent));
	});

	await phase("a new key joins the row; the page can be made one row", async () => {
		host.willAppear({ context: "fresh", action: KEY_UUID, coordinates: { column: 0, row: 0 }, settings: {} });
		await host.waitFor(() => host.settings.get("fresh")?.calendarIds?.length === 2, 3000, "new key settings");
		const ids = (c) => JSON.stringify(host.settings.get(c)?.calendarIds);
		check("a key placed beside the row takes its settings", ids("fresh") === '["work","team"]', ids("fresh"));

		host.propertyInspectorDidAppear("solo");
		host.sendToPlugin("solo", { event: "syncPage" });
		await host.waitFor(
			() => host.messagesFromPlugin("sendToPropertyInspector").some((m) => m.msg.payload?.event === "placement"),
			3000,
			"placement after the sync",
		);
		const placement = host.messagesFromPlugin("sendToPropertyInspector").filter((m) => m.msg.payload?.event === "placement").at(-1)?.msg.payload;
		check("copying to the page gives every key on it these settings", ["k1", "k2", "k3", "fresh"].every((c) => ids(c) === '["work"]' && host.settings.get(c)?.hideFree === false), ["k1", "k2", "k3", "fresh"].map(ids).join(" "));
		check("so the whole page is one row", placement?.rowSize === 5 && placement?.pageSize === 5, JSON.stringify(placement));
		check("a key on another device is left alone", host.settings.get("plus-key")?.hideFree !== false);
	});

	await phase("a sound or filter change in one key's inspector reaches its whole row", async () => {
		host.inspectorSetSettings("k3", { ...host.settings.get("k3"), sound: false, dedupe: false });
		await host.waitFor(() => host.settings.get("fresh")?.sound === false, 3000, "row settings");
		const row = ["k1", "k2", "fresh", "solo"];
		check("every key in the row takes the change", row.every((c) => host.settings.get(c)?.sound === false && host.settings.get(c)?.dedupe === false), row.map((c) => `${c}:${host.settings.get(c)?.sound}`).join(" "));
		check("a key on another device keeps its own", host.settings.get("plus-key")?.sound !== false);
	});

	await phase("all-day keys count off days", async () => {
		// The middle row of the deck, placed right to left: position decides.
		for (let column = 4; column >= 0; column--) {
			host.willAppear({ context: `ad${column}`, action: ALL_DAY_UUID, coordinates: { column, row: 1 }, settings: SET });
		}
		fixture("allday");
		await host.waitFor(() => shows("ad0", ["Christmas", "Market"]), 5000, "all-day events");
		const day = (n) => {
			const d = new Date();
			d.setHours(0, 0, 0, 0);
			d.setDate(d.getDate() + n);
			return d;
		};
		const weekday = (n) => new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(day(n));
		/** The day bar: "x" for the day shown, "-" for the event's other days. */
		const dayBar = (c) => [...text(c).matchAll(/<path d="M[\d.]+ 117[^"]*" fill="([^"]+)"/g)].map((m) => (m[1] === "#f2f4f7" ? "x" : "-")).join("");
		/** Which event the ring's sides mark: "1/3". */
		const page = (c) => {
			const segs = [...text(c).matchAll(/<circle cx="5" cy="[\d.]+" r="[\d.]+" fill="([^"]+)"/g)].map((m) => m[1]);
			return segs.length ? `${segs.indexOf("#c9ced6") + 1}/${segs.length}` : "";
		};
		check("the first key is today, its sides marking which of three events it shows", shows("ad0", ["Today"]) && page("ad0") === "1/3", page("ad0"));
		check("no key shows a date beside its day", !/text-anchor="end">\d+</.test(["ad0", "ad1", "ad3"].map(text).join("")));
		check("the second is tomorrow, the last of its one event's three days", shows("ad1", ["Tomorrow"]) && shows("ad1", ["Christmas Market"]) && dayBar("ad1") === "--x" && page("ad1") === "", dayBar("ad1"));
		check("the ones after are named by weekday", shows("ad2", [weekday(2)]) && shows("ad3", [weekday(3)]) && shows("ad4", [weekday(4)]));
		check("a day with nothing on shows its date and no title", shows("ad2", [String(day(2).getDate())]) && text("ad2").match(/<text/g)?.length === 2);
		check("an event over two days shows on both, with a bar of its days", shows("ad3", ["Team Offsite"]) && dayBar("ad3") === "x-" && dayBar("ad4") === "-x", `${dayBar("ad3")} ${dayBar("ad4")}`);
		check("a declined one shows nowhere", ["ad0", "ad1", "ad2", "ad3", "ad4"].every((c) => !text(c).includes("Office closed")));
		check("Next Event keys beside them still count down", ["fresh", "k1", "k2", "k3"].some((c) => shows(c, ["Sprint", "Review"])));
		board("07-all-day", "fixture=allday: a row of All-Day keys");

		const before = host.messagesFromPlugin("openUrl").length;
		await host.press("ad0", 80);
		await host.waitFor(() => page("ad0") === "2/3", 3000, "the second event");
		check("a tap shows the day's next event", page("ad0") === "2/3");
		await host.press("ad0", 80);
		await host.waitFor(() => page("ad0") === "3/3", 3000, "the third event");
		check("the unanswered one is striped", text("ad0").includes("M-135 144L9 0"));
		board("07a-all-day-tapped", "two taps on today");
		await host.press("ad0", 80);
		await host.waitFor(() => page("ad0") === "1/3", 3000, "round to the first");
		check("and round to the first again", page("ad0") === "1/3");
		const still = host.imageCounts.get("ad1");
		await host.press("ad1", 80);
		await sleep(300);
		check("a tap on a day with one event does nothing", host.imageCounts.get("ad1") === still, `${still} → ${host.imageCounts.get("ad1")}`);
		await host.press("ad1", 900);
		await host.waitFor(() => shows("ad1", ["OPENING"]), 3000, "OPENING");
		check("a hold opens the calendar app", shows("ad1", ["OPENING"]) && host.messagesFromPlugin("openUrl").length === before);

		host.propertyInspectorDidAppear("ad3");
		await host.waitFor(
			() => host.messagesFromPlugin("sendToPropertyInspector").some((m) => m.msg.context === "ad3" && m.msg.payload?.event === "calendars"),
			3000,
			"calendars for the all-day inspector",
		);
		const sent = host.messagesFromPlugin("sendToPropertyInspector").filter((m) => m.msg.context === "ad3").at(-1)?.msg.payload;
		check("the inspector learns its place in the row of all-day keys", sent?.rowSize === 5 && sent?.position === 4 && sent?.pageSize === 5, JSON.stringify({ rowSize: sent?.rowSize, position: sent?.position, pageSize: sent?.pageSize }));
	});

	const pings = [];
	for (let i = 0; i < 3; i++) pings.push(await host.ping());
	check("plugin stays responsive", Math.max(...pings) < 200, `${pings.map((p) => p.toFixed(1)).join(", ")} ms`);
} finally {
	writeFileSync(join(out, "messages.jsonl"), host.log.map((entry) => JSON.stringify(entry)).join("\n"));
	if (host.stderr.trim()) writeFileSync(join(out, "plugin-stderr.txt"), host.stderr);
	await host.stop();
	rmSync(root, { recursive: true, force: true });
	writeFileSync(join(out, "summary.json"), JSON.stringify(results, null, 2));
	const failed = results.filter((r) => !r.ok);
	console.log(`\n${results.length - failed.length}/${results.length} checks passed; artifacts in ${out}`);
	process.exitCode = failed.length ? 1 : 0;
}

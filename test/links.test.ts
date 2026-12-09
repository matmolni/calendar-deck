import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CONFIG, type Config } from "../src/calendar/store.js";
import { openMeetingLink, pickMeetingLink, loggable } from "../src/links.js";

const cfg = (over: Partial<Config> = {}): Config => ({ ...DEFAULT_CONFIG, ...over });

test("a real Teams invite yields the join link, not meeting options", () => {
	const urls = [
		"https://teams.microsoft.com/meet/370513034882643?p=IY58UsKkJ27DqovoNo",
		"https://aka.ms/JoinTeamsMeeting?omkt=en-GB",
		"https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc",
		"https://teams.microsoft.com/meetingOptions/?organizerId=1",
	];
	const link = pickMeetingLink({ urls, location: "" }, cfg());
	assert.equal(link?.url, urls[0]);
	assert.equal(link?.kind, "join");
});

test("meeting options and help links are never chosen on their own", () => {
	const link = pickMeetingLink(
		{ urls: ["https://teams.microsoft.com/meetingOptions/?x=1", "https://aka.ms/JoinTeamsMeeting"], location: "" },
		cfg(),
	);
	assert.equal(link, null);
});

test("a self-hosted instance is recognised once its host is configured", () => {
	const ev = { urls: ["https://meet.example.com/DevDaily"], location: "" };
	assert.equal(pickMeetingLink(ev, cfg())?.kind, "notes", "unknown hosts only score as a notes link");
	assert.equal(pickMeetingLink(ev, cfg({ extraHosts: ["meet.example.com"] }))?.kind, "extra-host");
});

test("a bare room path becomes a join link via the room base URL", () => {
	const ev = { urls: [] as string[], location: "/DevDaily" };
	assert.equal(pickMeetingLink(ev, cfg()), null, "no base URL, no guess");
	const link = pickMeetingLink(ev, cfg({ roomBaseUrl: "https://meet.example.com/" }));
	assert.equal(link?.url, "https://meet.example.com/DevDaily");
	assert.equal(link?.kind, "room");
});

test("prose in the location field is not mistaken for a room", () => {
	const link = pickMeetingLink(
		{ urls: [], location: "Raum 3, zweiter Stock\nBitte pünktlich sein" },
		cfg({ roomBaseUrl: "https://meet.example.com" }),
	);
	assert.equal(link, null);
});

test("extra hosts outrank an unknown link found in the notes", () => {
	const link = pickMeetingLink(
		{ urls: ["https://wiki.example.com/page", "https://vc.example.org/room/7"], location: "" },
		cfg({ extraHosts: ["vc.example.org"] }),
	);
	assert.equal(link?.url, "https://vc.example.org/room/7");
	assert.equal(link?.kind, "extra-host");
});

test("a link in the location beats an unknown one in the notes", () => {
	const link = pickMeetingLink(
		{ urls: ["https://notes.example.com/a", "https://room.example.com/b"], location: "https://room.example.com/b" },
		cfg(),
	);
	assert.equal(link?.url, "https://room.example.com/b");
	assert.equal(link?.kind, "location");
});

test("attachments and calendar links are rejected", () => {
	for (const url of [
		"https://example.com/invite.ics",
		"https://calendar.google.com/event?eid=1",
		"https://github.com/elgatosf/streamdeck",
		"https://zoom.us/download",
	]) {
		assert.equal(pickMeetingLink({ urls: [url], location: "" }, cfg()), null, url);
	}
});

test("Google Meet needs its real code shape", () => {
	assert.ok(pickMeetingLink({ urls: ["https://meet.google.com/abc-defg-hij"], location: "" }, cfg()));
	assert.equal(pickMeetingLink({ urls: ["https://meet.google.com/landing"], location: "" }, cfg())?.kind, "notes");
});

test("a Discord channel link has an app link beside its web one", () => {
	const voice = "https://discord.com/channels/111111111111111111/222222222222222222";
	const link = pickMeetingLink({ urls: ["https://wiki.example.com/agenda", voice], location: "" }, cfg());
	assert.equal(link?.url, voice, "the web link stays the link, for the browser");
	assert.equal(link?.appUrl, "discord://-/channels/111111111111111111/222222222222222222");
	assert.equal(link?.kind, "join");

	for (const [url, path] of [
		["https://ptb.discord.com/channels/1/2/", "1/2"],
		["https://discordapp.com/channels/@me/42", "@me/42"],
		["https://canary.discord.com/channels/1/2/3?x=y", "1/2/3"],
	]) {
		assert.equal(pickMeetingLink({ urls: [url], location: "" }, cfg())?.appUrl, `discord://-/channels/${path}`, url);
	}
});

test("Discord links that are not a channel are not join links and have no app link", () => {
	for (const url of ["https://discord.gg/abc123", "https://discord.com/channels/1", "https://discord.com/invite/abc"]) {
		const link = pickMeetingLink({ urls: [url], location: "" }, cfg());
		assert.equal(link?.url, url, url);
		assert.equal(link?.appUrl, undefined, url);
		assert.equal(link?.kind, "notes", url);
	}
});

test("a Zoom meeting by number opens in Zoom with its passcode, on its own host", () => {
	const appOf = (url: string) => pickMeetingLink({ urls: [url], location: "" }, cfg())?.appUrl;
	assert.equal(
		appOf("https://us02web.zoom.us/j/85012345678?pwd=aBc.1-xYz&from=addon"),
		"zoommtg://us02web.zoom.us/join?action=join&confno=85012345678&pwd=aBc.1-xYz",
	);
	assert.equal(appOf("https://zoom.us/j/123456789"), "zoommtg://zoom.us/join?action=join&confno=123456789");
	assert.equal(appOf("https://acme.zoom.us/my/jane"), undefined, "personal links have no app form");
	assert.equal(appOf("https://acme.zoom.us/w/85012345678?tk=abc"), undefined, "webinars carry a token the scheme does not take");
});

test("a Teams meeting opens in Teams by its path, never by prefixing the https link", () => {
	const appOf = (url: string) => pickMeetingLink({ urls: [url], location: "" }, cfg())?.appUrl;
	assert.equal(
		appOf("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%7d"),
		"msteams:/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%7d",
	);
	assert.equal(appOf("https://teams.microsoft.com/meet/370513034882643?p=IY58Us"), "msteams:/meet/370513034882643?p=IY58Us");
	assert.equal(appOf("https://teams.live.com/meet/9876"), undefined, "Teams personal is left to the browser");
});

test("a meeting with no app link, or no app for it, opens in the browser", async () => {
	const web: string[] = [];
	const apps: string[] = [];
	const open = (installed: boolean) => ({
		web: async (url: string) => void web.push(url),
		app: async (url: string) => (apps.push(url), installed),
	});
	const meet = { url: "https://meet.google.com/abc-defg-hij", kind: "join" as const };
	const discord = { url: "https://discord.com/channels/1/2", appUrl: "discord://-/channels/1/2", kind: "join" as const };

	assert.equal(await openMeetingLink(meet, open(true)), "web");
	assert.equal(await openMeetingLink(discord, open(true)), "app");
	assert.equal(await openMeetingLink(discord, open(false)), "web", "not installed: the browser");
	assert.equal(await openMeetingLink(discord, open(true), true), "web", "asked for the browser: the app is not tried");
	assert.deepEqual(apps, ["discord://-/channels/1/2", "discord://-/channels/1/2"]);
	assert.deepEqual(web, ["https://meet.google.com/abc-defg-hij", "https://discord.com/channels/1/2", "https://discord.com/channels/1/2"]);
});

test("links in the log lose their query, where passcodes live", () => {
	assert.equal(loggable("https://zoom.us/j/123456789?pwd=aBc.1-xYz"), "https://zoom.us/j/123456789?…");
	assert.equal(loggable("zoommtg://zoom.us/join?confno=1&pwd=secret"), "zoommtg://zoom.us/join?…");
	assert.equal(loggable("https://meet.example.com/room#token"), "https://meet.example.com/room?…");
	assert.equal(loggable("https://meet.example.com/DevDaily"), "https://meet.example.com/DevDaily");
});

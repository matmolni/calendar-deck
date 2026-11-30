import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CONFIG } from "../src/calendar/store.js";
import { assignSlots, groupKey, type PlacedKey } from "../src/keys/sequence.js";

const G = groupKey(DEFAULT_CONFIG);
const key = (id: string, column: number, row = 0, over: Partial<PlacedKey> = {}): PlacedKey => ({
	id,
	deviceId: "deck",
	row,
	column,
	group: G,
	...over,
});

test("keys count off left to right, whatever order they were placed in", () => {
	const slots = assignSlots([key("c", 3), key("a", 1), key("b", 2)]);
	assert.deepEqual([slots.get("a"), slots.get("b"), slots.get("c")], [0, 1, 2]);
});

test("rows come before columns: a key on the next row follows the whole row above", () => {
	const slots = assignSlots([key("below-left", 0, 1), key("top-right", 4, 0), key("top-left", 0, 0)]);
	assert.deepEqual([slots.get("top-left"), slots.get("top-right"), slots.get("below-left")], [0, 1, 2]);
});

test("a single key is always the first: it shows the next event", () => {
	assert.equal(assignSlots([key("only", 3, 2)]).get("only"), 0);
});

test("each device keeps its own count", () => {
	const slots = assignSlots([key("a", 0), key("b", 1), key("other", 4, 0, { deviceId: "xl" })]);
	assert.equal(slots.get("other"), 0);
	assert.equal(slots.get("b"), 1);
});

test("keys that see different events start their own count", () => {
	const work = groupKey({ ...DEFAULT_CONFIG, calendarIds: ["work"] });
	const home = groupKey({ ...DEFAULT_CONFIG, calendarIds: ["home"] });
	const slots = assignSlots([
		key("w1", 0, 0, { group: work }),
		key("h1", 1, 0, { group: home }),
		key("w2", 2, 0, { group: work }),
	]);
	assert.deepEqual([slots.get("w1"), slots.get("w2"), slots.get("h1")], [0, 1, 0]);
});

test("the group ignores calendar order and display-only settings", () => {
	const a = groupKey({ ...DEFAULT_CONFIG, calendarIds: ["x", "y"], ...{ sound: true, soundName: "Ping" } });
	const b = groupKey({ ...DEFAULT_CONFIG, calendarIds: ["y", "x"], ...{ sound: false, soundName: "Glass" } });
	assert.equal(a, b);
	assert.notEqual(a, groupKey({ ...DEFAULT_CONFIG, calendarIds: ["x", "y"], hideFree: false }));
});

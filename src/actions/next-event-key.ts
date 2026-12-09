import streamDeck, {
	action,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type KeyUpEvent,
	type PropertyInspectorDidAppearEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonObject, JsonValue } from "@elgato/utils";

import { CALENDAR_APPS, scanApps } from "../apps.js";
import type { CalendarStore } from "../calendar/store.js";
import type { KeyController } from "../keys/controller.js";
import { PRIVACY_PANE, type System } from "../system.js";

/** What a key action forwards to: the controller of its kind of key. */
export type KeyRows = Pick<
	KeyController,
	| "add"
	| "remove"
	| "updateSettings"
	| "keyDown"
	| "keyUp"
	| "applyCalendarsToRow"
	| "placement"
	| "syncPage"
	| "ensureDefaultSelection"
>;

/**
 * The Next Event key. A thin adapter: every key event goes straight to the
 * KeyController, which owns state and drawing. Only the property inspector's
 * requests (the calendar list, access, a sound preview, the apps a tap can
 * open) are answered here.
 */
@action({ UUID: "com.matmolni.calendar-deck.key" })
export class NextEventKey extends SingletonAction<JsonObject> {
	constructor(
		private readonly keys: KeyRows,
		private readonly store: CalendarStore,
		private readonly system: System,
	) {
		super();
	}

	override onWillAppear(ev: WillAppearEvent<JsonObject>): void {
		if (!ev.action.isKey()) return;
		const key = ev.action;
		this.keys.add(
			key.id,
			{
				coordinates: key.coordinates,
				deviceId: key.device.id,
				setImage: (image) => key.setImage(image),
				setSettings: (settings) => key.setSettings(settings),
			},
			ev.payload.settings,
		);
	}

	override onWillDisappear(ev: WillDisappearEvent<JsonObject>): void {
		this.keys.remove(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<JsonObject>): void {
		this.keys.updateSettings(ev.action.id, ev.payload.settings);
	}

	override onKeyDown(ev: KeyDownEvent<JsonObject>): void {
		this.keys.keyDown(ev.action.id);
	}

	override onKeyUp(ev: KeyUpEvent<JsonObject>): void {
		this.keys.keyUp(ev.action.id);
	}

	override async onPropertyInspectorDidAppear(ev: PropertyInspectorDidAppearEvent<JsonObject>): Promise<void> {
		await this.#sendCalendars(ev.action.id);
	}

	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, JsonObject>): Promise<void> {
		const payload = ev.payload as { event?: string; soundName?: unknown; calendarIds?: unknown };
		switch (payload.event) {
			case "getCalendars":
				await this.#sendCalendars(ev.action.id);
				break;
			case "applyToRow":
				// Sent by the calendar picker before it saves this key's own settings.
				if (Array.isArray(payload.calendarIds)) {
					this.keys.applyCalendarsToRow(ev.action.id, payload.calendarIds as string[]);
				}
				break;
			case "getPlacement":
				await streamDeck.ui.sendToPropertyInspector({ event: "placement", ...this.keys.placement(ev.action.id) });
				break;
			case "syncPage":
				this.keys.syncPage(ev.action.id);
				await streamDeck.ui.sendToPropertyInspector({ event: "placement", ...this.keys.placement(ev.action.id) });
				break;
			case "requestAccess": {
				const status = await this.store.requestAccess();
				if (status === 3) await this.keys.ensureDefaultSelection(ev.action.id);
				await this.#sendCalendars(ev.action.id);
				break;
			}
			case "openPrivacyPane":
				this.system.open(PRIVACY_PANE);
				break;
			case "previewSound":
				this.system.play(String(payload.soundName ?? "Ping"));
				break;
			case "getApps": {
				const apps = (await scanApps()).map((app) => ({ ...app, calendar: CALENDAR_APPS.includes(app.name) }));
				await streamDeck.ui.sendToPropertyInspector({ event: "apps", apps });
				break;
			}
		}
	}

	async #sendCalendars(id: string): Promise<void> {
		const calendars = await this.store.listCalendars();
		await streamDeck.ui.sendToPropertyInspector({
			event: "calendars",
			calendars,
			authKind: this.store.getState().kind,
			...this.keys.placement(id),
		});
	}
}

/**
 * The All-Day key: the same adapter in front of the AllDayController, which
 * has the same shape, and the same inspector.
 */
@action({ UUID: "com.matmolni.calendar-deck.allday" })
export class AllDayKey extends NextEventKey {}

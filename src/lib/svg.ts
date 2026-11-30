/**
 * Primitives for drawing keys as SVG. Keys are authored on a 144-unit
 * canvas; the device shows them at 72 px (MK.2, Mini, Neo) or 144 px (XL,
 * +), so on the common devices one unit is half a physical pixel. Keep text
 * at 16 units and up — see docs/GUIDE.md, "Legibility".
 */

/** The canvas every key image is drawn on. */
export const KEY = 144;

/**
 * Base64 is the one data-URL form both Elgato's setImage contract and
 * OpenDeck render reliably.
 */
export function dataUrl(svg: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Decodes a key image made by dataUrl, for tests and tools. */
export function svgOf(url: string): string {
	return Buffer.from(url.replace(/^data:image\/svg\+xml;base64,/, ""), "base64").toString("utf8");
}

/** Wraps drawing commands in a key-sized SVG document. */
export function keySvg(body: string, background?: string): string {
	const fill = background ? `<rect width="${KEY}" height="${KEY}" fill="${background}"/>` : "";
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${KEY} ${KEY}">${fill}${body}</svg>`;
}

export function esc(s: string): string {
	return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Cuts to maxChars characters (not UTF-16 units), ending in an ellipsis. */
export function truncate(s: string, maxChars: number): string {
	const chars = [...s];
	return chars.length <= maxChars ? s : chars.slice(0, maxChars - 1).join("") + "…";
}

export function round(n: number): number {
	return Number(n.toFixed(2));
}

export type TextOpts = {
	size: number;
	fill: string;
	weight?: number;
	anchor?: "end" | "middle" | "start";
};

/** One line of system sans text; centred on x unless anchored otherwise. */
export function text(x: number, y: number, value: string, opts: TextOpts): string {
	const { size, fill, weight = 700, anchor = "middle" } = opts;
	return `<text x="${round(x)}" y="${round(y)}" fill="${fill}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${esc(value)}</text>`;
}

/**
 * A name as large as a 72-pixel key allows: short names large, longer ones
 * smaller, names too long for one line split at a dash, space or dot into
 * two ("order-" / "manager"), and only then cut.
 */
export function fitName(name: string): { lines: string[]; size: number } {
	const chars = [...name];
	if (chars.length <= 7) {
		return { lines: [name], size: 34 };
	}
	if (chars.length <= 9) {
		return { lines: [name], size: 28 };
	}
	if (chars.length <= 11) {
		return { lines: [name], size: 23 };
	}
	let best: string[] | undefined;
	for (let i = 1; i < chars.length - 1; i++) {
		if (!/[-_. ]/.test(chars[i])) {
			continue;
		}
		const head = chars.slice(0, chars[i] === " " ? i : i + 1).join("");
		const tail = chars.slice(i + 1).join("");
		const worst = Math.max([...head].length, [...tail].length);
		if (worst <= 10 && (!best || worst < Math.max(...best.map((l) => [...l].length)))) {
			best = [head, tail];
		}
	}
	if (best) {
		return { lines: best, size: 24 };
	}
	return { lines: [truncate(name, 12)], size: 21 };
}

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whichever of dark or light reads better on the background (WCAG contrast ratio). */
export function inkOn(background: string, dark = "#1e1e2e", light = "#ffffff"): string {
	const l = luminance(background);
	const onDark = (l + 0.05) / (luminance(dark) + 0.05);
	const onLight = (luminance(light) + 0.05) / (l + 0.05);
	return onDark >= onLight ? dark : light;
}

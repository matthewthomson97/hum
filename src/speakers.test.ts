import { expect, test } from "vitest";
import { albumKey, pressingOf } from "./pressing";
import { lookFor, outName, roomName } from "./speakers";

const o = (display_name: string, output_id = "1") => ({ output_id, display_name });

test("a room's picture follows from its name", () => {
  const names = ["KEF LSX II", "KEF R3 Meta (Streamer)", "WiiM Pro", "FiiO K13 R2R", "K17 R2R Pro", "This PC", "Living Room", "Sonos Arc", "Bob's iPhone"];
  expect(names.map(lookFor)).toEqual(["lsx", "r3", "k13", "k13", "k17", "pc", "speaker", "bar", "phone"]);
});
test("a room goes by its own name in hum", () => {
  expect(outName(o("WiiM Pro"), {})).toBe("K13 R2R");
  expect(outName(o("WiiM Pro"), { 1: { name: "Desk" } })).toBe("Desk");
  const z = (name: string, ...outs: string[]) => ({ display_name: name, outputs: outs.map((n, i) => ({ ...o(n, String(i)) })) });
  expect(roomName(z("Study", "Study"), {})).toBe("Study");
  expect(roomName(z("Study + 1", "Study", "Den"), { 0: { name: "Desk" } })).toBe("Desk + 1");
});
test("an album always gets the same record", () => {
  const all = Array.from({ length: 600 }, (_, n) => albumKey(`Album number ${n}`, ""));
  const kinds = all.map((k) => pressingOf(k, true).kind);
  expect(all.map((k) => pressingOf(k, true).kind)).toEqual(kinds);
  expect(new Set(kinds).size).toBe(11);
  const black = kinds.filter((k) => k === "black").length / 600;
  expect(black).toBeGreaterThan(0.28);
  expect(black).toBeLessThan(0.45);
  // No colours from a cover without any, unless they're asked for.
  expect(all.every((k) => ["black", "smoke", "clear", "bone"].includes(pressingOf(k, false).kind))).toBe(true);
  expect(pressingOf(all[0], false, { kind: "burst" }).kind).toBe("burst");
  expect(pressingOf(all[0], true, { kind: "burst" }, false)).toEqual({ kind: "black", paper: "cover" });
});

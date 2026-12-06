/* Photo import: EXIF reading, matching, durations, hide ids. node --test */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readExif, parseExifDate } from "../public/js/vendor/exif-lite.js";
import { distanceM, nearestPlace, durationFromPhotos, appleMapsUrl, parseLatLon, MATCH_RADIUS_M, hideKey, locKey } from "../public/js/photos.js";
import { migrateMap, KEYS, SCHEMA_KEY, SNAPSHOT_V4_KEY } from "../public/js/migrate.js";
import { mergeMaps } from "../public/js/backup.js";
import { textToIdMap } from "../public/js/engine.js";
import { jpegWithExif, heifWithExif } from "./exif-fixture.mjs";

const base = fs.readFileSync(new URL("./fixtures/base.jpg", import.meta.url));
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const near = (a, b, eps) => assert.ok(Math.abs(a - b) < (eps || 1e-5), a + " vs " + b);
const core = JSON.parse(fs.readFileSync(new URL("../public/decks/core.json", import.meta.url), "utf8"));
const textToId = textToIdMap([core]);

test("EXIF: big-endian JPEG with GPS, date, offset and orientation", () => {
  const jpg = jpegWithExif(base, { date: "2026:12:05 14:02:11", offset: "+00:00", lat: 51.4652, lon: -0.0366, orientation: 6 });
  const e = readExif(ab(jpg));
  assert.equal(e.format, "jpeg");
  near(e.lat, 51.4652);
  near(e.lon, -0.0366);
  assert.equal(e.dateTimeOriginal, "2026:12:05 14:02:11");
  assert.equal(e.offsetTimeOriginal, "+00:00");
  assert.equal(e.orientation, 6);
});

test("EXIF: little-endian JPEG, southern and western hemispheres", () => {
  const jpg = jpegWithExif(base, { le: true, date: "2026:07:01 06:30:00", offset: "-03:00", lat: -33.8568, lon: -151.2153 });
  const e = readExif(ab(jpg));
  near(e.lat, -33.8568);
  near(e.lon, -151.2153);
  assert.equal(e.offsetTimeOriginal, "-03:00");
});

test("EXIF: a photo with Location switched off has no position, but keeps its date", () => {
  const jpg = jpegWithExif(base, { date: "2026:12:05 15:10:00", offset: "+00:00" });
  const e = readExif(ab(jpg));
  assert.equal(e.lat, undefined);
  assert.equal(e.lon, undefined);
  assert.equal(e.dateTimeOriginal, "2026:12:05 15:10:00");
  const plain = readExif(ab(base));
  assert.equal(plain.format, "jpeg");
  assert.equal(plain.lat, undefined);
});

test("EXIF: HEIF container with an Exif item", () => {
  const e = readExif(ab(heifWithExif({ date: "2026:03:29 00:30:00", offset: "+00:00", lat: 51.5, lon: 0.12 })));
  assert.equal(e.format, "heif");
  near(e.lat, 51.5);
  near(e.lon, 0.12);
  assert.equal(e.dateTimeOriginal, "2026:03:29 00:30:00");
});

test("EXIF: a real HEIC written by macOS", () => {
  const e = readExif(ab(fs.readFileSync(new URL("./fixtures/apple-gps.heic", import.meta.url))));
  assert.equal(e.format, "heif");
  near(e.lat, 51.4652, 1e-4);
  near(e.lon, -0.0366, 1e-4);
  assert.equal(e.dateTimeOriginal, "2026:12:05 14:02:11");
});

test("EXIF: rubbish in, empty out (never throws)", () => {
  assert.deepEqual(readExif(new ArrayBuffer(4)), { format: "unknown" });
  assert.equal(readExif(ab(Buffer.from("not an image at all, honestly"))).format, "unknown");
  const broken = Buffer.from(jpegWithExif(base, { lat: 51, lon: 0 }).slice(0, 40));
  assert.equal(readExif(ab(broken)).lat, undefined);
  assert.equal(readExif(ab(heifWithExif({ lat: 1, lon: 1 }).slice(0, 60))).lat, undefined);
});

test("EXIF dates: wall-clock day and minutes, exact instant across the clock change", () => {
  const bst = parseExifDate("2026:03:29 09:15:00", "+01:00");
  assert.equal(bst.dateKey, "2026-03-29");
  assert.equal(bst.minutes, 9 * 60 + 15);
  assert.equal(bst.ms, Date.UTC(2026, 2, 29, 8, 15));
  const gmt = parseExifDate("2026:03:29 00:30:00", "+00:00");
  assert.equal((bst.ms - gmt.ms) / 60000, 465);
  assert.equal(parseExifDate("nonsense"), null);
});

test("matching: within MATCH_RADIUS_M of a hide or location, nearest wins", () => {
  assert.equal(MATCH_RADIUS_M, 50);
  const lat = 51.4652, lon = -0.0366;
  const d = distanceM(lat, lon, lat + 0.0003, lon); /* about 33 m north */
  assert.ok(d > 30 && d < 36, String(d));
  const places = [
    { key: hideKey("h1"), name: "Bench", lat: lat + 0.0003, lon: lon },
    { key: locKey("brockley"), name: "Brockley", lat: lat + 0.0001, lon: lon },
    { key: locKey("nowhere"), name: "No position" },
    { key: hideKey("far"), name: "Far", lat: lat + 0.01, lon: lon }
  ];
  assert.equal(nearestPlace(lat, lon, places).name, "Brockley");
  assert.equal(nearestPlace(lat, lon, [places[0], places[3]]).name, "Bench");
  assert.equal(nearestPlace(lat + 0.0006, lon, [places[3]]), null); /* nothing within 50 m: new hide */
  assert.equal(nearestPlace(lat, lon, []), null);
});

test("session length from photos: first to last, to the nearest 5 minutes", () => {
  const t = (h, m) => Date.UTC(2026, 11, 5, h, m);
  assert.equal(durationFromPhotos([{ takenMs: t(14, 2) }, { takenMs: t(15, 31) }, { takenMs: t(14, 40) }]), 90);
  assert.equal(durationFromPhotos([{ takenMs: t(14, 2) }, { takenMs: t(14, 3) }]), 5);
  assert.equal(durationFromPhotos([{ takenMs: t(14, 2) }]), null);
});

test("positions: typed coordinates and Apple Maps links", () => {
  assert.deepEqual(parseLatLon("51.4652, -0.0366"), { lat: 51.4652, lon: -0.0366 });
  assert.deepEqual(parseLatLon(" 51.4652 -0.0366 "), { lat: 51.4652, lon: -0.0366 });
  assert.equal(parseLatLon("95, 0"), null);
  assert.equal(parseLatLon("Brockley"), null);
  assert.equal(appleMapsUrl(51.4652, -0.0366, "Krust, Forest Hill"), "https://maps.apple.com/?ll=51.465200,-0.036600&q=Krust%2C%20Forest%20Hill");
});

test("v3 -> v4 gives every hide a stable id, snapshot first, nothing else touched", () => {
  const hides = [
    { name: "Bench", note: "n", timestamp: 1700000000000, locationId: "brockley" },
    { id: "h-keep", name: "Kept", note: "", timestamp: 2, locationId: null },
    { name: "Undated", note: "" }
  ];
  const v3 = { [SCHEMA_KEY]: "3", [KEYS.hides]: JSON.stringify(hides), [KEYS.log]: "[]" };
  const after = migrateMap(v3, textToId, { now: 5 });
  assert.equal(after[SCHEMA_KEY], "5"); /* then v5 runs too */
  const out = JSON.parse(after[KEYS.hides]);
  assert.equal(out.length, 3);
  assert.equal(out[0].id, "h-1700000000000-0");
  assert.equal(out[1].id, "h-keep");
  assert.equal(out[2].id, "h-0-2");
  out.forEach((h, i) => { const { id, ...rest } = h; assert.deepEqual(rest, Object.fromEntries(Object.entries(hides[i]).filter(([k]) => k !== "id"))); });
  assert.equal(JSON.parse(after[SNAPSHOT_V4_KEY]).data[KEYS.hides], v3[KEYS.hides]);
  assert.equal(after[KEYS.log], "[]");
  /* runs once only */
  assert.deepEqual(migrateMap(after, textToId, { now: 6 }), after);
  /* all ids already there: no snapshot needed */
  const tidy = migrateMap({ [SCHEMA_KEY]: "3", [KEYS.hides]: JSON.stringify([hides[1]]) }, textToId, { now: 5 });
  assert.equal(tidy[SNAPSHOT_V4_KEY], undefined);
});

test("backup merge keeps positions (local wins) and photo links on hides", () => {
  const local = {
    [SCHEMA_KEY]: "4",
    [KEYS.hides]: JSON.stringify([{ id: "h-local", name: "Bench", note: "", timestamp: 1, locationId: null, lat: 51.1, lon: -0.1 }]),
    [KEYS.locationGeo]: JSON.stringify({ brockley: { lat: 51.46, lon: -0.03, at: 1 } })
  };
  const imported = {
    [SCHEMA_KEY]: "4",
    [KEYS.hides]: JSON.stringify([{ id: "h-other", name: "Bench", note: "old", timestamp: 1 }, { id: "h-new", name: "Wall", note: "", timestamp: 3 }]),
    [KEYS.locationGeo]: JSON.stringify({ brockley: { lat: 1, lon: 1, at: 2 }, foresthill: { lat: 51.44, lon: -0.05, at: 2 } })
  };
  const out = mergeMaps(local, imported);
  const hides = JSON.parse(out[KEYS.hides]);
  assert.deepEqual(hides.map((h) => h.id), ["h-local", "h-new"]);
  assert.equal(hides[0].lat, 51.1);
  const geo = JSON.parse(out[KEYS.locationGeo]);
  assert.equal(geo.brockley.lat, 51.46);
  assert.equal(geo.foresthill.lat, 51.44);
});

test("backup merge: an untouched seed hide gives way to the backup's copy but keeps its id", async () => {
  const { SEED_HIDES } = await import("../public/js/data.js");
  const seed = SEED_HIDES[0];
  const local = { [SCHEMA_KEY]: "4", [KEYS.hides]: JSON.stringify([Object.assign({ id: "h-seed-local", timestamp: 1 }, seed)]) };
  const imported = { [SCHEMA_KEY]: "4", [KEYS.hides]: JSON.stringify([Object.assign({}, seed, { id: "h-seed-backup", note: "my own note", timestamp: 1 })]) };
  const hides = JSON.parse(mergeMaps(local, imported)[KEYS.hides]);
  assert.equal(hides.length, 1);
  assert.equal(hides[0].note, "my own note");
  assert.equal(hides[0].id, "h-seed-local");
});

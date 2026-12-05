/* exif-lite: a small EXIF reader written for from.the.hide (no third-party
   code, no network). Reads only what the app needs from a JPEG or HEIC/HEIF
   file: GPS position, DateTimeOriginal (+ OffsetTimeOriginal) and Orientation.

   readExif(arrayBuffer) -> {
     lat, lon            decimal degrees, or undefined if the photo has no GPS
     dateTimeOriginal    "YYYY:MM:DD HH:MM:SS" (camera's local time) or undefined
     offsetTimeOriginal  "+01:00" or undefined
     orientation         1-8 or undefined
     format              "jpeg" | "heif" | "unknown"
   }
   Never throws on bad input: anything unreadable comes back empty. */

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_ORIENTATION = 0x0112;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const GPS_LAT_REF = 1, GPS_LAT = 2, GPS_LON_REF = 3, GPS_LON = 4;
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function ascii(view, start, length) {
  let s = "";
  for (let i = 0; i < length && start + i < view.byteLength; i++) {
    const c = view.getUint8(start + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/* ---------- TIFF (the body of an EXIF block) ---------- */

function readTiff(view, tiffStart) {
  const out = {};
  const order = ascii(view, tiffStart, 2);
  if (order !== "II" && order !== "MM") return out;
  const le = order === "II";
  const u16 = (o) => view.getUint16(tiffStart + o, le);
  const u32 = (o) => view.getUint32(tiffStart + o, le);
  if (u16(2) !== 42) return out;

  function entries(ifdOffset) {
    const list = {};
    if (!ifdOffset || tiffStart + ifdOffset + 2 > view.byteLength) return list;
    const n = u16(ifdOffset);
    for (let i = 0; i < n; i++) {
      const e = ifdOffset + 2 + i * 12;
      if (tiffStart + e + 12 > view.byteLength) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const size = (TYPE_SIZE[type] || 1) * count;
      const valueOffset = size <= 4 ? e + 8 : u32(e + 8);
      list[tag] = { type, count, valueOffset };
    }
    return list;
  }

  const value = (entry) => {
    if (!entry) return undefined;
    const o = entry.valueOffset;
    if (tiffStart + o >= view.byteLength) return undefined;
    switch (entry.type) {
      case 2: return ascii(view, tiffStart + o, entry.count);
      case 3: return u16(o);
      case 4: return u32(o);
      case 5: {
        const vals = [];
        for (let i = 0; i < entry.count; i++) {
          if (tiffStart + o + i * 8 + 8 > view.byteLength) break;
          const den = u32(o + i * 8 + 4);
          vals.push(den ? u32(o + i * 8) / den : 0);
        }
        return vals;
      }
      default: return undefined;
    }
  };

  const ifd0 = entries(u32(4));
  const orientation = value(ifd0[TAG_ORIENTATION]);
  if (orientation >= 1 && orientation <= 8) out.orientation = orientation;

  if (ifd0[TAG_EXIF_IFD]) {
    const exif = entries(value(ifd0[TAG_EXIF_IFD]));
    const dt = value(exif[TAG_DATETIME_ORIGINAL]);
    if (typeof dt === "string" && /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(dt)) out.dateTimeOriginal = dt.slice(0, 19);
    const off = value(exif[TAG_OFFSET_TIME_ORIGINAL]);
    if (typeof off === "string" && /^[+-]\d{2}:\d{2}$/.test(off)) out.offsetTimeOriginal = off;
  }

  if (ifd0[TAG_GPS_IFD]) {
    const gps = entries(value(ifd0[TAG_GPS_IFD]));
    const lat = value(gps[GPS_LAT]), lon = value(gps[GPS_LON]);
    const latRef = value(gps[GPS_LAT_REF]), lonRef = value(gps[GPS_LON_REF]);
    const toDeg = (v) => (Array.isArray(v) && v.length >= 1 ? (v[0] || 0) + (v[1] || 0) / 60 + (v[2] || 0) / 3600 : NaN);
    let la = toDeg(lat), lo = toDeg(lon);
    if (latRef === "S") la = -la;
    if (lonRef === "W") lo = -lo;
    /* (0, 0) is what some apps write when location was removed */
    if (isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0)) {
      out.lat = Math.round(la * 1e7) / 1e7;
      out.lon = Math.round(lo * 1e7) / 1e7;
    }
  }
  return out;
}

/* ---------- JPEG: APP1 "Exif\0\0" segment ---------- */

function readJpeg(view) {
  let p = 2;
  while (p + 4 <= view.byteLength) {
    if (view.getUint8(p) !== 0xff) return {};
    const marker = view.getUint8(p + 1);
    if (marker === 0xd9 || marker === 0xda) return {}; /* end of image / start of scan */
    const len = view.getUint16(p + 2);
    if (marker === 0xe1 && ascii(view, p + 4, 4) === "Exif") return readTiff(view, p + 10);
    p += 2 + len;
  }
  return {};
}

/* ---------- HEIF / HEIC: the "Exif" item in the meta box ---------- */

function boxes(view, start, end) {
  const list = [];
  let p = start;
  while (p + 8 <= end) {
    let size = view.getUint32(p);
    const type = ascii(view, p + 4, 4);
    let header = 8;
    if (size === 1 && p + 16 <= end) {
      size = view.getUint32(p + 8) * 4294967296 + view.getUint32(p + 12);
      header = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < header) break;
    list.push({ type, start: p, body: p + header, end: Math.min(p + size, end) });
    p += size;
  }
  return list;
}

function readUint(view, p, size) {
  if (size === 0) return 0;
  if (size === 2) return view.getUint16(p);
  if (size === 4) return view.getUint32(p);
  if (size === 8) return view.getUint32(p) * 4294967296 + view.getUint32(p + 4);
  return 0;
}

function readHeif(view) {
  const top = boxes(view, 0, view.byteLength);
  const meta = top.find((b) => b.type === "meta");
  if (!meta) return {};
  const inner = boxes(view, meta.body + 4, meta.end); /* meta is a full box */

  /* iinf: find the item id whose type is "Exif" */
  let exifId = null;
  const iinf = inner.find((b) => b.type === "iinf");
  if (iinf) {
    const version = view.getUint8(iinf.body);
    const countSize = version === 0 ? 2 : 4;
    const infes = boxes(view, iinf.body + 4 + countSize, iinf.end);
    infes.forEach((infe) => {
      if (infe.type !== "infe") return;
      const v = view.getUint8(infe.body);
      if (v < 2) return;
      const idSize = v === 2 ? 2 : 4;
      const id = readUint(view, infe.body + 4, idSize);
      const itemType = ascii(view, infe.body + 4 + idSize + 2, 4);
      if (itemType === "Exif") exifId = id;
    });
  }
  if (exifId === null) return {};

  /* iloc: where that item's bytes are */
  const iloc = inner.find((b) => b.type === "iloc");
  if (!iloc) return {};
  const version = view.getUint8(iloc.body);
  let p = iloc.body + 4;
  const sizes1 = view.getUint8(p), sizes2 = view.getUint8(p + 1);
  const offsetSize = sizes1 >> 4, lengthSize = sizes1 & 15, baseOffsetSize = sizes2 >> 4;
  const indexSize = version === 1 || version === 2 ? sizes2 & 15 : 0;
  p += 2;
  const itemCount = version < 2 ? view.getUint16(p) : view.getUint32(p);
  p += version < 2 ? 2 : 4;
  for (let i = 0; i < itemCount; i++) {
    const id = version < 2 ? view.getUint16(p) : view.getUint32(p);
    p += version < 2 ? 2 : 4;
    if (version === 1 || version === 2) p += 2; /* construction_method */
    p += 2; /* data_reference_index */
    const base = readUint(view, p, baseOffsetSize);
    p += baseOffsetSize;
    const extents = view.getUint16(p);
    p += 2;
    let first = null;
    for (let e = 0; e < extents; e++) {
      p += indexSize;
      const off = readUint(view, p, offsetSize);
      p += offsetSize;
      const len = readUint(view, p, lengthSize);
      p += lengthSize;
      if (first === null) first = { off: base + off, len };
    }
    if (id === exifId && first) {
      /* item data: 4-byte offset to the TIFF header, then (usually) "Exif\0\0" */
      const start = first.off;
      if (start + 4 > view.byteLength) return {};
      const skip = view.getUint32(start);
      return readTiff(view, start + 4 + skip);
    }
  }
  return {};
}

export function readExif(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 12) return { format: "unknown" };
    if (view.getUint16(0) === 0xffd8) return Object.assign({ format: "jpeg" }, readJpeg(view));
    if (ascii(view, 4, 4) === "ftyp") return Object.assign({ format: "heif" }, readHeif(view));
    return { format: "unknown" };
  } catch (e) {
    return { format: "unknown" };
  }
}

/* "YYYY:MM:DD HH:MM:SS" (+ "+01:00") -> { dateKey: "YYYY-MM-DD", minutes, ms }.
   dateKey and minutes are the wall-clock time where the photo was taken;
   ms is exact when the offset is known, otherwise read as this phone's local time. */
export function parseExifDate(dt, offset) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(dt || "");
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  let ms;
  if (offset) {
    const sign = offset[0] === "-" ? -1 : 1;
    const oh = parseInt(offset.slice(1, 3), 10), om = parseInt(offset.slice(4, 6), 10);
    ms = Date.UTC(y, mo - 1, d, h, mi, s) - sign * (oh * 60 + om) * 60000;
  } else {
    ms = new Date(y, mo - 1, d, h, mi, s).getTime();
  }
  return { dateKey: m[1] + "-" + m[2] + "-" + m[3], minutes: h * 60 + mi, ms: ms };
}

/* Test helper: writes EXIF (date, offset, GPS, orientation) into a JPEG.
   Only for building fixtures; the app never writes EXIF. */

function rationals(values, le) {
  const b = Buffer.alloc(values.length * 8);
  values.forEach(([n, d], i) => {
    if (le) { b.writeUInt32LE(n, i * 8); b.writeUInt32LE(d, i * 8 + 4); }
    else { b.writeUInt32BE(n, i * 8); b.writeUInt32BE(d, i * 8 + 4); }
  });
  return b;
}

function dms(deg) {
  const a = Math.abs(deg);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  const m = Math.floor(mFloat);
  const s = Math.round((mFloat - m) * 60 * 10000);
  return [[d, 1], [m, 1], [s, 10000]];
}

/* Build a TIFF block. opts: { date: "2026:12:05 14:02:11", offset: "+00:00", lat, lon, orientation, le } */
export function buildTiff(opts) {
  const le = !!opts.le;
  const u16 = (v) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(v) : b.writeUInt16BE(v); return b; };
  const u32 = (v) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(v) : b.writeUInt32BE(v); return b; };
  const ascii = (s) => Buffer.from(s + "\0", "latin1");

  /* layout: header(8) | IFD0 | ExifIFD | GPS IFD | data */
  const ifds = [];
  const ifd0 = [];
  if (opts.orientation) ifd0.push({ tag: 0x0112, type: 3, count: 1, inline: Buffer.concat([u16(opts.orientation), Buffer.alloc(2)]) });
  const exif = [];
  if (opts.date) exif.push({ tag: 0x9003, type: 2, data: ascii(opts.date) });
  if (opts.offset) exif.push({ tag: 0x9011, type: 2, data: ascii(opts.offset) });
  const gps = [];
  if (opts.lat !== undefined) {
    gps.push({ tag: 1, type: 2, count: 2, inline: Buffer.from((opts.lat >= 0 ? "N" : "S") + "\0\0\0", "latin1") });
    gps.push({ tag: 2, type: 5, data: rationals(dms(opts.lat), le) });
    gps.push({ tag: 3, type: 2, count: 2, inline: Buffer.from((opts.lon >= 0 ? "E" : "W") + "\0\0\0", "latin1") });
    gps.push({ tag: 4, type: 5, data: rationals(dms(opts.lon), le) });
  }
  if (exif.length) ifd0.push({ tag: 0x8769, type: 4, count: 1, ptr: "exif" });
  if (gps.length) ifd0.push({ tag: 0x8825, type: 4, count: 1, ptr: "gps" });
  ifds.push(["ifd0", ifd0]);
  if (exif.length) ifds.push(["exif", exif]);
  if (gps.length) ifds.push(["gps", gps]);

  const ifdSize = (entries) => 2 + entries.length * 12 + 4;
  const offsets = {};
  let pos = 8;
  ifds.forEach(([name, entries]) => { offsets[name] = pos; pos += ifdSize(entries); });
  const dataParts = [];
  ifds.forEach(([, entries]) => entries.forEach((e) => {
    if (e.data) {
      e.count = e.type === 5 ? e.data.length / 8 : e.data.length;
      if (e.data.length <= 4) { e.inline = Buffer.concat([e.data, Buffer.alloc(4 - e.data.length)]); delete e.data; }
      else { e.dataOffset = pos; dataParts.push(e.data); pos += e.data.length; }
    }
  }));
  const parts = [Buffer.from(le ? "II" : "MM", "latin1"), u16(42), u32(8)];
  ifds.forEach(([, entries]) => {
    parts.push(u16(entries.length));
    entries.forEach((e) => {
      parts.push(u16(e.tag), u16(e.type), u32(e.count));
      if (e.ptr) parts.push(u32(offsets[e.ptr]));
      else if (e.dataOffset !== undefined) parts.push(u32(e.dataOffset));
      else parts.push(e.inline);
    });
    parts.push(u32(0));
  });
  dataParts.forEach((d) => parts.push(d));
  return Buffer.concat(parts);
}

/* Insert an APP1 Exif segment straight after SOI. */
export function jpegWithExif(jpeg, opts) {
  const tiff = buildTiff(opts);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([jpeg.slice(0, 2), Buffer.from([0xff, 0xe1]), len, payload, jpeg.slice(2)]);
}

/* A minimal HEIF container holding an Exif item (no image data; enough for the reader). */
export function heifWithExif(opts) {
  const tiff = buildTiff(opts);
  const exifItem = Buffer.concat([Buffer.from([0, 0, 0, 6]), Buffer.from("Exif\0\0", "latin1"), tiff]);
  const box = (type, ...content) => {
    const body = Buffer.concat(content);
    const h = Buffer.alloc(8);
    h.writeUInt32BE(body.length + 8);
    h.write(type, 4, "latin1");
    return Buffer.concat([h, body]);
  };
  const full = (type, version, ...content) => box(type, Buffer.from([version, 0, 0, 0]), ...content);
  const ftyp = box("ftyp", Buffer.from("heic", "latin1"), Buffer.from([0, 0, 0, 0]), Buffer.from("mif1heic", "latin1"));
  const hdlr = full("hdlr", 0, Buffer.alloc(4), Buffer.from("pict", "latin1"), Buffer.alloc(12), Buffer.from("\0", "latin1"));
  const infe = (id, type) => full("infe", 2, Buffer.from([id >> 8, id & 255, 0, 0]), Buffer.from(type, "latin1"), Buffer.from("\0", "latin1"));
  const iinf = full("iinf", 0, Buffer.from([0, 2]), infe(1, "hvc1"), infe(2, "Exif"));
  const ilocFor = (offset) => {
    /* version 0, offset_size 4, length_size 4, base_offset_size 0 */
    const items = Buffer.alloc(2 + 2 * (2 + 2 + 2 + 8));
    let p = 0;
    items.writeUInt16BE(2, p); p += 2;
    [[1, 0, 0], [2, offset, exifItem.length]].forEach(([id, off, len]) => {
      items.writeUInt16BE(id, p); p += 2;
      items.writeUInt16BE(0, p); p += 2; /* data_reference_index */
      items.writeUInt16BE(1, p); p += 2; /* extent_count */
      items.writeUInt32BE(off, p); p += 4;
      items.writeUInt32BE(len, p); p += 4;
    });
    return full("iloc", 0, Buffer.from([0x44, 0x00]), items);
  };
  /* two passes: work out where mdat's data starts */
  const metaLen = full("meta", 0, hdlr, iinf, ilocFor(0)).length;
  const dataStart = ftyp.length + metaLen + 8;
  const meta = full("meta", 0, hdlr, iinf, ilocFor(dataStart));
  return Buffer.concat([ftyp, meta, box("mdat", exifItem)]);
}

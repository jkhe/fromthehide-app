/* A localStorage dump shaped exactly like the original single-file app
   (schema version 0), including the awkward cases. */
export function v0Fixture() {
  const t = (iso) => new Date(iso).getTime();
  return {
    "fth-prompt-scores": JSON.stringify({
      "Find where two surfaces occupy the same space without touching": 3,
      "What's allowed to be seen, and what isn't.": -0.5,
      "One lens. No swapping, whatever happens.": 1,
      "Something should be almost legible. Stop before it resolves": -2,
      "A prompt that was deleted from the code long ago": 2
    }),
    "fth-fieldlog": JSON.stringify([
      { shade: "Peacock", note: "bus shelter, Brockley Rise", timestamp: t("2026-10-02T09:15:00Z"), returned: true },
      { shade: "Rust + Sky", note: "saved pairing", timestamp: t("2026-10-05T18:00:00Z"), returned: false },
      { shade: null, note: "[walked past] man with a mirror", timestamp: t("2026-11-20T16:40:00Z"), returned: false },
      { shade: "Not A Shade", note: "free text shade", timestamp: t("2026-11-21T12:00:00Z"), returned: false },
      { shade: "Hot + Teal + Bone", note: "saved pairing", timestamp: t("2026-11-22T12:00:00Z"), returned: false }
    ]),
    "fth-last-return": String(t("2026-11-28T08:00:00Z")),
    "fth-lenses-today": JSON.stringify(["Ricoh 28mm", "Zeiss Sonnar 50mm", "Elmarit-R 180mm"]),
    "fth-session-count": "37",
    "fth-last-opened-date": "2026-12-04",
    "fth-locations-removed": JSON.stringify(["bank", "skygarden", "canvey"]),
    "fth-locations-custom": JSON.stringify([
      { id: "c1", name: "Ladywell Fields", section: "MINE" },
      { id: "c2", name: "Catford Broadway", section: "south east" },
      { id: "c3", name: "Elephant Park", section: "SOUTH BANK & BERMONDSEY" }
    ]),
    "fth-hides": JSON.stringify([
      { name: "Wetherspoons, Brockley", note: "my own note about the window seats", timestamp: t("2026-09-01T10:00:00Z") },
      { name: "Lewisham bus garage", note: "from the bridge", timestamp: t("2026-09-03T10:00:00Z") }
    ]),
    "fth-location-logs": JSON.stringify({
      "battersea": [
        { text: "Turbine Hall at 4pm, light shafts gone by 4.20", timestamp: t("2026-11-01T16:30:00Z") },
        { text: "second visit, escalators", timestamp: t("2026-11-15T13:00:00Z") }
      ],
      "c1": [{ text: "frost on the benches", timestamp: t("2026-11-30T08:10:00Z") }]
    })
  };
}

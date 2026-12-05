/* Static reference data. Moved verbatim from the original index.html
   (only change: the family label "Gray" is now "Grey"). */

export const FAMILIES = [
  { name: "Blue", colours: [
    ["Peacock","#006B8F"],
    ["Sky","#87CEEB"],
    ["Cyan","#00B4D8"],
    ["Electric","#0047AB"],
    ["Cobalt","#1A4B8C"],
    ["Swimming Pool","#4FC3F7"],
    ["Robin's Egg","#96C8D8"],
    ["Denim","#5B7FA6"],
    ["Baby","#AED9E0"],
    ["Ultramarine","#3F00FF"],
    ["Navy","#001F5B"],
    ["Sapphire","#0F52BA"],
    ["Pale","#C8DCF0"],
    ["Powder","#B0C4DE"],
    ["Midnight","#0D1B2A"]
  ]},
  { name: "Black", colours: [
    ["Ink","#1C1C2E"],
    ["Pitch","#0A0A0A"],
    ["Licorice","#1A0B00"],
    ["Obsidian","#1B1B1B"],
    ["Asphalt","#2C2C2C"],
    ["Ebony","#0F0F0F"],
    ["Jet","#141414"],
    ["Raven","#0D0D0D"],
    ["Matte","#1A1A1A"]
  ]},
  { name: "Pink", colours: [
    ["Blush","#F5C6C6"],
    ["Hot","#FF69B4"],
    ["Puce","#CC8899"],
    ["Bubblegum","#FF85A2"],
    ["Amaranth","#E52B50"],
    ["Coral","#FF6B6B"],
    ["Cherry Blossom","#FFB7C5"],
    ["Salmon","#FA8072"],
    ["Flamingo","#F4A7A3"],
    ["Rose","#D4667A"]
  ]},
  { name: "Grey", colours: [
    ["Smoke","#A9A9A9"],
    ["Charcoal","#3D3D3D"],
    ["Ash","#B2BEB5"],
    ["Haze","#D4D8DD"],
    ["Iron","#48494B"],
    ["Slate","#708090"],
    ["Silver","#C0C0C0"],
    ["Taupe","#8B8680"]
  ]},
  { name: "White", colours: [
    ["Alabaster","#F2F0EB"],
    ["Cream","#FFFDD0"],
    ["Linen","#FAF0E6"],
    ["Ivory","#FFFFF0"],
    ["Ghost","#F8F8FF"],
    ["Pearl","#F0EAD6"],
    ["Lily","#F7F7F7"],
    ["Cloud","#F4F4F4"],
    ["Bone","#E8DCC8"],
    ["Snow","#FFFAFA"]
  ]},
  { name: "Purple", colours: [
    ["Royal","#7851A9"],
    ["Lavender","#B57EDC"],
    ["Plum","#8E4585"],
    ["Orchid","#DA70D6"],
    ["Mauve","#C8A2C8"],
    ["Amethyst","#9966CC"],
    ["Lilac","#C8A2C8"],
    ["Magenta","#CC00CC"],
    ["Violet","#7F00FF"],
    ["Wine","#722F37"]
  ]},
  { name: "Red", colours: [
    ["Scarlet","#FF2400"],
    ["Raspberry","#C0224D"],
    ["Crimson","#DC143C"],
    ["Ruby","#9B111E"],
    ["Vermilion","#E34234"],
    ["Oxblood","#4A0000"],
    ["Burgundy","#800020"],
    ["Maroon","#800000"],
    ["Auburn","#A52A2A"]
  ]},
  { name: "Yellow", colours: [
    ["Lemon","#FFF44F"],
    ["Goldenrod","#DAA520"],
    ["Blonde","#FAF0BE"],
    ["Canary","#FFEF00"],
    ["Gold","#FFD700"],
    ["Butter","#FFFAA0"],
    ["Citrine","#E4D00A"],
    ["Piss","#C9A227"]
  ]},
  { name: "Orange", colours: [
    ["Peach","#FFCBA4"],
    ["Poppy","#E95239"],
    ["Carrot","#ED9121"],
    ["Tangerine","#F28500"],
    ["Melon","#FDB99B"],
    ["Honey","#FFC30B"],
    ["Tiger","#FC6A03"],
    ["Amber","#FFBF00"],
    ["Pumpkin","#FF7518"],
    ["Harvest Gold","#DA9100"],
    ["Rust","#B7410E"]
  ]},
  { name: "Brown", colours: [
    ["Beige","#F5F5DC"],
    ["Chocolate","#3D1C02"],
    ["Sand","#C2B280"],
    ["Russet","#80461B"],
    ["Dirt","#9B7653"],
    ["Copper","#B87333"],
    ["Ochre","#CC7722"],
    ["Golden","#A67C52"],
    ["Bronze","#CD7F32"],
    ["Cinnamon","#D2691E"]
  ]},
  { name: "Green", colours: [
    ["Jungle","#1A7A4A"],
    ["Seafoam","#9FE2BF"],
    ["Mint","#98FF98"],
    ["Turquoise","#40E0D0"],
    ["Teal","#008080"],
    ["Grass","#5A8A3C"],
    ["Avocado","#568203"],
    ["Chartreuse","#7FFF00"],
    ["Emerald","#50C878"],
    ["Poison","#4CAF50"],
    ["Sage","#8FAE8B"],
    ["Jade","#00A86B"]
  ]}
];

export const ALL_SHADES = [];
FAMILIES.forEach((family) => {
  family.colours.forEach((c) => {
    ALL_SHADES.push({ name: c[0], hex: c[1], family: family.name });
  });
});

export const SHADE_BY_NAME = {};
ALL_SHADES.forEach((s) => { SHADE_BY_NAME[s.name] = s; });

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const SHADE_NAME_REGEX = new RegExp(
  "\\b(" + ALL_SHADES
    .map((s) => s.name)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join("|") + ")\\b",
  "g"
);

/* Seed lens records. Descriptions are the original LENS tab text.
   Pace keeps the original PACE_MAP. */
export const SEED_LENSES = [
  {"id":"ricoh-28","name":"Ricoh 28mm","focal":28,"focus":"AF","pace":"reactive","desc":"Immersive. You are inside the rhythm of the street, not observing it. The world comes to you at full density. Everything is present simultaneously. Use when you want to disappear."},
  {"id":"sigma-45","name":"Sigma 45mm","focal":45,"focus":"AF","pace":"reactive","desc":"The world as it presents itself. Neither wide nor compressed. No particular agenda. The most honest focal length — it doesn't impose a way of seeing. Use when you don't know what you're looking for."},
  {"id":"skopar-50","name":"Voigtländer Skopar 50mm","focal":50,"focus":"MF","pace":"slow","desc":"Reliable and exact. No drift, no surprises — wherever you set focus and aperture, that's what you get. Genuine focus tab for fast, confident manual work. Use when the shot depends on trusting the lens completely, not on its mood."},
  {"id":"sigma-90","name":"Sigma 90mm","focal":90,"focus":"AF","pace":"reactive","desc":"The beginning of selection. You are choosing what to compress, what to exclude. The world starts to flatten. Subjects separate from their contexts. Use when you know what you're looking for but not where it is."},
  {"id":"elmarit-135","name":"Elmarit-R 135mm","focal":135,"focus":"MF","pace":"slow","desc":"Compression and surfaces. Distance closes. The far becomes adjacent to the near. Colour fields flatten. You are a long way from your subject and that distance is the image. Use when you want to see the city as colour rather than as place."},
  {"id":"telyt-180","name":"APO-Telyt-R 180mm","focal":180,"focus":"MF","pace":"slow","desc":"Sharpest at real distance, weaker up close — don't use it under 3 metres. Lightest of the long lenses. Use for compression from genuine range, and for gestures you've already anticipated and are simply waiting on, not ones you're chasing."}
];

/* Names used by the original app before the lens rename. */
export const LENS_RENAME_MAP = {
  "Zeiss Sonnar 50mm": "Voigtländer Skopar 50mm",
  "Elmarit-R 180mm": "APO-Telyt-R 180mm"
};

/* LOCAL: pinned at the top of LOCATIONS. */
export const LOCAL_LOCATIONS = [
  { id: "brockley", name: "Brockley" },
  { id: "foresthill", name: "Forest Hill" },
  { id: "sydenham", name: "Sydenham" },
  { id: "newcross", name: "New Cross" }
];

/* OCCASIONAL: the original central and day-trip sections, verbatim. */
export const OCCASIONAL_SECTIONS = [
  { name: "THE CITY & BANK", locations: [
    {"id":"bank","name":"Bank junction and Cornhill"},
    {"id":"alleys","name":"Birchin Lane / Change Alley / Ball Court"},
    {"id":"threadneedle","name":"Threadneedle Street compression"},
    {"id":"rood","name":"Rood Lane — double-lighting effect"},
    {"id":"fleet","name":"Fleet Street"},
    {"id":"temple","name":"Temple and Inns of Court"},
    {"id":"barbican","name":"Barbican estate and conservatory"},
    {"id":"onenewchange","name":"One New Change rooftop"},
    {"id":"stpauls","name":"St Paul's and Peter's Hill"},
    {"id":"garden120","name":"Garden at 120 — Fenchurch St rooftop (free)"},
    {"id":"skygarden","name":"Sky Garden (book 3 weeks ahead)"}
  ]},
  { name: "SOUTH BANK & BERMONDSEY", locations: [
    {"id":"southbank","name":"South Bank riverside walk"},
    {"id":"waterloo","name":"Waterloo Bridge"},
    {"id":"tate","name":"Tate Modern Blavatnik viewing level (free)"},
    {"id":"millennium","name":"Millennium Bridge"},
    {"id":"borough","name":"Borough Market interior"},
    {"id":"bermondsey","name":"Bermondsey Street"},
    {"id":"shadthames","name":"Shad Thames"},
    {"id":"maltby","name":"Maltby Street / Spa Terminus (Sat/Sun only)"}
  ]},
  { name: "EAST LONDON", locations: [
    {"id":"shoreditch","name":"Shoreditch and Brick Lane"},
    {"id":"columbia","name":"Columbia Road flower market (Sunday only)"},
    {"id":"spitalfields","name":"Spitalfields Market"},
    {"id":"whitechapel","name":"Whitechapel"}
  ]},
  { name: "WEST END", locations: [
    {"id":"soho","name":"Soho — night shooting"},
    {"id":"chinatown","name":"Chinatown"},
    {"id":"nealyard","name":"Neal's Yard — colour"},
    {"id":"sevendials","name":"Seven Dials"},
    {"id":"covent","name":"Covent Garden"}
  ]},
  { name: "NORTH LONDON", locations: [
    {"id":"kingscross","name":"King's Cross / Coal Drops Yard"},
    {"id":"camden","name":"Camden Market and canal"},
    {"id":"primrose","name":"Primrose Hill viewpoint"}
  ]},
  { name: "SOUTH EAST — NEAR YOU", locations: [
    {"id":"peckham","name":"Peckham Levels"},
    {"id":"brixton","name":"Brixton Village and Market Row"},
    {"id":"horniman","name":"Horniman Conservatory and Aquarium"},
    {"id":"blackfriars","name":"Blackfriars Bridge and station"},
    {"id":"greenwich","name":"Greenwich and Deptford Creek"}
  ]},
  { name: "FURTHER AFIELD", locations: [
    {"id":"canary","name":"Canary Wharf and Adams Plaza Bridge"},
    {"id":"battersea","name":"Battersea Power Station"},
    {"id":"deal","name":"Deal, Kent — day trip"},
    {"id":"brighton","name":"Brighton — day trip"},
    {"id":"canvey","name":"Canvey Island — day trip"}
  ]}
];

/* Hides seeded on first run of the new version (added by name if missing). */
export const SEED_HIDES = [
  { name: "Wetherspoons, Brockley", note: "Seated 5-8m from windows onto the road, bus stop outside. Bus passengers silhouette against bright backgrounds; layered glass frames.", locationId: "brockley" },
  { name: "Krust, Forest Hill", note: "Concrete bench opposite, narrow uphill street, white-and-orange shopfront.", locationId: "foresthill" },
  { name: "Hand car wash, Brockley", note: "Blue barrels against brick.", locationId: "brockley" },
  { name: "Crofton Park shopfronts", note: "Coffee and Brunch (baby blue), Mind Fit (two-tone blue), First Glance Hair (white blind), Rivoli Ballroom (red doors on white).", locationId: null },
  { name: "Battersea Power Station", note: "Turbine Hall A light shafts, Control Rooms A/B, escalator overhang shadow bands.", locationId: "battersea" },
  { name: "Nine Elms", note: "Low Line viaduct arches, deep shade in any weather.", locationId: null },
  { name: "Canary Wharf", note: "HSBC back-lit wall.", locationId: "canary" }
];

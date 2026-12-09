"use strict";
(() => {
  // planning/Play B-roll/kit/core.js
  var FRAME = { w: 1080, h: 1920, safe: { x0: 65, x1: 960, y0: 250, y1: 1580 } };
  var TOKENS = {
    /** The ground. */
    paper: "#F3F0EA",
    "paper-lit": "#FBFAF6",
    "paper-shade": "#E2DACB",
    "paper-dark": "#CFC5B3",
    /** Line, text, the mechanism tray, ink critters. */
    ink: "#171717",
    "ink-lit": "#2B2926",
    "ink-shade": "#101010",
    "ink-dark": "#0A0A0A",
    /** The hero only (and at most one UI action button). */
    orange: "#FF5E1A",
    "orange-lit": "#FF7A3D",
    "orange-shade": "#E8541C",
    "orange-dark": "#C8430F",
    /** Helios green: status, structure, green critters. */
    green: "#138510",
    "green-lit": "#5D9831",
    "green-shade": "#036A29",
    "green-dark": "#013D1F",
    /** Room walls, with their wainscot and trim. */
    wall: "#F1E9DA",
    wainscot: "#E4D8C3",
    trim: "#CDBFA6",
    /** Room floors, with their board lines. */
    floor: "#E2DACB",
    board: "#D3C9B6",
    /** Systems (servers, routers, machines); rugs; the dusk room. */
    slate: "#6684B0",
    "slate-lit": "#86A1C8",
    "slate-shade": "#4F6B94",
    "slate-dark": "#34496A",
    /** Data and key objects. */
    mustard: "#E0AB3E",
    "mustard-lit": "#F3C65E",
    "mustard-shade": "#C38F29",
    "mustard-dark": "#8F6418",
    /** The payoff thing. */
    teal: "#46978F",
    "teal-lit": "#5DB5AE",
    "teal-shade": "#357A74",
    "teal-dark": "#24534F",
    /** Furniture. */
    wood: "#9A7250",
    "wood-lit": "#B48A62",
    "wood-shade": "#7E5B3E",
    "wood-dark": "#5E432D",
    /** Plants. */
    leaf: "#5F8F48",
    "leaf-lit": "#7FAE62",
    "leaf-shade": "#4A7438",
    "leaf-dark": "#355428",
    /** Small accents only. */
    red: "#B4473A",
    "red-lit": "#D27665",
    "red-shade": "#91372D",
    "red-dark": "#5F231C",
    /** Glass, sky. */
    window: "#BFD3EC",
    /** White critters, cards, pills. */
    white: "#FFFFFF"
  };
  var PALETTE = ["paper", "ink", "orange", "green", "slate", "mustard", "teal", "wood", "leaf", "red"];
  var hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  var toLin = (c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  var toGam = (c) => c <= 31308e-7 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  function mixHex(a, b, t) {
    const A = hexRgb(a);
    const B = hexRgb(b);
    const k = Math.min(1, Math.max(0, t));
    return "#" + A.map((v, i) => {
      const l = toLin(v / 255) * (1 - k) + toLin(B[i] / 255) * k;
      return Math.round(Math.min(1, Math.max(0, toGam(l))) * 255).toString(16).padStart(2, "0");
    }).join("").toUpperCase();
  }
  var clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  var GROUNDS = {
    paper: { fill: TOKENS.paper, dark: false },
    white: { fill: TOKENS.white, dark: false }
  };
  var CRITTER_CM = 72;
  var CRITTER_PX = 152;
  var PX_PER_CM = CRITTER_PX / CRITTER_CM;
  function backOut(s, x) {
    const u = x - 1;
    return 1 + (s + 1) * u * u * u + s * u * u;
  }
  var SPRING_ZETA = 0.38;
  var SPRING_OMEGA = 13;
  function springRaw(t) {
    const wd = SPRING_OMEGA * Math.sqrt(1 - SPRING_ZETA * SPRING_ZETA);
    const decay = Math.exp(-SPRING_ZETA * SPRING_OMEGA * t);
    return 1 - decay * (Math.cos(wd * t) + SPRING_ZETA * SPRING_OMEGA / wd * Math.sin(wd * t));
  }
  var SPRING_END = springRaw(1);
  var POLARITY = {
    linear: (t) => t,
    /** Fast in, hard stop: arrivals, landings, impacts, verdicts. */
    slam: (t) => t <= 0 ? 0 : t >= 1 ? 1 : (1 - Math.pow(2, -11 * t)) / (1 - Math.pow(2, -11)),
    /** Instant, tiny overshoot: state flips, switches, counters. Lands by 55%, then holds. */
    snap: (t) => t <= 0 ? 0 : t >= 0.55 ? 1 : backOut(1.6, t / 0.55),
    /** Slow start, accelerating: build-ups that end in an impact. */
    "ramp-up": (t) => t * t * t,
    /** Slow, fast, slow: repositioning, release after a peak. */
    glide: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    /** Overshoot and settle: objects with weight, physical bounces. */
    spring: (t) => t <= 0 ? 0 : t >= 1 ? 1 : springRaw(t) + t * (1 - SPRING_END),
    /** Goes, then pulls back to where it started: false starts, refusals, rejections. */
    reverse: (t) => {
      if (t <= 0 || t >= 1) return 0;
      const turn = 0.58;
      if (t < turn) return Math.sin(Math.PI / 2 * (t / turn));
      return 1 - POLARITY.slam((t - turn) / (1 - turn));
    },
    /** Near-constant and slow: the tension hold only (V-10). */
    drift: (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2
  };
  POLARITY.ramp = POLARITY.linear;
  var ISO_COS = Math.cos(Math.PI / 6);

  // planning/Play B-roll/kit/wear.js
  var tk = (n) => TOKENS[n];
  var pc = (body) => body === "ink" ? WHITE : INK;
  var GLASS = mixHex(TOKENS["paper-lit"], TOKENS.window, 0.52);
  var GREY_LIGHT = mixHex(TOKENS.white, TOKENS.ink, 0.495);
  var GREY_DARK = mixHex(TOKENS.ink, TOKENS.white, 0.034);
  var HEADS = ["toque", "hardhat", "nursecap", "cap", "beanie", "gradcap", "beret", "fedora", "sunhat", "headphones", "glasses"];
  var HANDS = ["cup", "briefcase", "book", "palette", "tray", "football", "docbag", "magnifier", "envelope", "wateringcan", "flask", "camera"];
  var HEAD_TONES = ["slate", "mustard", "teal", "red"];
  var ROLES = {
    chef: { head: "toque" },
    builder: { head: "hardhat" },
    nurse: { head: "nursecap" },
    doctor: { hand: "docbag" },
    waiter: { hand: "tray", bowtie: true },
    "office worker": { hand: "briefcase" },
    developer: { head: "headphones" },
    librarian: { head: "glasses", hand: "book" },
    barista: { hand: "cup" },
    coach: { head: "cap", hand: "football" },
    student: { head: "gradcap" },
    artist: { head: "beret", hand: "palette" },
    detective: { head: "fedora", hand: "magnifier" },
    "mail carrier": { head: "cap", hand: "envelope", headTone: "slate" },
    gardener: { head: "sunhat", hand: "wateringcan" },
    scientist: { head: "glasses", hand: "flask" },
    photographer: { hand: "camera" }
  };
  var HAND_POSE = { football: "fist", docbag: "fist", cup: "fist", briefcase: "fist", book: "fist", palette: "fist", tray: "shrug", magnifier: "point", envelope: "fist", wateringcan: "fist", flask: "fist", camera: "fist" };
  var GRIP = { football: [1.3, 26, 6], docbag: [1.2, 2, -4], cup: [1.55, 19, 8], briefcase: [1.25, 2, -4], book: [1.45, 20, 12], palette: [1.35, 10, 4], tray: [1.35, 4, 6], magnifier: [1.3, 0, 0], envelope: [1.45, 10, 6], wateringcan: [1.25, 2, -4], flask: [1.5, 22, 8], camera: [1.45, 26, 12] };
  var FRONT = ["cup", "book", "flask", "football", "camera"];
  function headSvg(kind, body, tone = null) {
    const c = tone ? tk(tone) : pc(body);
    switch (kind) {
      case "cap":
        return `<g transform="rotate(-6 100 40)"><path d="M78 43 C78 26 88 19 100 19 C112 19 122 26 122 43 Z" fill="${c}"/><path d="M118 39 Q134 37 144 42 Q136 47 118 44 Z" fill="${c}"/></g>`;
      case "beanie":
        return `<g transform="rotate(18 128 44)"><path d="M108 46 C108 30 116 23 126 23 C136 23 144 30 144 46 Z" fill="${c}"/><rect x="105" y="41" width="42" height="8" rx="4" fill="${c}"/><circle cx="126" cy="19" r="6" fill="${c}"/></g>`;
      case "toque":
        return `<path d="M84 44 V32 C74 30 74 16 84 15 C86 6 98 4 102 10 C108 4 120 8 118 16 C128 18 126 30 116 32 V44 Z" fill="${WHITE}" stroke="${INK}" stroke-width="2.5"/>`;
      case "hardhat":
        return `<path d="M80 41 C80 25 89 18 100 18 C111 18 120 25 120 41 Z" fill="${tk("mustard")}"/><rect x="74" y="38" width="52" height="6" rx="3" fill="${tk("mustard")}"/>`;
      // the classic folded nurse's cap with a red cross: white, ink edge
      case "nursecap":
        return `<path d="M78 44 L82 26 Q100 20 118 26 L122 44 Z" fill="${WHITE}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M97 28 h6 v5 h5 v6 h-5 v5 h-6 v-5 h-5 v-6 h5 Z" fill="${tk("red")}"/>`;
      case "gradcap":
        return `<path d="M100 18 L132 28 L100 38 L68 28 Z" fill="${c}"/><rect x="86" y="30" width="28" height="12" rx="3" fill="${c}"/><path d="M128 29 V42" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
      case "beret":
        return `<g transform="rotate(-10 100 36)"><ellipse cx="98" cy="36" rx="28" ry="8" fill="${tk("teal")}"/><path d="M98 28 V23" stroke="${tk("teal")}" stroke-width="3" stroke-linecap="round"/></g>`;
      // pinched crown, a band, a short brim
      case "fedora":
        return `<g transform="rotate(-5 100 40)"><path d="M82 40 L85 22 Q92 18 100 24 Q108 18 115 22 L118 40 Z" fill="${c}"/><rect x="66" y="37" width="68" height="7" rx="3.5" fill="${c}"/><rect x="83" y="32" width="34" height="5" fill="${body !== "ink" ? tk("wood-shade") : GREY_LIGHT}"/></g>`;
      // a wide straw brim and a band
      case "sunhat":
        return `<path d="M84 40 C84 26 92 20 100 20 C108 20 116 26 116 40 Z" fill="${tk("mustard-lit")}"/><ellipse cx="100" cy="41" rx="34" ry="6" fill="${tk("mustard")}"/><rect x="85" y="33" width="30" height="5" fill="${tk("teal")}"/>`;
      case "headphones": {
        const h = pc(body);
        return `<path d="M34 92 Q36 18 100 16 Q164 18 166 92" fill="none" stroke="${h}" stroke-width="8" stroke-linecap="round"></path><rect x="20" y="80" width="22" height="40" rx="10" fill="${h}"></rect><rect x="158" y="80" width="22" height="40" rx="10" fill="${h}"></rect>`;
      }
      case "glasses": {
        const h = pc(body);
        return `<g fill="none" stroke="${h}" stroke-width="5"><circle cx="74" cy="96" r="27"></circle><circle cx="126" cy="96" r="27"></circle><path d="M101 94 Q100 90 99 94"></path></g>`;
      }
      default:
        throw new Error(`HX: head piece "${kind}" must be one of ${HEADS.join(", ")}`);
    }
  }
  var bowtieSvg = (body) => {
    const c = pc(body);
    return `<path d="M100 142 L86 135 L86 149 Z M100 142 L114 135 L114 149 Z" fill="${c}"/><circle cx="100" cy="142" r="4" fill="${c}"/>`;
  };
  var PROPS = {
    // a takeaway cup: white cup, wood sleeve, ink lid, steam
    cup: (x, y) => `<path d="M${f(x - 14)} ${f(y - 30)} L${f(x + 14)} ${f(y - 30)} L${f(x + 10)} ${f(y + 8)} L${f(x - 10)} ${f(y + 8)} Z" fill="${WHITE}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M${f(x - 12.5)} ${f(y - 18)} L${f(x + 12.5)} ${f(y - 18)} L${f(x + 11.2)} ${f(y - 4)} L${f(x - 11.2)} ${f(y - 4)} Z" fill="${tk("wood")}"/><rect x="${f(x - 17)}" y="${f(y - 37)}" width="34" height="8" rx="3" fill="${INK}"/><path d="M${f(x - 5)} ${f(y - 44)} q-5 -7 0 -14 M${f(x + 5)} ${f(y - 44)} q5 -7 0 -14" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linecap="round" opacity="0.55"/>`,
    // hangs from the hand: a handle loop, a wood case, a clasp
    briefcase: (x, y) => `<path d="M${f(x - 9)} ${f(y + 8)} V${f(y - 4)} Q${f(x)} ${f(y - 12)} ${f(x + 9)} ${f(y - 4)} V${f(y + 8)}" stroke="${tk("wood-shade")}" stroke-width="5" fill="none"/><rect x="${f(x - 26)}" y="${f(y + 6)}" width="52" height="36" rx="6" fill="${tk("wood")}"/><rect x="${f(x - 26)}" y="${f(y + 6)}" width="52" height="10" rx="5" fill="${tk("wood-shade")}"/><rect x="${f(x - 5)}" y="${f(y + 13)}" width="10" height="8" rx="2" fill="${tk("mustard")}"/>`,
    book: (x, y) => `<g transform="rotate(-12 ${f(x)} ${f(y)})"><rect x="${f(x - 16)}" y="${f(y - 42)}" width="34" height="46" rx="3" fill="${tk("slate")}"/><rect x="${f(x + 12)}" y="${f(y - 40)}" width="5" height="42" fill="${WHITE}"/><rect x="${f(x - 12)}" y="${f(y - 32)}" width="16" height="4" rx="2" fill="${tk("slate-shade")}"/></g>`,
    // a kidney-shaped palette, a thumb hole, three paints, a brush
    palette: (x, y) => `<path d="M${f(x - 30)} ${f(y - 14)} C${f(x - 32)} ${f(y - 40)} ${f(x + 16)} ${f(y - 46)} ${f(x + 26)} ${f(y - 24)} C${f(x + 32)} ${f(y - 10)} ${f(x + 16)} ${f(y)} ${f(x + 4)} ${f(y - 6)} C${f(x - 6)} ${f(y - 10)} ${f(x - 12)} ${f(y + 6)} ${f(x - 22)} ${f(y + 2)} C${f(x - 28)} ${f(y)} ${f(x - 30)} ${f(y - 6)} ${f(x - 30)} ${f(y - 14)} Z" fill="${tk("mustard-lit")}"/><circle cx="${f(x - 14)}" cy="${f(y - 30)}" r="5" fill="${tk("teal")}"/><circle cx="${f(x)}" cy="${f(y - 34)}" r="5" fill="${tk("red")}"/><circle cx="${f(x + 14)}" cy="${f(y - 28)}" r="5" fill="${tk("slate")}"/><path d="M${f(x + 8)} ${f(y - 6)} L${f(x + 34)} ${f(y - 50)}" stroke="${tk("wood-shade")}" stroke-width="4" stroke-linecap="round"/><path d="M${f(x + 32)} ${f(y - 46)} l6 -10" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
    // held up at the shoulder, a glass on it
    tray: (x, y, b) => `<path d="M${f(x - 10)} ${f(y - 30)} L${f(x - 6)} ${f(y - 52)} L${f(x + 12)} ${f(y - 52)} L${f(x + 14)} ${f(y - 30)} Z" fill="${GLASS}" stroke="${INK}" stroke-width="2.5"/><rect x="${f(x - 26)}" y="${f(y - 32)}" width="56" height="7" rx="3.5" fill="${b !== "ink" ? pc(b) : WHITE}"/><path d="M${f(x)} ${f(y - 25)} V${f(y - 4)}" stroke="${INK}" stroke-width="4"/>`,
    // a plump American football: a full oval with soft points, a lit upper half, laces, end stripes
    football: (x, y) => {
      const cx = x;
      const cy = y - 16;
      const body = `M${f(cx - 30)} ${f(cy)} C${f(cx - 28)} ${f(cy - 20)} ${f(cx - 12)} ${f(cy - 25)} ${f(cx)} ${f(cy - 25)} C${f(cx + 12)} ${f(cy - 25)} ${f(cx + 28)} ${f(cy - 20)} ${f(cx + 30)} ${f(cy)} C${f(cx + 28)} ${f(cy + 20)} ${f(cx + 12)} ${f(cy + 25)} ${f(cx)} ${f(cy + 25)} C${f(cx - 12)} ${f(cy + 25)} ${f(cx - 28)} ${f(cy + 20)} ${f(cx - 30)} ${f(cy)} Z`;
      const lit = `M${f(cx - 26)} ${f(cy - 4)} C${f(cx - 22)} ${f(cy - 19)} ${f(cx - 10)} ${f(cy - 22)} ${f(cx)} ${f(cy - 22)} C${f(cx + 10)} ${f(cy - 22)} ${f(cx + 22)} ${f(cy - 19)} ${f(cx + 26)} ${f(cy - 4)} C${f(cx + 12)} ${f(cy - 9)} ${f(cx - 12)} ${f(cy - 9)} ${f(cx - 26)} ${f(cy - 4)} Z`;
      let laces = "";
      for (let i = 0; i < 4; i++) laces += `<path d="M${f(cx - 6 + i * 4)} ${f(cy - 12)} V${f(cy - 4)}" stroke="${WHITE}" stroke-width="2.4" stroke-linecap="round"/>`;
      return `<g transform="rotate(-24 ${f(cx)} ${f(cy)})"><path d="${body}" fill="${tk("wood")}"/><path d="${lit}" fill="${tk("wood-lit")}"/><path d="M${f(cx - 19)} ${f(cy - 17)} Q${f(cx - 15)} ${f(cy)} ${f(cx - 19)} ${f(cy + 17)} M${f(cx + 19)} ${f(cy - 17)} Q${f(cx + 15)} ${f(cy)} ${f(cx + 19)} ${f(cy + 17)}" stroke="${WHITE}" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M${f(cx - 9)} ${f(cy - 8)} H${f(cx + 9)}" stroke="${WHITE}" stroke-width="3" stroke-linecap="round"/>${laces}</g>`;
    },
    // the doctor's bag: a rounded frame bag, the handle in the hand, a white panel with a cross
    docbag: (x, y, b) => {
      const c = b === "ink" ? GREY_DARK : INK;
      return `<path d="M${f(x - 9)} ${f(y + 8)} V${f(y - 4)} Q${f(x)} ${f(y - 12)} ${f(x + 9)} ${f(y - 4)} V${f(y + 8)}" stroke="${c}" stroke-width="5" fill="none"/><path d="M${f(x - 26)} ${f(y + 14)} Q${f(x - 24)} ${f(y + 6)} ${f(x - 14)} ${f(y + 6)} H${f(x + 14)} Q${f(x + 24)} ${f(y + 6)} ${f(x + 26)} ${f(y + 14)} L${f(x + 28)} ${f(y + 40)} Q${f(x + 28)} ${f(y + 44)} ${f(x + 24)} ${f(y + 44)} H${f(x - 24)} Q${f(x - 28)} ${f(y + 44)} ${f(x - 28)} ${f(y + 40)} Z" fill="${c}"/><rect x="${f(x - 26)}" y="${f(y + 10)}" width="52" height="5" fill="${tk("mustard")}"/><rect x="${f(x - 9)}" y="${f(y + 19)}" width="18" height="18" rx="3" fill="${WHITE}"/><path d="M${f(x - 2)} ${f(y + 22)} h4 v4 h4 v4 h-4 v4 h-4 v-4 h-4 v-4 h4 Z" fill="${tk("red")}"/>`;
    },
    // raised: the lens up and out, the handle in the hand
    magnifier: (x, y) => `<path d="M${f(x)} ${f(y)} L${f(x + 12)} ${f(y - 22)}" stroke="${tk("wood-shade")}" stroke-width="7" stroke-linecap="round"/><circle cx="${f(x + 20)}" cy="${f(y - 38)}" r="17" fill="${GLASS}" stroke="${INK}" stroke-width="5"/><path d="M${f(x + 12)} ${f(y - 44)} q4 -6 10 -6" stroke="${WHITE}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    envelope: (x, y) => `<g transform="rotate(-10 ${f(x)} ${f(y)})"><rect x="${f(x - 22)}" y="${f(y - 34)}" width="46" height="30" rx="3" fill="${WHITE}" stroke="${INK}" stroke-width="2.5"/><path d="M${f(x - 21)} ${f(y - 33)} L${f(x + 1)} ${f(y - 17)} L${f(x + 23)} ${f(y - 33)}" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linejoin="round"/><rect x="${f(x + 12)}" y="${f(y - 30)}" width="8" height="8" fill="${tk("red")}"/></g>`,
    // hangs from the hand by its top handle; the spout up and out
    wateringcan: (x, y) => `<path d="M${f(x - 10)} ${f(y + 10)} Q${f(x)} ${f(y - 12)} ${f(x + 10)} ${f(y + 10)}" stroke="${tk("teal")}" stroke-width="6" fill="none"/><path d="M${f(x - 20)} ${f(y + 8)} H${f(x + 18)} L${f(x + 16)} ${f(y + 40)} H${f(x - 18)} Z" fill="${tk("teal-lit")}"/><path d="M${f(x + 16)} ${f(y + 26)} L${f(x + 40)} ${f(y + 2)}" stroke="${tk("teal")}" stroke-width="7" stroke-linecap="round"/><rect x="${f(x + 36)}" y="${f(y - 4)}" width="12" height="9" rx="3" fill="${tk("teal")}" transform="rotate(-45 ${f(x + 42)} ${f(y)})"/>`,
    // an Erlenmeyer flask: glass, a liquid, a bubble
    flask: (x, y) => `<path d="M${f(x - 6)} ${f(y - 46)} H${f(x + 6)} V${f(y - 30)} L${f(x + 20)} ${f(y + 2)} Q${f(x + 22)} ${f(y + 8)} ${f(x + 14)} ${f(y + 8)} H${f(x - 14)} Q${f(x - 22)} ${f(y + 8)} ${f(x - 20)} ${f(y + 2)} L${f(x - 6)} ${f(y - 30)} Z" fill="${GLASS}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M${f(x - 13)} ${f(y - 12)} H${f(x + 13)} L${f(x + 19)} ${f(y + 2)} Q${f(x + 20)} ${f(y + 6)} ${f(x + 14)} ${f(y + 6)} H${f(x - 14)} Q${f(x - 20)} ${f(y + 6)} ${f(x - 19)} ${f(y + 2)} Z" fill="${tk("teal")}"/><circle cx="${f(x + 4)}" cy="${f(y - 20)}" r="3" fill="${tk("teal-lit")}"/><circle cx="${f(x - 2)}" cy="${f(y - 28)}" r="2" fill="${tk("teal-lit")}"/>`,
    // held up: a dark body, a white lens ring, a flash
    camera: (x, y, b) => {
      const c = b !== "ink" ? INK : GREY_DARK;
      return `<rect x="${f(x - 26)}" y="${f(y - 34)}" width="50" height="32" rx="6" fill="${c}"/><rect x="${f(x - 20)}" y="${f(y - 40)}" width="14" height="8" rx="2" fill="${c}"/><circle cx="${f(x)}" cy="${f(y - 18)}" r="10" fill="${WHITE}"/><circle cx="${f(x)}" cy="${f(y - 18)}" r="5.5" fill="${tk("slate")}"/><rect x="${f(x + 12)}" y="${f(y - 30)}" width="8" height="5" rx="1.5" fill="${tk("mustard")}"/>`;
    }
  };
  function handPropSvg(kind, x, y, body = "orange") {
    const draw = PROPS[kind];
    if (!draw) throw new Error(`HX: hand prop "${kind}" must be one of ${HANDS.join(", ")}`);
    return draw(x, y, body);
  }
  function handPoint(pose, side = 1) {
    const P2 = ARM_POSES[pose];
    if (!P2) throw new Error(`HX: arm pose "${pose}" must be one of ${Object.keys(ARM_POSES).join(", ")}`);
    let pts = P2;
    if (side > 0) pts = pts.map(([x2, y2]) => [200 - x2, y2]);
    const [a0, b0] = pts[0];
    const [x, y] = pts[pts.length - 1];
    return [a0 + (x - a0) * 0.82, b0 + (y - b0) * 0.82];
  }
  function heldPropSvg(kind, body = "orange", pose = HAND_POSE[kind]) {
    const [hx, hy] = handPoint(pose, 1);
    const [k, dx, dy] = GRIP[kind];
    const prop = `<g transform="translate(${f(hx + dx)} ${f(hy + dy)}) scale(${k}) translate(${f(-hx)} ${f(-hy)})">${handPropSvg(kind, hx, hy, body)}</g>`;
    return FRONT.includes(kind) ? prop : `${prop}<circle cx="${f(hx)}" cy="${f(hy)}" r="12" fill="${INK}"/>`;
  }
  function wear({ role = null, head, hand, bowtie, headTone } = {}) {
    if (role && role !== "bare" && !ROLES[role]) throw new Error(`HX: role "${role}" must be one of ${Object.keys(ROLES).join(", ")}, or 'bare'`);
    const R = role && ROLES[role] || {};
    const w = {
      role: role ?? null,
      head: head === void 0 ? R.head ?? null : head || null,
      hand: hand === void 0 ? R.hand ?? null : hand || null,
      bowtie: bowtie === void 0 ? !!R.bowtie : !!bowtie,
      headTone: headTone === void 0 ? R.headTone ?? null : headTone || null
    };
    if (w.head && !HEADS.includes(w.head)) throw new Error(`HX: head piece "${w.head}" must be one of ${HEADS.join(", ")}`);
    if (w.hand && !HANDS.includes(w.hand)) throw new Error(`HX: hand prop "${w.hand}" must be one of ${HANDS.join(", ")}`);
    if (w.headTone && !HEAD_TONES.includes(w.headTone)) throw new Error(`HX: headTone "${w.headTone}" must be one of ${HEAD_TONES.join(", ")}`);
    return w;
  }

  // planning/Play B-roll/kit/cast.js
  var INK = TOKENS.ink;
  var WHITE = TOKENS.white;
  var GREY = mixHex(TOKENS.white, TOKENS.ink, 0.218);
  var BODY_COLORS = { orange: TOKENS.orange, green: TOKENS.green, ink: INK, white: WHITE };
  var BODIES = Object.keys(BODY_COLORS);
  function bodyOf(body = "ink") {
    const c = BODY_COLORS[body];
    if (!c) throw new Error(`HX: critter body "${body}" must be one of ${BODIES.join(", ")} (orange is the hero's only)`);
    return c;
  }
  var CRITTER_CM2 = CRITTER_CM ?? 72;
  var CRITTER_PX2 = CRITTER_PX ?? 152;
  var PX_PER_CM2 = CRITTER_PX2 / CRITTER_CM2;
  var TILE = { size: 200, feet: 192, top: 40, cx: 100 };
  var tileScale = (s = 1) => CRITTER_PX2 / (TILE.feet - TILE.top) * s;
  function f(x) {
    const ax = Math.abs(x);
    let s;
    if (Number.isInteger(ax * 4) && !Number.isInteger(ax * 2)) {
      const fl = Math.floor(ax * 10);
      const n = fl % 2 === 0 ? fl : fl + 1;
      s = (n / 10).toFixed(1);
    } else s = ax.toFixed(1);
    if (x < 0 || Object.is(x, -0)) s = `-${s}`;
    return s.replace(/0+$/, "").replace(/\.$/, "");
  }
  var MOODS = {
    neutral: { p: [0, 0], lid: [0.06, 0.06], cr: false, es: [1, 1], tilt: 0, arms: ["down", "down"] },
    happy: { p: [0, -2], lid: [0, 0], cr: true, es: [1, 1], tilt: 0, arms: ["up", "up"] },
    curious: { p: [6, -6], lid: [0, 0], cr: false, es: [0.92, 1.14], tilt: -7, arms: ["down", "point"] },
    focused: { p: [0, 3], lid: [0.38, 0.38], cr: false, es: [1, 1], tilt: 0, arms: ["down", "chin"], small: true },
    surprised: { p: [0, 0], lid: [0, 0], cr: false, es: [1.16, 1.16], tilt: 0, arms: ["shrug", "shrug"], small: true },
    sly: { p: [8, 2], lid: [0.5, 0.42], cr: false, es: [1, 1], tilt: 4, arms: ["hips", "chin"] },
    worried: { p: [-1, 5], lid: [0.42, 0.04], cr: false, es: [1, 1], tilt: 0, arms: ["cheek", "cheek"] },
    angry: { p: [0, 4], lid: [0.08, 0.55], cr: false, es: [1, 1], tilt: 0, arms: ["fist", "fist"] },
    proud: { p: [0, -3], lid: [0.34, 0.34], cr: true, es: [1, 1], tilt: -3, arms: ["hips", "hips"] },
    sleepy: { p: [0, 6], lid: [0.64, 0.64], cr: false, es: [1, 1], tilt: 2, arms: ["droop", "droop"] }
  };
  var MOOD_NAMES = Object.keys(MOODS);
  var ARM_POSES = {
    down: [[33, 116], [19, 134], [23, 152]],
    up: [[35, 104], [15, 86], [20, 60]],
    hips: [[33, 110], [6, 126], [31, 150]],
    cheek: [[34, 120], [20, 104], [44, 90]],
    point: [[33, 112], [16, 104], [4, 86]],
    fist: [[33, 114], [24, 128], [15, 144]],
    chin: [[34, 122], [50, 166], [80, 148]],
    shrug: [[33, 110], [14, 112], [10, 90]],
    droop: [[33, 120], [28, 142], [31, 160]],
    wave: [[35, 104], [15, 86], [20, 60]]
  };
  var STATES = {
    idle: { mood: "neutral", look: "look", bob: "bob", arms: null },
    think: { mood: "neutral", look: "think", bob: "bob", arms: ["down", "chin"] },
    work: { mood: "focused", look: "scan", bob: "bob-fast", arms: ["down", "down"], steps: true },
    wait: { mood: "surprised", look: "waitlook", bob: "hop", arms: ["down", "wave"] },
    done: { mood: "happy", look: "", bob: "bounce", arms: ["up", "up"], noBlink: true }
  };
  var EYES = [[74, 96, -1], [126, 96, 1]];
  var RX = 20;
  var RY = 24;
  var cls = (c) => c ? ` class="${c}"` : "";
  function eye(cx, cy, side, m, color, s, blink, look, eyew, gaze) {
    const o = [`<g${cls(blink?.cls)}${blink?.tf ? ` transform="${blink.tf(cx, cy)}"` : ""}>`];
    const [px, py] = m.p;
    const rx = RX * s;
    const ry = RY * s;
    const k = m.small ? 0.7 : 1;
    const r = 11.5 * s * k;
    const qx = px * 0.8;
    const qy = py * 0.8;
    o.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${eyew}"></ellipse>`);
    const gz = gaze ? ` transform="translate(${f(gaze[0])} ${f(gaze[1])})"` : "";
    o.push(`<g${cls(look)}${gz}><circle cx="${f(cx + qx)}" cy="${f(cy + qy)}" r="${f(r)}" fill="${INK}"></circle></g>`);
    const [lo, li] = m.lid;
    if (lo > 0 || li > 0) {
      const y0 = cy - ry - 3;
      const H2 = 2 * ry + 6;
      const yo = y0 + lo * H2;
      const yi = y0 + li * H2;
      const xl = cx - rx - 4;
      const xr = cx + rx + 4;
      const [yl, yr] = side < 0 ? [yo, yi] : [yi, yo];
      o.push(`<polygon points="${f(xl)},${f(y0 - 2)} ${f(xr)},${f(y0 - 2)} ${f(xr)},${f(yr)} ${f(xl)},${f(yl)}" fill="${color}"></polygon>`);
    }
    if (m.cr) o.push(`<ellipse cx="${f(cx)}" cy="${f(cy + ry * 1.05)}" rx="${f(rx * 1.45)}" ry="${f(ry * 0.82)}" fill="${color}"></ellipse>`);
    o.push("</g>");
    return o.join("");
  }
  function arm(pose, side, c = "", extra = "") {
    let pts = ARM_POSES[pose];
    if (side > 0) pts = pts.map(([x, y]) => [200 - x, y]);
    const [a0, b0] = pts[0];
    pts = pts.map(([x, y]) => [a0 + (x - a0) * 0.82, b0 + (y - b0) * 0.82]);
    const [[a, b], [cx, cy], [e, gg]] = pts;
    return `<g${cls(c)}${extra}><path d="M${f(a)} ${f(b)} Q${f(cx)} ${f(cy)} ${f(e)} ${f(gg)}" fill="none" stroke="${INK}" stroke-width="20" stroke-linecap="round"></path><circle cx="${f(e)}" cy="${f(gg)}" r="12" fill="${INK}"></circle></g>`;
  }
  function check(name, value, list) {
    if (!(value in list)) throw new Error(`HX: critter ${name} "${value}" must be one of ${Object.keys(list).join(", ")}`);
  }
  function nearestPose(target, side, fallback) {
    if (!Array.isArray(target)) return fallback;
    const k = tileScale(1);
    const tx = TILE.cx + target[0] / k;
    const ty = TILE.feet + target[1] / k;
    let best = fallback;
    let bd = Infinity;
    for (const [name, P2] of Object.entries(ARM_POSES)) {
      const pts = side > 0 ? P2.map(([x, y]) => [200 - x, y]) : P2;
      const hx = pts[0][0] + (pts[2][0] - pts[0][0]) * 0.82;
      const hy = pts[0][1] + (pts[2][1] - pts[0][1]) * 0.82;
      const d = Math.hypot(hx - tx, hy - ty);
      if (d < bd) [bd, best] = [d, name];
    }
    return best;
  }
  function resolvePose(o = {}) {
    const st = o.state ?? null;
    if (st !== null) check("state", st, STATES);
    const S2 = st ? STATES[st] : null;
    const mood = o.mood ?? S2?.mood ?? "neutral";
    check("mood", mood, MOODS);
    const m = MOODS[mood];
    let arms = [...m.arms];
    if (S2?.arms) arms = [...S2.arms];
    if (o.arms != null) {
      const a = Array.isArray(o.arms) ? o.arms : typeof o.arms === "object" ? [nearestPose(o.arms.l, -1, arms[0]), nearestPose(o.arms.r, 1, arms[1])] : [o.arms, o.arms];
      a.forEach((p) => check("arm pose", p, ARM_POSES));
      arms = [a[0], a[1]];
    }
    return { m, mood, arms, state: st, S: S2 };
  }
  function critterTile(o = {}) {
    const body = o.body ?? "ink";
    const color = bodyOf(body);
    const { m, arms, S: S2 } = resolvePose(o);
    const W2 = wear(o);
    if (W2.hand) arms[1] = o.handPose ?? HAND_POSE[W2.hand];
    const anim = !!S2 || !!o.anim;
    const look = anim ? S2 ? S2.look : "look" : "";
    const blinkCls = anim && !S2?.noBlink ? "blink" : "";
    const bob = anim ? S2 ? S2.bob : "bob" : "";
    const steps = anim && S2?.steps;
    const bk = typeof o.blink === "number" && o.blink > 0 ? Math.max(0.08, 1 - o.blink) : null;
    const blink = { cls: blinkCls, tf: bk === null ? null : (cx, cy) => `translate(0 ${f(cy)}) scale(1 ${bk.toFixed(3)}) translate(0 ${f(-cy)})` };
    const gaze = Array.isArray(o.look) && (o.look[0] || o.look[1]) ? [o.look[0] * 6, o.look[1] * 5] : null;
    const eyew = color === WHITE ? GREY : WHITE;
    const edge = color === WHITE ? ` stroke="${INK}" stroke-width="3"` : "";
    const tilt = m.tilt + (Number(o.tilt) || 0);
    const out = [`<g${cls(bob)}><g transform="rotate(${Number.isInteger(tilt) ? tilt : f(tilt)} 100 110)">`];
    out.push(`<rect${cls(steps ? "step-l" : "")} x="68" y="158" width="20" height="32" rx="10" fill="${INK}"></rect><rect${cls(steps ? "step-r" : "")} x="112" y="158" width="20" height="32" rx="10" fill="${INK}"></rect>`);
    out.push(`<rect x="26" y="40" width="148" height="136" rx="46" fill="${color}"${edge}></rect>`);
    EYES.forEach(([cx, cy, side], i) => out.push(eye(cx, cy, side, m, color, m.es[i], blink, look, eyew, gaze)));
    if (W2.bowtie) out.push(bowtieSvg(body));
    out.push(arm(arms[0], -1));
    const wave = arms[1] === "wave" && !W2.hand;
    const waveTf = wave && Number(o.wave) ? ` transform="rotate(${f(-Number(o.wave))} 165 104)"` : "";
    out.push(arm(arms[1], 1, wave ? "wave" : "", waveTf));
    if (W2.hand) out.push(heldPropSvg(W2.hand, body, arms[1]));
    if (o._overlay) out.push(o._overlay);
    if (W2.head) out.push(headSvg(W2.head, body, W2.headTone));
    out.push("</g></g>");
    return out.join("");
  }
  function poseTf(pose) {
    if (!pose) return "";
    const { r = 0, x = 0, y = 0, sx = 1, sy = 1 } = pose;
    if (!r && !x && !y && sx === 1 && sy === 1) return "";
    return `translate(${(100 + x).toFixed(2)} ${(190 + y).toFixed(2)}) rotate(${r.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-100 -190)`;
  }
  function critter(x, y, o = {}) {
    const k = tileScale(o.s ?? 1);
    const x0 = x - TILE.cx * k;
    const y0 = y - TILE.feet * k;
    let tile = critterTile(o);
    const ptf = poseTf(o.pose);
    if (ptf) tile = `<g transform="${ptf}">${tile}</g>`;
    const tf = `translate(${x0.toFixed(2)} ${y0.toFixed(2)}) scale(${k.toFixed(4)})${o.flip ? " translate(200 0) scale(-1 1)" : ""}`;
    const tag = [];
    if (o.who) tag.push(`data-who="${String(o.who).replace(/"/g, "&quot;")}"`, `data-look="${lookKey(o)}"`);
    tag.push(`data-critter="${o.body ?? "ink"}"`);
    return `<g ${tag.join(" ")} transform="${tf}">${tile}</g>`;
  }
  function critterShadow(x, y, { s = 1, pose = null, flip = false } = {}) {
    const k = tileScale(s);
    let dx = 0;
    let sx = 1;
    let op = 1;
    if (pose) {
      const lift = Math.max(0, -(pose.y ?? 0));
      sx = (1 + ((pose.sx ?? 1) - 1) * 0.9) * (1 - lift / 150);
      op = Math.max(0.35, 1 - lift / 110);
      dx = (pose.x ?? 0) * 0.7 * (flip ? -1 : 1);
    }
    return `<ellipse data-shadow="critter" cx="${(x + dx * k).toFixed(2)}" cy="${y.toFixed(2)}" rx="${(58 * k * sx).toFixed(2)}" ry="${(7 * k).toFixed(2)}" fill="${INK}" fill-opacity="${(0.1 * op).toFixed(3)}"></ellipse>`;
  }
  var K1 = tileScale(1);
  var lx = (t) => +((t - TILE.cx) * K1).toFixed(2);
  var ly = (t) => +((t - TILE.feet) * K1).toFixed(2);
  var BODY_D = (() => {
    const [x0, y0, x1, y1, r] = [lx(26), ly(40), lx(174), ly(176), +(46 * K1).toFixed(2)];
    return `M ${x0 + r} ${y0} H ${x1 - r} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} V ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;
  })();
  var FACE_KEEPOUT = [
    { part: "eyes", x: lx(48), y: ly(66), w: +(104 * K1).toFixed(2), h: +(60 * K1).toFixed(2) },
    { part: "mouth", x: lx(70), y: ly(126), w: +(60 * K1).toFixed(2), h: +(24 * K1).toFixed(2) }
  ];
  function lookKey(o = {}) {
    let W2;
    try {
      W2 = wear(o);
    } catch {
      W2 = { role: o.role ?? null, head: o.head ?? null, bowtie: !!o.bowtie, headTone: o.headTone ?? null };
    }
    return `${o.body ?? "ink"}|${W2.role ?? ""}|${W2.head ?? ""}|${W2.bowtie ? "bowtie" : ""}|${W2.headTone ?? ""}`;
  }

  // planning/Play B-roll/kit/draw.js
  var W = FRAME.w;
  var H = FRAME.h;
  function tonesFrom({ top, left, right, lit, base, shade, dark }) {
    return Object.assign([top, left, right], { top, left, right, lit, base, shade, dark });
  }
  function rampTones(name) {
    const lit = TOKENS[`${name}-lit`];
    const base = TOKENS[name];
    const shade = TOKENS[`${name}-shade`];
    const dark = TOKENS[`${name}-dark`];
    return tonesFrom({ top: lit, left: base, right: shade, lit, base, shade, dark });
  }
  var TONES = Object.fromEntries(PALETTE.map((name) => [name, rampTones(name)]));
  TONES.white = tonesFrom({ top: TOKENS.white, left: TOKENS["paper-lit"], right: TOKENS["paper-shade"], lit: TOKENS.white, base: TOKENS["paper-lit"], shade: TOKENS["paper-shade"], dark: TOKENS["paper-dark"] });

  // planning/Play B-roll/kit/seams.js
  var WHIP = { window: 0.18, sweep: 0.55 * FRAME.w, blur: 46 };
  var IDLE = Object.freeze({ u: 0, attrs: Object.freeze({}), defs: "" });

  // planning/Play B-roll/kit/motion.js
  function cubicBezier(x1, y1, x2, y2) {
    const coef = (a1, a2) => [1 - 3 * a2 + 3 * a1, 3 * a2 - 6 * a1, 3 * a1];
    const [ax, bx, cx] = coef(x1, x2);
    const [ay, by, cy] = coef(y1, y2);
    const X = (u) => ((ax * u + bx) * u + cx) * u;
    const Y = (u) => ((ay * u + by) * u + cy) * u;
    const dX = (u) => (3 * ax * u + 2 * bx) * u + cx;
    return (t) => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      let u = t;
      for (let i = 0; i < 8; i++) {
        const err = X(u) - t;
        const d = dX(u);
        if (Math.abs(err) < 1e-7) return Y(u);
        if (Math.abs(d) < 1e-6) break;
        u -= err / d;
      }
      let lo = 0;
      let hi = 1;
      u = t;
      for (let i = 0; i < 60; i++) {
        if (X(u) < t) lo = u;
        else hi = u;
        u = (lo + hi) / 2;
      }
      return Y(u);
    };
  }
  var SLOW = 1.2;
  var AMP = 0.82;
  var OVERSHOOT = "cubic-bezier(.34,1.32,.55,1)";
  var SNAP_EASE = "cubic-bezier(.22,.8,.3,1)";
  var EASE = "cubic-bezier(.45,0,.55,1)";
  var E = {
    ...POLARITY,
    linear: POLARITY.linear,
    inOut: POLARITY.glide,
    in: POLARITY["ramp-up"],
    out: (t) => 1 - Math.pow(1 - t, 3),
    spring: POLARITY.spring,
    world: POLARITY.glide,
    ui: cubicBezier(0.16, 1, 0.3, 1),
    snap: cubicBezier(0.22, 0.8, 0.3, 1),
    overshoot: cubicBezier(0.34, 1.32, 0.55, 1),
    ease: cubicBezier(0.45, 0, 0.55, 1)
  };
  var CURVE = { [SNAP_EASE]: E.snap, [OVERSHOOT]: E.overshoot, [EASE]: E.ease };
  var REST = Object.freeze({ r: 0, x: 0, y: 0, sx: 1, sy: 1 });
  var P = (o = {}) => ({ ...REST, ...o });
  var S = (s) => P({ sx: s, sy: s });
  function seq(...steps) {
    let t = 0;
    let pose = { ...REST };
    const kf = [{ t: 0, pose: { ...REST }, ease: SNAP_EASE }];
    const marks = {};
    for (const st of steps) {
      if (st[0] === "hold") {
        t += st[1];
        kf.push({ t, pose: { ...pose }, ease: SNAP_EASE });
      } else if (st[0] === "to") {
        const d = st[1] * (st[1] < 0.35 ? SLOW : 1);
        kf[kf.length - 1].ease = st[3] ?? SNAP_EASE;
        pose = Object.fromEntries(Object.entries(st[2]).map(([k, v]) => [k, "rxy".includes(k) ? v * AMP : 1 + (v - 1) * AMP]));
        t += d;
        kf.push({ t, pose: { ...pose }, ease: SNAP_EASE });
      } else marks[st[0]] = t;
    }
    return { kf, total: t, marks };
  }
  var idle = (h1, h2, h3) => seq(
    ["hold", h1],
    ["to", 0.16, P({ r: -15 }), OVERSHOOT],
    ["to", 0.1, P({ r: -12 })],
    ["hold", h2],
    ["to", 0.16, P(), OVERSHOOT],
    ["hold", 0.9],
    ["on"],
    ["to", 0.12, S(0.8)],
    ["to", 0.08, S(0.84)],
    ["hold", 0.5],
    ["to", 0.16, P({ sx: 1.07, sy: 0.95 }), OVERSHOOT],
    ["to", 0.1, P()],
    ["off"],
    ["hold", h3]
  );
  var rep = (n, ...steps) => Array.from({ length: n }, () => steps).flat();
  var MOTIONS = {
    idle: idle(1.5, 1.1, 1.6),
    idle1: idle(2.1, 0.8, 1.2),
    idle2: idle(1, 1.5, 2),
    idle3: idle(1.8, 1.2, 0.9),
    think: seq(["hold", 0.6], ["on"], ["to", 0.22, P({ r: 8 }), OVERSHOOT], ["hold", 2.6], ["to", 0.14, P({ r: 8, y: -6 })], ["to", 0.16, P({ r: 8 })], ["hold", 1], ["off"], ["to", 0.22, P(), OVERSHOOT], ["hold", 0.6]),
    work: seq(["on"], ...rep(4, ["to", 0.1, P({ y: -10, sx: 0.98, sy: 1.03 })], ["to", 0.1, P({ sx: 1.04, sy: 0.96 })]), ["to", 0.1, P()], ["hold", 1.6]),
    wait: seq(["hold", 1.2], ["on"], ["to", 0.12, P({ sx: 1.08, sy: 0.9 })], ["to", 0.16, P({ y: -34, sx: 0.94, sy: 1.08 })], ["to", 0.16, P({ sx: 1.1, sy: 0.88 })], ["to", 0.14, P({ y: -22, sx: 0.96, sy: 1.05 })], ["to", 0.14, P({ sx: 1.05, sy: 0.94 })], ["to", 0.12, P(), OVERSHOOT], ["hold", 2]),
    done: seq(["hold", 0.7], ["on"], ["to", 0.14, P({ sx: 1.14, sy: 0.84 })], ["to", 0.2, P({ y: -58, sx: 0.9, sy: 1.12 })], ["to", 0.2, P({ sx: 1.16, sy: 0.82 })], ["to", 0.12, P({ sx: 0.96, sy: 1.05 }), OVERSHOOT], ["to", 0.1, P()], ["hold", 1.8]),
    pop: seq(["hold", 1.2], ["on"], ["to", 0.06, S(0.72)], ["to", 0.14, S(1.14), OVERSHOOT], ["to", 0.1, P()], ["hold", 1.6], ["off"], ["hold", 0.4]),
    hop: seq(["hold", 1.2], ["on"], ["to", 0.12, P({ sx: 1.1, sy: 0.9 })], ["to", 0.18, P({ y: -40, sx: 0.94, sy: 1.07 })], ["to", 0.18, P({ sx: 1.1, sy: 0.9 })], ["to", 0.12, P(), OVERSHOOT], ["hold", 1.6], ["off"], ["hold", 0.4]),
    slytilt: seq(["hold", 1.2], ["on"], ["to", 0.18, P({ r: 14, x: 6 }), OVERSHOOT], ["to", 0.1, P({ r: 11, x: 4 })], ["hold", 1.7], ["off"], ["to", 0.18, P(), OVERSHOOT], ["hold", 0.8]),
    shrink: seq(["hold", 1.2], ["on"], ["to", 0.1, P({ sx: 0.8, sy: 0.86 })], ["to", 0.08, P({ sx: 0.82, sy: 0.86 })], ["to", 0.08, P({ sx: 0.82, sy: 0.86, r: -3 })], ["hold", 0.4], ["to", 0.08, P({ sx: 0.82, sy: 0.86, r: 3 })], ["hold", 0.4], ["to", 0.08, P({ sx: 0.82, sy: 0.86 })], ["hold", 0.6], ["off"], ["to", 0.14, P({ sx: 1.05, sy: 0.97 }), OVERSHOOT], ["to", 0.1, P()], ["hold", 0.8]),
    shake: seq(["hold", 1.2], ["on"], ["to", 0.08, P({ r: -7 })], ["to", 0.08, P({ r: 7 })], ["to", 0.08, P({ r: -7 })], ["to", 0.08, P({ r: 7 })], ["to", 0.08, P()], ["hold", 1.8], ["off"], ["hold", 0.4]),
    puff: seq(["hold", 1.2], ["on"], ["to", 0.12, P({ sx: 1.1, sy: 1.08, y: -6 }), OVERSHOOT], ["to", 0.1, P({ sx: 1.06, sy: 1.05, y: -4 })], ["hold", 1.7], ["off"], ["to", 0.16, P(), OVERSHOOT], ["hold", 0.8]),
    droop: seq(["hold", 0.8], ["on"], ["to", 1, P({ r: 7, y: 6 }), EASE], ["hold", 0.7], ["to", 0.1, P({ r: -2, y: -6 })], ["to", 0.14, P(), OVERSHOOT], ["hold", 0.9], ["off"], ["hold", 0.4]),
    curious: seq(["hold", 1.2], ["on"], ["to", 0.14, P({ r: -19 }), OVERSHOOT], ["to", 0.08, P({ r: -15 })], ["hold", 0.7], ["to", 0.14, P({ r: 9 }), OVERSHOOT], ["to", 0.08, P({ r: 6 })], ["hold", 0.8], ["off"], ["to", 0.16, P(), OVERSHOOT], ["hold", 0.8]),
    lean: seq(["hold", 1.2], ["on"], ["to", 0.12, P({ sx: 1.06, sy: 0.92, y: 2 }), OVERSHOOT], ["to", 0.1, P({ sx: 1.04, sy: 0.95 })], ["hold", 1.8], ["off"], ["to", 0.16, P(), OVERSHOOT], ["hold", 0.8])
  };
  var MOOD_MOTION = { happy: "hop", curious: "curious", focused: "lean", surprised: "pop", sly: "slytilt", worried: "shrink", angry: "shake", proud: "puff", sleepy: "droop", neutral: "idle" };
  function motionAt(name, t, { delay = 0, loop = true } = {}) {
    const M = MOTIONS[name];
    if (!M) throw new Error(`HX: motion "${name}" must be one of ${Object.keys(MOTIONS).join(", ")}`);
    const { kf, total, marks } = M;
    let u = t + delay;
    u = loop ? (u % total + total) % total : clamp(u, 0, total);
    let i = 0;
    while (i < kf.length - 1 && kf[i + 1].t <= u) i++;
    const a = kf[i];
    const b = kf[Math.min(i + 1, kf.length - 1)];
    const span = b.t - a.t;
    const k = span > 0 ? (CURVE[a.ease] ?? E.snap)((u - a.t) / span) : 1;
    const pose = Object.fromEntries(Object.keys(REST).map((key) => [key, a.pose[key] + (b.pose[key] - a.pose[key]) * k]));
    const on = "on" in marks ? u >= marks.on && u < (marks.off ?? total + 1) : false;
    return { ...pose, on };
  }
  function blinkAt(t, { delay = 0, period = 5.3 } = {}) {
    const u = ((t + delay) % period + period) % period / period;
    const one = (c) => {
      const d = Math.abs(u - c);
      return d < 0.013 ? 1 - d / 0.013 : 0;
    };
    return Math.max(one(0.623), one(0.673));
  }
  function glanceAt(t, { delay = 0, period = 6.4 } = {}) {
    const u = ((t + delay) % period + period) % period / period;
    const keys = [[0, 0, 0], [0.14, 0, 0], [0.163, 1, -0.4], [0.38, 1, -0.4], [0.403, -1, 0.2], [0.58, -1, 0.2], [0.603, 0.17, 0.8], [0.8, 0.17, 0.8], [0.823, 0, 0], [1, 0, 0]];
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1][0] <= u) i++;
    const [ta, xa, ya] = keys[i];
    const [tb, xb, yb] = keys[i + 1];
    const k = E.snap((u - ta) / (tb - ta || 1));
    return [xa + (xb - xa) * k, ya + (yb - ya) * k];
  }

  // planning/Play B-roll/kit/entry.js
  window.Kit = { critter, critterShadow, MOTIONS, MOOD_MOTION, motionAt, blinkAt, glanceAt };
})();

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const htmlPath = path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert(scriptMatch, "index.html must contain a <script> tag");
const scriptCode = scriptMatch[1];

// 1. Syntax check
new vm.Script(scriptCode, { filename: "index.html" });

// 2. Pure function tests (SPEC §14 + expansion features)
const pureFactory = new Function(
  scriptCode +
    "; return {CPU_MAX_HP,clamp,powerFromA,ema,rankFor,tierFor,baseCount,menkoCount,damageFor,calcDamage,calcCount,getSynergy,comboMultFor,rollGacha,titleFor,tauntFor,gFromA,formatNum,formatInflation,AD_CREATIVES,activeAdCreatives,pickAd};"
);
const pure = pureFactory();

assert.strictEqual(pure.powerFromA(18), 12);
assert.strictEqual(pure.powerFromA(45), 100);
assert.strictEqual(pure.powerFromA(10), 12);
assert.strictEqual(pure.powerFromA(80), 100);

assert.strictEqual(pure.ema(null, 20, 0.6), 20);
assert(Math.abs(pure.ema(10, 20, 0.6) - 16) < 1e-9);

const boundaries = [
  [97, "SSS+", 6],
  [96, "SSS", 5],
  [92, "SSS", 5],
  [91, "SS", 4],
  [85, "SS", 4],
  [84, "S", 3],
  [72, "S", 3],
  [71, "A", 2],
  [55, "A", 2],
  [54, "B", 1],
  [38, "B", 1],
  [37, "C", 0],
];
for (const [p, rank, tier] of boundaries) {
  assert.strictEqual(pure.rankFor(p), rank, `rankFor(${p})`);
  assert.strictEqual(pure.tierFor(p), tier, `tierFor(${p})`);
}

assert.strictEqual(pure.formatInflation(pure.menkoCount(97, 2)), "100垓");
assert.strictEqual(pure.formatInflation(10000), "1万");
assert.strictEqual(pure.formatInflation(123400000), "1.23億");
assert.strictEqual(pure.formatInflation(1e16), "1京");
assert.strictEqual(pure.formatInflation(99999999), "1億");
assert.strictEqual(pure.formatInflation(999999999999), "1兆");

const d71 = pure.damageFor(71, 0, false) + pure.damageFor(71, 1, false) + pure.damageFor(71, 2, false);
const d65 = pure.damageFor(65, 0, false) + pure.damageFor(65, 1, false) + pure.damageFor(65, 2, false);
const d92_3 = pure.damageFor(92, 2, false);
assert(d71 >= 1000000);
assert(d65 < 1000000);
assert(d92_3 >= 1000000);

// Synergy, combo, calcDamage, calcCount, rollGacha
assert.strictEqual(pure.getSynergy("hitsuji", "raijuu").name, "雷神降臨");
assert.strictEqual(pure.getSynergy("kinryu", "oryu").name, "双龍天翔");
assert.strictEqual(pure.getSynergy("hitsuji", "none"), null);
assert.strictEqual(pure.comboMultFor(1, "none"), 1);
assert(Math.abs(pure.comboMultFor(3, "none") - 1.3) < 1e-9);
assert(Math.abs(pure.comboMultFor(3, "kirin") - 1.5) < 1e-9);
assert(pure.calcDamage(80, 0, false, { menkoId: "hitsuji", beastId: "raijuu", lv: 1, combo: 1 }) > pure.damageFor(80, 0, false));
assert.strictEqual(pure.calcCount(97, 2, { menkoId: "kinryu", beastId: "oryu" }), 1e22 * 10 * 100);
assert.strictEqual(pure.rollGacha(0, 0).rarity, "SSR");
assert.strictEqual(pure.rollGacha(0.099, 0.999).rarity, "SSR");
assert.strictEqual(pure.rollGacha(0.1, 0).rarity, "SR");
assert.strictEqual(pure.rollGacha(0.399, 0.999).rarity, "SR");
assert.strictEqual(pure.rollGacha(0.4, 0).rarity, "R");
assert.strictEqual(pure.rollGacha(0.999, 0.999).rarity, "R");
assert.notStrictEqual(pure.rollGacha(0.05, 0).id, pure.rollGacha(0.05, 0.999).id);

for (const ad of pure.AD_CREATIVES) {
  assert(/^https:\/\/(note\.com|moco-museai\.booth\.pm)\//.test(ad.url));
  assert(!/amazon\./i.test(ad.url));
}
for (let last = 0; last < pure.AD_CREATIVES.length; last++) {
  assert.notStrictEqual(pure.pickAd(last, last / pure.AD_CREATIVES.length), last);
}

assert.strictEqual(pure.activeAdCreatives(Date.parse("2027-01-04T12:00:00+09:00")).length, 5);
assert.strictEqual(pure.activeAdCreatives(Date.parse("2027-01-06T00:00:00+09:00")).length, 4);
assert(!html.includes("user-scalable=no"), "viewport must not disable pinch zoom");

assert(html.includes("PR・アフィリエイトリンクを含みます"));
assert(html.includes("クリック強制なし"));
assert(html.includes('property="og:image" content="https://milkkurumi.github.io/menko-game/og.png"'));

// 3. DOM stub + fake timer integration tests
function makeDomSandbox() {
  const elements = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  let nextTimerId = 1;
  const scheduled = new Map();
  let now = 10000;

  function makeClassList() {
    const set = new Set();
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) set.delete(c);
          else set.add(c);
        } else if (force) set.add(c);
        else set.delete(c);
      },
      contains: (c) => set.has(c),
    };
  }

  function makeEl(id) {
    if (elements.has(id)) return elements.get(id);
    const listeners = new Map();
    const el = {
      id,
      style: { setProperty: () => {} },
      classList: makeClassList(),
      textContent: "",
      innerHTML: "",
      value: "",
      disabled: false,
      offsetWidth: 100,
      children: [],
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch: (ev, eventObj = {}) => {
        for (const fn of listeners.get(ev) || []) fn(eventObj);
      },
      appendChild: (child) => el.children.push(child),
      remove: () => {},
      blur: () => {},
      select: () => {},
    };
    elements.set(id, el);
    return el;
  }

  const ids = [
    "debug", "throwNum", "inflation", "cpuHpName", "cpuHpFill", "cpuHpText", "adBtn",
    "res0", "res1", "res2", "reach", "powerFill", "powerText", "crackOverlay",
    "crack1", "crack2", "crack3", "score", "stage", "player", "playerSvg", "playerName",
    "cpu", "cpuSvg", "cpuName", "shockwave", "lines", "flash", "rank", "damage", "kakutei", "overkill",
    "cutin", "comboBadge", "beastTag", "medalBadge", "finalOutcome", "newRecord", "finalTitle",
    "finalText", "shareText", "resultOverlay", "deckOverlay", "deckBtn", "deckClose",
    "menkoGrid", "beastGrid", "bossGrid", "synergyPreview", "gachaOverlay", "gachaBtn",
    "gachaClose", "gacha1Btn", "gacha5Btn", "gachaMedals", "gachaStage", "adOverlay",
    "adTitle", "adBody", "adLink", "adCount", "adQuit", "helpBtn", "helpOverlay",
    "helpClose", "copyBtn", "xShareBtn", "retryBtn", "sensorBtn",
  ];
  ids.forEach(makeEl);

  const lamps = Array.from({ length: 8 }, () => makeEl("lamp_" + Math.random()));
  const fakeDate = class extends Date {
    constructor(...args) { super(args.length ? args[0] : now); }
    static now() { return now; }
  };

  const sandbox = {
    console,
    Math,
    Date: fakeDate,
    URLSearchParams: class { get() { return null; } },
    location: { search: "" },
    localStorage: {
      store: {},
      getItem(k) { return this.store[k] ?? null; },
      setItem(k, v) { this.store[k] = String(v); },
    },
    navigator: { maxTouchPoints: 5, vibrate: () => {} },
    DeviceMotionEvent: function () {},
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      scheduled.set(id, { fn, at: now + (ms || 0), interval: null });
      return id;
    },
    clearTimeout: (id) => scheduled.delete(id),
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      scheduled.set(id, { fn, at: now + (ms || 0), interval: ms || 0 });
      return id;
    },
    clearInterval: (id) => scheduled.delete(id),
    document: {
      hidden: false,
      activeElement: null,
      getElementById: (id) => makeEl(id),
      querySelectorAll: (sel) => (sel === ".lamp" ? lamps : []),
      createElement: () => makeEl("dyn_" + Math.random()),
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
    },
    window: {
      ontouchstart: true,
      open: () => {},
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, []);
        winListeners.get(ev).push(fn);
      },
    },
  };
  sandbox.window.DeviceMotionEvent = sandbox.DeviceMotionEvent;
  sandbox.window.navigator = sandbox.navigator;

  vm.runInNewContext(scriptCode, sandbox);

  function advanceBy(ms) {
    const target = now + ms;
    while (true) {
      let next = null;
      for (const [id, entry] of scheduled.entries()) {
        if (entry.at <= target && (!next || entry.at < next.at)) next = { id, ...entry };
      }
      if (!next) break;
      now = next.at;
      if (next.interval !== null) {
        next.at = now + next.interval;
        scheduled.set(next.id, next);
      } else {
        scheduled.delete(next.id);
      }
      next.fn();
    }
    now = target;
  }

  return {
    api: sandbox.window.__MENKO__,
    el: (id) => elements.get(id),
    dispatchWin: (ev, obj) => {
      for (const fn of winListeners.get(ev) || []) fn(obj);
    },
    advanceBy,
  };
}

const dom = makeDomSandbox();

// rawAccel edge cases
assert.strictEqual(dom.api.rawAccel({ acceleration: { x: 18, y: 0, z: 0 } }), 18);
assert.strictEqual(
  dom.api.rawAccel({ acceleration: { x: undefined, y: 0, z: 0 }, accelerationIncludingGravity: { x: null, y: null, z: null } }),
  null
);

// Slam direction filter
assert.strictEqual(dom.api.isValidSlamSample({ acceleration: { x: 25, y: 2, z: 2 } }), false);
assert.strictEqual(dom.api.isValidSlamSample({ acceleration: { x: 1, y: 22, z: 2 } }), false);
assert.strictEqual(dom.api.isValidSlamSample({ acceleration: { x: 2, y: -24, z: -12 } }), true);

// Modal open blocks doThrow
dom.el("helpOverlay").style.display = "flex";
assert.strictEqual(dom.api.doThrow(90, "sensor", 40), false);
dom.el("helpOverlay").style.display = "none";

// Throw 1: S+ (98) -> combo=1, HP bar synced at hitDelay, CPU flips, flash.go & kakutei cleaned up, sensor disarmed
assert.strictEqual(dom.api.doThrow(98, "sensor", 44), true);
assert.strictEqual(dom.api.sensorArmed, false);
assert.strictEqual(dom.api.state.combo, 1);
assert.strictEqual(dom.el("cpuHpFill").style.width, "100%");
dom.advanceBy(320);
assert.notStrictEqual(dom.el("cpuHpFill").style.width, "100%");
assert.strictEqual(dom.el("cpu").classList.contains("flip"), true);
dom.advanceBy(1100);
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(dom.el("flash").classList.contains("go"), false);
assert.strictEqual(dom.el("kakutei").style.display, "none");

// Sensor re-arm requires calm samples (emaA < 6)
dom.el("sensorBtn").dispatch("click", {});
dom.advanceBy(700);
assert.strictEqual(dom.api.sensorOn, true);
// Manually test disarm -> 3 quiet samples re-arm
assert.strictEqual(dom.api.doThrow(95, "sensor", 42), true);
assert.strictEqual(dom.api.state.combo, 2);
assert.strictEqual(dom.api.sensorArmed, false);
dom.advanceBy(1400);
// Still disarmed if shaking
dom.api.onMotion({ acceleration: { x: 0, y: -20, z: 0 } });
assert.strictEqual(dom.api.sensorArmed, false);
// 3+ quiet samples re-arm
for (let i = 0; i < 6; i++) dom.api.onMotion({ acceleration: { x: 0, y: -0.5, z: 0 } });
assert.strictEqual(dom.api.sensorArmed, true);

// Throw 3 -> KO disables CM button, keeps sensorArmed=false while finished, WIN unlocks "moon" boss
assert.strictEqual(dom.api.doThrow(99, "sensor", 45), true);
assert.strictEqual(dom.api.state.combo, 3);
dom.advanceBy(1400);
assert.strictEqual(dom.api.state.phase, "finished");
assert.strictEqual(dom.api.sensorArmed, false, "sensorArmed stays false in finished until reset()");
assert.strictEqual(dom.el("adBtn").disabled, true);
assert(dom.api.profile.unlockedBoss.includes("moon"), "Winning vs star should unlock moon boss");
assert(dom.api.profile.medals > 100, "Winning should award medals");

// Escape on resultOverlay triggers reset() and re-arms sensor
assert.strictEqual(dom.el("resultOverlay").style.display, "flex");
dom.dispatchWin("keydown", { code: "Escape" });
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(dom.api.sensorArmed, true);
assert.strictEqual(dom.el("resultOverlay").style.display, "none");

// Post-KO before throw 3 also disables CM button AND keeps CPU flipped ("参った!")
dom.api.reset();
assert.strictEqual(dom.api.doThrow(100, "sensor", 45), true);
dom.advanceBy(1400);
assert.strictEqual(dom.api.state.flipped, false, "Non-KO tier>=3 flip must reset after throw");
assert.strictEqual(dom.el("cpu").classList.contains("flip"), false);
dom.api.state.boost = true;
assert.strictEqual(dom.api.doThrow(100, "sensor", 45), true);
dom.advanceBy(1400);
assert(dom.api.state.score >= 1000000);
assert.strictEqual(dom.api.state.flipped, true, "KO flipped state must persist after 1350ms");
assert.strictEqual(dom.el("cpu").classList.contains("flip"), true);
assert.strictEqual(dom.el("adBtn").disabled, true, "CM button must be disabled after KO");

// Gacha deducts medals and updates owned items
const beforeMedals = dom.api.profile.medals;
dom.api.doGacha(1);
assert.strictEqual(dom.api.profile.medals, beforeMedals - 50);

// Reset clears all timers
dom.api.reset();
assert.strictEqual(dom.api.timers.size, 0);
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(dom.api.state.combo, 0);
assert.strictEqual(dom.api.sensorArmed, true);

// Multi-overlay Escape closes ONLY topmost modal without chaining to resultOverlay reset()
dom.el("resultOverlay").style.display = "flex";
dom.el("helpOverlay").style.display = "flex";
dom.dispatchWin("keydown", { code: "Escape" });
assert.strictEqual(dom.el("helpOverlay").style.display, "none");
assert.strictEqual(dom.el("resultOverlay").style.display, "flex", "resultOverlay must NOT reset when helpOverlay was on top");
dom.el("resultOverlay").style.display = "none";

// Gentle 2-sample wind-up (low jerk < 6) must NOT fire at 180ms
dom.api.reset();
dom.advanceBy(700);
dom.api.onMotion({ acceleration: { x: 0, y: -17, z: 0 } });
dom.api.onMotion({ acceleration: { x: 0, y: -20, z: 0 } });
dom.api.onMotion({ acceleration: { x: 0, y: -21, z: 0 } });
dom.advanceBy(200);
assert.strictEqual(dom.api.state.phase, "idle", "Gentle wind-up must not fire at 180ms");

console.log("All unit and DOM-stub tests passed!");

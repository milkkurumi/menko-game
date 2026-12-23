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

// 2. Pure function tests (SPEC §14)
const pureFactory = new Function(
  scriptCode +
    "; return {CPU_MAX_HP,clamp,powerFromA,ema,rankFor,tierFor,baseCount,menkoCount,damageFor,titleFor,tauntFor,gFromA,formatNum,formatInflation,chargePowerAt,AD_CREATIVES,pickAd};"
);
const pure = pureFactory();

// powerFromA
assert.strictEqual(pure.powerFromA(18), 12);
assert.strictEqual(pure.powerFromA(45), 100);
assert.strictEqual(pure.powerFromA(10), 12);
assert.strictEqual(pure.powerFromA(80), 100);

// ema
assert.strictEqual(pure.ema(null, 20, 0.6), 20);
assert(Math.abs(pure.ema(10, 20, 0.6) - 16) < 1e-9);

// rankFor & tierFor boundaries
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

// menkoCount & formatInflation
assert.strictEqual(pure.formatInflation(pure.menkoCount(97, 2)), "100垓");
assert.strictEqual(pure.formatInflation(10000), "1万");
assert.strictEqual(pure.formatInflation(123400000), "1.23億");
assert.strictEqual(pure.formatInflation(1e16), "1京");

// damageFor
const d71 = pure.damageFor(71, 0, false) + pure.damageFor(71, 1, false) + pure.damageFor(71, 2, false);
const d65 = pure.damageFor(65, 0, false) + pure.damageFor(65, 1, false) + pure.damageFor(65, 2, false);
const d92_3 = pure.damageFor(92, 2, false);
assert(d71 >= 1000000, `power 71 x3 should WIN (${d71})`);
assert(d65 < 1000000, `power 65 x3 should LOSE (${d65})`);
assert(d92_3 >= 1000000, `power 92 throw 3 should WIN (${d92_3})`);
assert.strictEqual(pure.damageFor(80, 0, true), Math.round(15 * Math.pow(80, 2.15) * 1.5));

// chargePowerAt (piecewise linear, holds at 100)
assert.strictEqual(pure.chargePowerAt(0), 0);
assert.strictEqual(pure.chargePowerAt(800), 80);
assert.strictEqual(pure.chargePowerAt(875), 95);
assert.strictEqual(pure.chargePowerAt(890), 100);
assert.strictEqual(pure.chargePowerAt(3000), 100);

// AD_CREATIVES & pickAd
assert.strictEqual(pure.AD_CREATIVES.length, 5);
for (const ad of pure.AD_CREATIVES) {
  assert(
    /^https:\/\/(note\.com|moco-museai\.booth\.pm)\//.test(ad.url),
    `Ad URL must be note or BOOTH: ${ad.url}`
  );
  assert(!/amazon\./i.test(ad.url), "No direct Amazon links allowed");
}
for (let last = 0; last < pure.AD_CREATIVES.length; last++) {
  assert.notStrictEqual(pure.pickAd(last, last / pure.AD_CREATIVES.length), last);
}

// taunt, title, gFromA
assert.strictEqual(pure.tauntFor(20), "手首のスナップだけ？");
assert.strictEqual(pure.tauntFor(30), "もっと全力で振り抜け！");
assert.strictEqual(pure.tauntFor(38), "");
assert.strictEqual(pure.titleFor("SSS+"), "神話級インフレ王");
assert.strictEqual(pure.gFromA(9.80665), 1);

// HTML disclosures & OGP checks
assert(html.includes("PR・アフィリエイトリンクを含みます"));
assert(html.includes("クリック強制なし"));
assert(html.includes('property="og:image" content="https://milkkurumi.github.io/menko-game/og.png"'));
assert(html.includes('name="twitter:card" content="summary_large_image"'));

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
      setPointerCapture: () => {},
      blur: () => {},
      select: () => {},
      closest: () => null,
    };
    elements.set(id, el);
    return el;
  }

  const ids = [
    "debug", "throwNum", "inflation", "cpuHpFill", "cpuHpText", "adBtn", "throwBtn",
    "res0", "res1", "res2", "reach", "powerFill", "powerText", "crackOverlay",
    "crack1", "crack2", "crack3", "score", "stage", "player", "cpu", "lines", "flash",
    "rank", "damage", "kakutei", "cutin", "finalOutcome", "finalTitle", "finalText",
    "shareText", "resultOverlay", "adOverlay", "adTitle", "adBody", "adLink", "adCount",
    "adQuit", "helpBtn", "helpOverlay", "helpClose", "copyBtn", "xShareBtn", "retryBtn",
    "sensorBtn",
  ];
  ids.forEach(makeEl);

  const lamps = Array.from({ length: 8 }, () => makeEl("lamp_" + Math.random()));
  const fakeDate = class extends Date {
    constructor(...args) {
      super(args.length ? args[0] : now);
    }
    static now() {
      return now;
    }
  };

  const sandbox = {
    console,
    Math,
    Date: fakeDate,
    URLSearchParams: class {
      get() {
        return null;
      }
    },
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
        if (entry.at <= target && (!next || entry.at < next.at)) {
          next = { id, ...entry };
        }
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
  dom.api.rawAccel({ acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 } }),
  0
);
assert.strictEqual(
  dom.api.rawAccel({ acceleration: { x: undefined, y: 0, z: 0 }, accelerationIncludingGravity: { x: null, y: null, z: null } }),
  null
);
assert.strictEqual(
  dom.api.rawAccel({ acceleration: null, accelerationIncludingGravity: { x: 0, y: 0, z: 0 } }),
  0
);

// Double throw blocked & phase returns to idle after 1350ms
assert.strictEqual(dom.api.doThrow(98, "charge", null), true);
assert.strictEqual(dom.api.state.phase, "throwing");
assert.strictEqual(dom.api.doThrow(98, "charge", null), false);

// CPU HP bar should NOT drop before hitDelay (310ms for tier 6)
assert.strictEqual(dom.el("cpuHpFill").style.width, "100%");
dom.advanceBy(320);
assert.notStrictEqual(dom.el("cpuHpFill").style.width, "100%");

// Finish throw 1 -> idle, flash.go & kakutei cleaned up
dom.advanceBy(1100);
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(dom.el("flash").classList.contains("go"), false);
assert.strictEqual(dom.el("kakutei").style.display, "none");

// Space key ignored while helpOverlay is open; Escape closes it
dom.el("helpBtn").dispatch("click", {});
assert.strictEqual(dom.el("helpOverlay").style.display, "flex");
let prevented = false;
dom.dispatchWin("keydown", { code: "Space", repeat: false, target: {}, preventDefault: () => { prevented = true; } });
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(prevented, false);
dom.dispatchWin("keydown", { code: "Escape", repeat: false, target: {}, preventDefault: () => {} });
assert.strictEqual(dom.el("helpOverlay").style.display, "none");

// reset() clears all timers
dom.api.reset();
assert.strictEqual(dom.api.timers.size, 0);
assert.strictEqual(dom.api.state.phase, "idle");
assert.strictEqual(dom.api.state.throwIndex, 0);

console.log("All unit and DOM-stub tests passed!");

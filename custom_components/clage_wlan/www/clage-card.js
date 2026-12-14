/* CLAGE WLAN – Dashboard-Karte "custom:clage-card"
 * Design wie die Prism-Thermostatkarte der ezaiot-Bridge (Designgrundlage aller eigenen Karten):
 * Kartenfarbe aus dem HA-Design, erhabene/eingelassene Flächen, Ring mit Rille und Skala.
 * Ringfarbe nach Wunschtemperatur (grün → gelb → orange → rot).
 * Konfiguration (alles auch im grafischen Editor):
 *   type: custom:clage-card
 *   entity: water_heater.badezimmer_durchlauferhitzer_links
 *   name: Dusche                 (optional)
 *   layout: dial                 dial = runder Regler, compact = Schieberegler
 *   theme: auto                  auto = wie HA, light = hell, dark = dunkel
 *   return_display: countdown    Rückschaltung als Countdown (countdown) oder Uhrzeit (time)
 *   max_temp: 42                 (optional, höchstens Verbrühschutz des Geräts)
 *   show_presets: true           Kurzwahl-Tasten anzeigen
 *   kurzwahl_1..kurzwahl_3: 38   (optional, Standard 35 / 40 / 45 °C)
 *   info: [power, energy_today, water_today]   Werte unter dem Regler
 *   show_auto: true              Automatik Waschbecken/Duschen/Baden mit Schwelle und Rückschaltzeit
 */
(() => {
  const VERSION = "2026.12.13";
  const R = 120, C = 2 * Math.PI * R, ARC_LEN = 0.75 * C; // Ring wie die ezaiot-Karte (viewBox 300×300)
  const LONG_PRESS_MS = 500;
  const C_ERR = "#ef4444";
  // Farbe nach Temperatur: grün bis rot
  const TEMP_STOPS = [[30, [34, 197, 94]], [37, [234, 179, 8]], [41, [249, 115, 22]], [45, [239, 68, 68]]];
  const tempColor = (t) => {
    if (t === null || isNaN(t)) return "rgb(148,163,184)";
    if (t <= TEMP_STOPS[0][0]) return `rgb(${TEMP_STOPS[0][1]})`;
    for (let i = 1; i < TEMP_STOPS.length; i++) {
      const [t1, c1] = TEMP_STOPS[i];
      if (t <= t1) {
        const [t0, c0] = TEMP_STOPS[i - 1];
        const f = (t - t0) / (t1 - t0);
        return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * f))})`;
      }
    }
    return `rgb(${TEMP_STOPS[TEMP_STOPS.length - 1][1]})`;
  };

  // Werte unter dem Regler. sensor = translation_key des Sensors desselben Geräts;
  // stat = Zeitraum, dessen Zuwachs aus der Langzeitstatistik kommt (day / month);
  // cost = Energie mal Strompreis aus dem Gerät.
  const INFO_ITEMS = {
    power: { label: "Leistung", sensor: "power", unit: "kW", digits: 1 },
    energy_today: { label: "Energie heute", sensor: "energy_total", stat: "day", unit: "kWh", digits: 2 },
    water_today: { label: "Wasser heute", sensor: "water_total", stat: "day", unit: "l", digits: 0 },
    cost_today: { label: "Kosten heute", sensor: "energy_total", stat: "day", cost: true },
    taps_today: { label: "Zapfungen heute", sensor: "taps", stat: "day", unit: "", digits: 0 },
    usage_today: { label: "Nutzung heute", sensor: "usage_time", stat: "day", unit: "min", digits: 0 },
    energy_month: { label: "Energie Monat", sensor: "energy_total", stat: "month", unit: "kWh", digits: 1 },
    water_month: { label: "Wasser Monat", sensor: "water_total", stat: "month", unit: "l", digits: 0 },
    cost_month: { label: "Kosten Monat", sensor: "energy_total", stat: "month", cost: true },
    energy_total: { label: "Energie gesamt", sensor: "energy_total", unit: "kWh", digits: 0 },
    water_total: { label: "Wasser gesamt", sensor: "water_total", unit: "l", digits: 0 },
    taps_total: { label: "Zapfungen gesamt", sensor: "taps", unit: "", digits: 0 },
    inlet: { label: "Zulauf", sensor: "inlet_temperature", unit: "°C", digits: 1 },
  };
  const DEFAULT_INFO = ["power", "energy_today", "water_today"];
  const DEFAULT_KURZWAHL = [35, 40, 45];

  const point = (frac) => {
    const a = ((135 + frac * 270) * Math.PI) / 180;
    return [150 + R * Math.cos(a), 150 + R * Math.sin(a)];
  };
  // Ringkreis: Bogen über stroke-dasharray, um 135° gedreht (Start links unten)
  const ringCircle = (cls, dash, dy = 0) =>
    `<circle class="${cls}" cx="150" cy="${150 + dy}" r="${R}" stroke-dasharray="${dash} ${C}" transform="rotate(135 150 ${150 + dy})"></circle>`;
  // Skala zwischen Ring und Scheibe, jeder zehnte Strich länger
  const ticks = () => {
    let s = "";
    for (let i = 0; i <= 100; i++) {
      const a = ((135 + i * 2.7) * Math.PI) / 180;
      const r1 = i % 10 ? 94.4 : 90;
      s += `<line x1="${(150 + r1 * Math.cos(a)).toFixed(1)}" y1="${(150 + r1 * Math.sin(a)).toFixed(1)}" x2="${(150 + 100 * Math.cos(a)).toFixed(1)}" y2="${(150 + 100 * Math.sin(a)).toFixed(1)}"></line>`;
    }
    return s;
  };
  const fmt = (v, d = 1) => (v === null || v === undefined || v === "" || isNaN(v) ? "–" : Number(v).toFixed(d).replace(".", ","));
  const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

  // Entität desselben Geräts über den translation_key finden
  const findSensor = (hass, waterHeater, key, domain = "sensor") => {
    const ents = hass.entities || {};
    const dev = ents[waterHeater] && ents[waterHeater].device_id;
    if (dev) {
      const hit = Object.values(ents).find(
        (e) => e.device_id === dev && e.translation_key === key && e.entity_id.startsWith(domain + ".")
      );
      if (hit) return hit.entity_id;
    }
    return null;
  };
  // Rückschaltzeit in Minuten: 0 = sofort
  const fmtHold = (v) => (Number(v) > 0 ? `${String(Number(v)).replace(".", ",")} min` : "sofort");
  const AUTO_STATE_TEXT = {
    idle: "bereit",
    ready: "Duschen/Baden erwartet",
    detecting: "erkennt …",
    sink: "Waschbecken",
    shower: "Duschen/Baden",
    hold: "Duschen/Baden",
  };
  // Was gerade gezapft wird (Automatik-Erkennung): Symbole und Kurztext im Regler
  const BATH = ["mdi:shower-head", "mdi:bathtub-outline"];
  const USAGE = {
    detecting: { icons: ["mdi:water-sync"], text: "Erkennt …" },
    sink: { icons: ["mdi:faucet"], text: "Waschbecken" },
    shower: { icons: BATH, text: "Duschen/Baden" },
    hold: { icons: BATH, text: "Dusche/Bad" },
    ready: { icons: BATH, text: "Gleich Dusche/Bad" },
  };
  const hhmm = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  // Rückschaltung: als Countdown ("noch 1:45") oder als Uhrzeit ("bis 18:42")
  const retTxt = (iso, mode) => {
    if (mode === "time") return `bis ${hhmm(iso)}`;
    const s = Math.max(0, Math.round((new Date(iso) - Date.now()) / 1000));
    return `noch ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  // höchste erlaubte Temperatur: Verbrühschutz bzw. max_temp des Geräts
  const deviceMax = (st) => {
    if (!st) return 60;
    const at = st.attributes;
    return Number(at.max_temp ?? 60);
  };

  // ------------------------------------------------------------ CSS (Prism wie ezaiot)
  const CSS = `
    :host { display:block; }
    ha-card.prism {
      --pz-accent:#fb923c; --pz-blue:#38bdf8; --pz-green:#4ade80; --pz-red:#f87171;
      --pz-text:#f4f4f5; --pz-muted:#a1a1aa;
      --pz-surface: linear-gradient(145deg, rgba(255,255,255,0.07), rgba(255,255,255,0.015));
      --pz-raised: 5px 5px 12px rgba(0,0,0,0.45), -3px -3px 9px rgba(255,255,255,0.045);
      --pz-inset-bg: rgba(0,0,0,0.22);
      --pz-inset: inset 3px 3px 8px rgba(0,0,0,0.5), inset -2px -2px 6px rgba(255,255,255,0.045);
      --pz-ring: rgba(255,255,255,0.09);
      --pz-rim-hi: rgba(0,0,0,0.5); --pz-rim: rgba(255,255,255,0.09); --pz-track-c:#0f1012; --pz-groove-sh: rgba(0,0,0,0.6);
      --pz-arc-mix:#000; --pz-tick: rgba(255,255,255,0.16);
      --pz-disc:#36373c; --pz-disc2:#1e1f22; --pz-disc-sh: rgba(0,0,0,0.6);
      --pz-base: var(--ha-card-background, var(--card-background-color, #1c1c1e));
      color: var(--pz-text); border-radius: 28px; padding: 18px;
      background: linear-gradient(180deg, rgba(255,255,255,0.055), rgba(255,255,255,0.015) 45%, rgba(0,0,0,0.12)), var(--pz-base);
      border: 1px solid var(--pz-ring);
      box-shadow: 0 24px 50px -22px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.07);
      backdrop-filter: blur(22px) saturate(140%); -webkit-backdrop-filter: blur(22px) saturate(140%);
      user-select:none; -webkit-user-select:none; -webkit-touch-callout:none;
    }
    ha-card.prism.light {
      --pz-text:#1e293b; --pz-muted:#64748b; --pz-blue:#0284c7;
      --pz-surface: linear-gradient(145deg, #f6f8fb, #e9eef5);
      --pz-raised: 5px 5px 11px #c3ccd9, -5px -5px 11px #ffffff;
      --pz-inset-bg:#e6ebf2;
      --pz-inset: inset 3px 3px 7px #c8d0dc, inset -3px -3px 7px #ffffff;
      --pz-ring: rgba(255,255,255,0.9);
      --pz-rim-hi: rgba(255,255,255,0.95); --pz-rim: rgba(0,0,0,0.1); --pz-track-c:#e2e4e8; --pz-groove-sh: rgba(0,0,0,0.1);
      --pz-arc-mix:#fff; --pz-tick: rgba(30,40,60,0.18);
      --pz-disc:#ffffff; --pz-disc2:#e9ebee; --pz-disc-sh: rgba(0,0,0,0.16);
      background:
        radial-gradient(120% 60% at 15% 0%, rgba(251,146,60,0.14), transparent 60%),
        radial-gradient(120% 70% at 100% 100%, rgba(56,189,248,0.1), transparent 60%),
        linear-gradient(160deg, rgba(248,250,252,0.94), rgba(226,232,240,0.94));
      box-shadow: 0 24px 50px -26px rgba(15,23,42,0.35), inset 0 1px 0 #fff;
    }
    button { font: inherit; color: inherit; border: none; padding: 0; background: none; cursor: pointer;
      -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
    ha-icon { display:flex; }
    .hidden { display:none !important; }

    /* Kopf: rundes Symbol links, Titel mittig, Menü-Punkte rechts */
    .head { position:relative; display:flex; align-items:center; justify-content:center; min-height:40px; }
    .title-box { max-width: calc(100% - 104px); text-align:center; cursor:pointer; }
    .title { font-size:17px; font-weight:600; letter-spacing:0.2px; line-height:1.25; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .subtitle { font-size:12px; color: var(--pz-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .pz-icon { position:absolute; left:0; top:0; width:40px; height:40px; box-sizing:border-box; border:1.5px solid transparent; border-radius:50%;
      background: var(--pz-surface); box-shadow: var(--pz-raised); color: var(--pz-muted); display:grid; place-items:center;
      transition: color .3s, box-shadow .3s, border-color .3s, background .3s; }
    .pz-icon ha-icon { --mdc-icon-size:22px; }
    .pz-icon.on { color: var(--tone); border-color: var(--tone); background: var(--pz-inset-bg);
      box-shadow: var(--pz-inset), 0 0 8px color-mix(in srgb, var(--tone) 60%, transparent); }
    .hright { position:absolute; right:0; top:2px; display:flex; align-items:center; }
    .ib { width:36px; height:36px; border-radius:50%; display:grid; place-items:center; color: var(--pz-muted); }
    .ib ha-icon { --mdc-icon-size:20px; }
    .ib.on { color: var(--pz-blue); }
    .hdr { display:flex; }

    /* Ring */
    .ring { position:relative; width:min(100%, 300px); aspect-ratio:1; margin:4px auto 0; }
    .ring svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; touch-action:none; cursor:pointer; }
    .ring circle { fill:none; stroke-linecap:round; }
    .rim-hi { stroke: var(--pz-rim-hi); stroke-width:33; }
    .rim { stroke: var(--pz-rim); stroke-width:33; }
    .track { stroke: var(--pz-track-c); stroke-width:29; }
    .groove { stroke: url(#clg-groove); stroke-width:29; }
    .arc-edge { stroke: rgba(0,0,0,0.3); stroke-width:21; }
    .arc { stroke: var(--tone); stroke: color-mix(in srgb, var(--tone) 78%, var(--pz-arc-mix)); stroke-width:18; transition: stroke-dasharray .25s ease, stroke .4s; }
    .ring.dragging .arc, .ring.dragging .arc-edge, .ring.dragging .handle { transition:none; }
    .ticks line { stroke: var(--pz-tick); stroke-width:1; }
    .handle { transition: transform .25s ease; }
    .ring circle.handle-o { fill:#fff; }
    .ring circle.handle-i { fill: var(--tone); transition: fill .4s; }
    .knob { position:absolute; inset:21.9%; border-radius:50%; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
      background: radial-gradient(78% 78% at 50% 28%, var(--pz-disc), var(--pz-disc2)); box-shadow: 0 8px 14px var(--pz-disc-sh); pointer-events:none; }
    .status { display:flex; align-items:center; gap:3px; font-size:13px; opacity:.88; white-space:nowrap; }
    .status ha-icon { --mdc-icon-size:14px; }
    .status.heat { color: var(--tone); opacity:1; }
    .status .ic { display:flex; gap:4px; }
    .status.usage { flex-direction:column; gap:1px; font-weight:600; }
    .status.usage ha-icon { --mdc-icon-size:24px; }
    .target { display:flex; align-items:flex-start; line-height:1; margin:2px 0 4px; }
    .num { font-size: clamp(40px, 14vw, 56px); font-weight:400; letter-spacing:-0.5px; font-variant-numeric: tabular-nums; }
    .unit { font-size:15px; margin:6px 0 0 3px; opacity:.85; }
    .line { display:flex; align-items:center; gap:4px; font-size:13px; color: var(--pz-muted); line-height:1.35; }
    .line ha-icon { --mdc-icon-size:15px; }
    /* heizt: Soll-Temperatur pulsiert in der Ringfarbe */
    .target.heating, .big.heating { color: var(--tone); animation: clg-pulse 1.6s ease-in-out infinite; }
    .big.heating small { color: inherit; }
    @keyframes clg-pulse { 0%, 100% { opacity:1; text-shadow: 0 0 14px color-mix(in srgb, var(--tone) 70%, transparent); } 50% { opacity:.45; text-shadow:none; } }
    @media (prefers-reduced-motion: reduce) { .target.heating, .big.heating { animation:none; } }
    .line span { color: var(--pz-text); }
    .step { position:absolute; bottom:1%; width:44px; height:44px; border-radius:50%; display:grid; place-items:center;
      color: var(--pz-text); background: var(--pz-surface); box-shadow: var(--pz-raised); transition: box-shadow .15s, transform .1s; }
    .step:active { box-shadow: var(--pz-inset); transform: scale(0.96); }
    .step[disabled], .step.atmax { opacity:.35; }
    .ring .minus { left:9%; } .ring .plus { right:9%; }
    .ring .limit { position:absolute; left:50%; bottom:2.5%; transform:translateX(-50%); width:34%; flex-direction:column; text-align:center; white-space:normal; }

    .limit { display:flex; align-items:center; justify-content:center; gap:3px; font-size:11px; line-height:13px; color: var(--pz-muted); transition: color .3s; white-space:nowrap; }
    .limit ha-icon { --mdc-icon-size:13px; }
    .limit.flash { color:#f59e0b; font-weight:600; }

    /* kompakt */
    .scale { display:flex; justify-content:space-between; align-items:flex-end; gap:8px; margin-top:12px; font-size:11px; color: var(--pz-muted); }
    .big { font-size:30px; line-height:1; color: var(--pz-text); font-variant-numeric: tabular-nums; }
    .big small { font-size:13px; margin-left:2px; opacity:.85; }
    .trk-hit { padding:10px 2px 6px; cursor:pointer; touch-action:none; }
    .trk { height:16px; border-radius:16px; background: var(--pz-track-c); position:relative; overflow:hidden;
      box-shadow: 0 0 0 2px var(--pz-rim), inset 0 2px 4px var(--pz-groove-sh); }
    .fill { position:absolute; left:3px; top:3px; bottom:3px; border-radius:12px; transition: width .25s ease; }

    /* Tasten */
    .row { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:9px; margin-top:12px; }
    .row.c { grid-template-columns: 46px 1fr 46px; grid-auto-flow:row; }
    .row.c .presets { margin:0; }
    .presets { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:9px; margin-top:12px; }
    .btn { height:42px; border-radius:14px; display:flex; align-items:center; justify-content:center; gap:6px; box-sizing:border-box;
      background: var(--pz-surface); box-shadow: var(--pz-raised); color: var(--pz-text); font-size:14px; transition: box-shadow .2s, color .2s, background .2s; }
    .btn:active { box-shadow: var(--pz-inset); }
    .btn.active { --c: var(--tone); background: var(--pz-inset-bg); color: var(--c);
      box-shadow: var(--pz-inset), 0 0 0 1.5px color-mix(in srgb, var(--c) 60%, transparent); }
    .btn.over { opacity:.4; text-decoration: line-through; }
    .btn[disabled] { opacity:.35; }
    .mode { height:46px; border-radius:16px; color: var(--pz-muted); }
    .mode ha-icon { --mdc-icon-size:22px; }
    .mode.sq { color: var(--pz-text); }
    .mode.on-blue, .mode.on-green { background: var(--pz-inset-bg); color: var(--c);
      box-shadow: var(--pz-inset), 0 0 0 1.5px color-mix(in srgb, var(--c) 60%, transparent); }
    .mode.on-blue { --c: var(--pz-blue); } .mode.on-green { --c: var(--pz-green); }
    .mode.on-blue ha-icon, .mode.on-green ha-icon { filter: drop-shadow(0 0 6px color-mix(in srgb, var(--c) 80%, transparent)); }
    .mode.open:not(.on-green) { color: var(--pz-text); }

    /* eingelassene Rahmen: Werte, Automatik */
    .panel { margin-top:12px; border-radius:18px; background: var(--pz-inset-bg); box-shadow: var(--pz-inset); padding:10px 8px; }
    .info { display:grid; gap:10px 4px; text-align:center; }
    .tile { font-size:11px; color: var(--pz-muted); border-radius:10px; padding:2px 0; transition: color .45s; }
    .tile b { display:block; font-size:14px; font-weight:500; color: var(--pz-text); white-space:nowrap; transition: color .45s; }
    .tile.hold, .tile.hold b { color: var(--pz-blue); }
    .auto { padding:12px 14px; }
    .auto-row { display:flex; align-items:center; gap:10px; }
    .auto-label { font-weight:600; font-size:14px; }
    .auto-state { flex:1; font-size:12px; color: var(--pz-muted); }
    .toggle { width:42px; min-width:42px; height:24px; border-radius:12px; position:relative; background: var(--pz-inset-bg); box-shadow: var(--pz-inset); transition: background .2s; }
    .toggle::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%;
      background: var(--pz-surface), var(--pz-muted); box-shadow: var(--pz-raised); transition: transform .2s, background .2s; }
    .toggle.on { background: color-mix(in srgb, var(--pz-green) 35%, transparent); }
    .toggle.on::after { transform: translateX(18px); background: var(--pz-green); }
    .auto-thr-row { display:flex; align-items:center; gap:8px; margin-top:8px; font-size:13px; color: var(--pz-muted); }
    .auto-thr-row > span { white-space:nowrap; }
    .auto-thr-row ha-slider { flex:1; --md-sys-color-primary: var(--pz-green); }
    .auto-thr-val { min-width:72px; text-align:right; color: var(--pz-text); }
    .auto-hint { margin-top:2px; font-size:12px; color: var(--pz-muted); }

    .error { margin-top:12px; padding:8px 10px; border-radius:14px; background: color-mix(in srgb, ${C_ERR} 18%, transparent); color: var(--pz-red); font-size:13px; text-align:center; }
    .unavailable { opacity:.45; pointer-events:none; }
  `;

  class ClageCard extends HTMLElement {
    setConfig(config) {
      if (!config || !config.entity) throw new Error("Bitte eine Entität angeben (water_heater.…)");
      this._config = config;
      this._pending = null;
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
      this._built = false;
      this._stats = {};
      this._statsAt = 0;
      // auf-/zugeklappt: zuletzt gewählter Zustand dieses Browsers, sonst Karteneinstellung
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(`clage-card:${config.entity}`) || "{}"); } catch (e) { saved = {}; }
      this._open = {
        info: saved.info ?? config.open_info === true,
        auto: saved.auto ?? config.open_auto === true,
      };
    }

    _compact() { return this._config.layout === "compact"; }

    _toggle(key) {
      this._open[key] = !this._open[key];
      try { localStorage.setItem(`clage-card:${this._config.entity}`, JSON.stringify(this._open)); } catch (e) { /* privat */ }
      this._update();
    }

    static getStubConfig(hass) {
      const ent = Object.keys(hass.states).find(
        (e) => e.startsWith("water_heater.") && hass.states[e].attributes.presets !== undefined
      );
      return { entity: ent || "water_heater.durchlauferhitzer", show_presets: true, info: DEFAULT_INFO };
    }

    // grafischer Editor (Kartenkonfiguration in der Oberfläche)
    static getConfigElement() { return document.createElement("clage-card-editor"); }

    getCardSize() { return this._config && this._compact() ? 4 : 8; }
    getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

    set hass(hass) {
      this._hass = hass;
      if (!this._built) this._build();
      // hell oder dunkel: fest per Karteneinstellung oder wie das HA-Design
      const mode = this._config.theme;
      const dark = mode === "dark" || (mode !== "light" && Boolean(hass.themes && hass.themes.darkMode));
      this.shadowRoot.querySelector("ha-card").classList.toggle("light", !dark);
      this._update();
      this._refreshToday();
    }

    disconnectedCallback() { clearTimeout(this._timer); clearInterval(this._tick); this._tick = null; }

    _infoKeys() {
      if (Array.isArray(this._config.info)) return this._config.info.filter((k) => INFO_ITEMS[k]);
      if (this._config.show_info === false) return [];
      return DEFAULT_INFO;
    }

    _build() {
      const compact = this._compact();
      const head = `
        <div class="head">
          <button class="pz-icon more" title="Details"><ha-icon icon="mdi:water-boiler"></ha-icon></button>
          <div class="title-box more"><div class="title"></div>${compact ? `<div class="subtitle"></div>` : ""}</div>
          <div class="hright">
            <div class="hdr">
              <button class="ib info-btn" title="Werte"><ha-icon icon="mdi:chart-bar"></ha-icon></button>
              <button class="ib auto-btn" title="Automatik"><ha-icon icon="mdi:auto-mode"></ha-icon></button>
            </div>
            <button class="ib more" title="Details"><ha-icon icon="mdi:dots-vertical"></ha-icon></button>
          </div>
        </div>`;
      const dialHtml = `
        <div class="ring">
          <svg viewBox="0 0 300 300" aria-hidden="true">
            <defs>
              <radialGradient id="clg-groove" gradientUnits="userSpaceOnUse" cx="150" cy="150" r="${R + 14.5}">
                <stop offset="${((R - 14.5) / (R + 14.5)).toFixed(3)}" style="stop-color:var(--pz-groove-sh)"></stop>
                <stop offset="0.85" style="stop-color:var(--pz-groove-sh);stop-opacity:0"></stop>
                <stop offset="0.93" style="stop-color:var(--pz-groove-sh);stop-opacity:0"></stop>
                <stop offset="1" style="stop-color:var(--pz-groove-sh)"></stop>
              </radialGradient>
            </defs>
            ${ringCircle("rim-hi", ARC_LEN, 1.3)}
            ${ringCircle("rim", ARC_LEN)}
            ${ringCircle("track", ARC_LEN)}
            ${ringCircle("groove", ARC_LEN)}
            ${ringCircle("arc-edge", 0)}
            ${ringCircle("arc", 0)}
            <g class="ticks">${ticks()}</g>
            <g class="handle"><circle class="handle-o" r="14.4"></circle><circle class="handle-i" r="6.7"></circle></g>
          </svg>
          <div class="knob">
            <div class="status"></div>
            <div class="target"><span class="num"></span><span class="unit"></span></div>
            <div class="line cur"><ha-icon icon="mdi:thermometer-water"></ha-icon><span></span></div>
            <div class="line flow"><ha-icon icon="mdi:waves-arrow-right"></ha-icon><span></span></div>
          </div>
          <button class="step minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>
          <div class="limit"></div>
          <button class="step plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>
        </div>
        <div class="presets"></div>`;
      const compactHtml = `
        <div class="scale"><span class="minlbl"></span><span class="big"></span><span class="limit"></span></div>
        <div class="trk-hit"><div class="trk"><div class="fill"></div></div></div>
        <div class="row c">
          <button class="btn mode sq minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>
          <div class="presets"></div>
          <button class="btn mode sq plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>
        </div>`;
      this.shadowRoot.innerHTML = `
        <style>${CSS}</style>
        <ha-card class="prism">
          ${head}
          <div class="body">
            ${compact ? compactHtml : dialHtml}
            <div class="row modes">
              <button class="btn mode info-btn" title="Werte"><ha-icon icon="mdi:chart-bar"></ha-icon></button>
              <button class="btn mode auto-btn" title="Automatik"><ha-icon icon="mdi:auto-mode"></ha-icon></button>
            </div>
            <div class="panel info"></div>
            <div class="panel auto">
              <div class="auto-row">
                <span class="auto-label">Automatik</span>
                <span class="auto-state"></span>
                <button class="toggle auto-switch" title="Automatik ein/aus"></button>
              </div>
              <div class="auto-thr-row">
                <span>Dusche/Bad ab</span>
                <ha-slider class="auto-thr" min="1" max="15" step="0.5" labeled></ha-slider>
                <span class="auto-thr-val"></span>
              </div>
              <div class="auto-thr-row auto-hold-row" title="So lange bleibt nach dem Duschen/Baden die warme Temperatur, bevor zurückgeschaltet wird">
                <span>Zurück nach</span>
                <ha-slider class="auto-hold" min="0" max="15" step="0.5" labeled></ha-slider>
                <span class="auto-thr-val auto-hold-val"></span>
              </div>
              <div class="auto-hint"></div>
            </div>
            <div class="error hidden"></div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      root.querySelector(".minus").addEventListener("click", () => this._step(-1));
      root.querySelector(".plus").addEventListener("click", () => this._step(1));
      root.querySelectorAll(".more").forEach((el) => el.addEventListener("click", () => this._openMoreInfo(this._config.entity)));
      root.querySelectorAll(".info-btn").forEach((b) => b.addEventListener("click", () => this._toggle("info")));
      root.querySelectorAll(".auto-btn").forEach((b) => b.addEventListener("click", () => this._toggle("auto")));
      root.querySelector(".auto-switch").addEventListener("click", (ev) => {
        const eid = findSensor(this._hass, this._config.entity, "auto_mode", "switch");
        if (!eid) return;
        const on = ev.currentTarget.classList.toggle("on");
        this._hass.callService("switch", on ? "turn_on" : "turn_off", { entity_id: eid });
      });
      const thr = root.querySelector(".auto-thr");
      thr.addEventListener("input", (ev) => {
        root.querySelector(".auto-thr-val").textContent = `${fmt(ev.target.value)} l/min`;
      });
      thr.addEventListener("change", (ev) => {
        const eid = findSensor(this._hass, this._config.entity, "auto_threshold", "number");
        if (eid) this._hass.callService("number", "set_value", { entity_id: eid, value: Number(ev.target.value) });
      });
      const hold = root.querySelector(".auto-hold");
      hold.addEventListener("input", (ev) => {
        root.querySelector(".auto-hold-val").textContent = fmtHold(ev.target.value);
      });
      hold.addEventListener("change", (ev) => {
        const eid = findSensor(this._hass, this._config.entity, "auto_hold", "number");
        if (eid) this._hass.callService("number", "set_value", { entity_id: eid, value: Number(ev.target.value) });
      });
      if (compact) this._bindSlider(); else this._bindDial();
      this._built = true;
    }

    // Ziehen am Ring
    _bindDial() {
      const ring = this.shadowRoot.querySelector(".ring");
      const svg = ring.querySelector("svg");
      const toBox = (ev) => {
        const rect = svg.getBoundingClientRect();
        return [((ev.clientX - rect.left) / rect.width) * 300 - 150, ((ev.clientY - rect.top) / rect.height) * 300 - 150];
      };
      const onMove = (ev) => {
        if (!this._dragging) return;
        const [x, y] = toBox(ev);
        let deg = (Math.atan2(y, x) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        let rel = deg - 135;
        if (rel < 0) rel += 360;
        if (rel > 270) rel = rel > 315 ? 0 : 270;
        const lim = this._limits();
        this._setLocal(this._round(lim.min + (rel / 270) * (lim.max - lim.min)), false);
      };
      svg.addEventListener("pointerdown", (ev) => {
        // nur am Ring greifen, nicht in der Mitte
        const [x, y] = toBox(ev);
        const d = Math.hypot(x, y);
        if (d < R - 28 || d > R + 24) return;
        this._dragging = true;
        ring.classList.add("dragging");
        svg.setPointerCapture(ev.pointerId);
        onMove(ev);
      });
      svg.addEventListener("pointermove", onMove);
      const end = () => {
        if (!this._dragging) return;
        this._dragging = false;
        ring.classList.remove("dragging");
        this._send();
      };
      svg.addEventListener("pointerup", end);
      svg.addEventListener("pointercancel", end);
    }

    // Ziehen oder Tippen auf dem Schieberegler (kompakt)
    _bindSlider() {
      const hit = this.shadowRoot.querySelector(".trk-hit");
      const trk = this.shadowRoot.querySelector(".trk");
      const onMove = (ev) => {
        if (!this._dragging) return;
        const rect = trk.getBoundingClientRect();
        const frac = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
        const lim = this._limits();
        this._setLocal(this._round(lim.min + frac * (lim.max - lim.min)), false);
      };
      hit.addEventListener("pointerdown", (ev) => {
        this._dragging = true;
        hit.setPointerCapture(ev.pointerId);
        onMove(ev);
      });
      hit.addEventListener("pointermove", onMove);
      const end = () => { if (this._dragging) { this._dragging = false; this._send(); } };
      hit.addEventListener("pointerup", end);
      hit.addEventListener("pointercancel", end);
    }

    _attrs() {
      const st = this._hass && this._hass.states[this._config.entity];
      const at = st ? st.attributes : {};
      return {
        st,
        target: at.temperature,
        current: at.current_temperature,
        inlet: at.inlet_temperature,
        flow: at.flow,
        power: at.power,
        presets: at.presets || [],
        error: at.error,
        flowing: at.water_flowing,
        scald: at.scald_protection,
      };
    }

    // Regelbereich: Gerät (Verbrühschutz) und optional kleiner per Karte
    _limits() {
      const st = this._hass && this._hass.states[this._config.entity];
      const at = st ? st.attributes : {};
      const min = Number(at.min_temp ?? 20);
      const devMax = deviceMax(st);
      const cfgMax = num(this._config.max_temp);
      const max = cfgMax !== null ? Math.max(min + 1, Math.min(devMax, cfgMax)) : devMax;
      return { min, max, devMax, step: Number(at.target_temp_step ?? 0.5), byScald: max >= devMax - 0.01 };
    }

    _presets() {
      return DEFAULT_KURZWAHL.map((def, i) => {
        const own = num(this._config[`kurzwahl_${i + 1}`]);
        return own !== null ? own : def;
      });
    }

    _round(v) {
      const lim = this._limits();
      const r = Math.round(v / lim.step) * lim.step;
      return Math.min(lim.max, Math.max(lim.min, Number(r.toFixed(1))));
    }

    _step(dir) {
      const a = this._attrs();
      const lim = this._limits();
      const base = this._pending ?? Number(a.target ?? lim.min);
      if (dir > 0 && base >= lim.max - 0.01) { this._flashLimit(); return; }
      this._setLocal(this._round(base + dir * lim.step), true);
    }

    // Hinweis kurz hervorheben, wenn jemand über die Grenze will
    _flashLimit() {
      const el = this.shadowRoot.querySelector(".limit");
      if (!el) return;
      el.classList.add("flash");
      clearTimeout(this._flashTimer);
      this._flashTimer = setTimeout(() => el.classList.remove("flash"), 1500);
    }

    _setLocal(value, debounce) {
      this._pending = value;
      this._update();
      if (debounce) {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this._send(), 900);
      }
    }

    _send() {
      clearTimeout(this._timer);
      if (this._pending === null) return;
      const value = this._pending;
      this._hass.callService("water_heater", "set_temperature", { entity_id: this._config.entity, temperature: value });
      // lokale Anzeige halten, bis das Gerät den neuen Wert meldet
      clearTimeout(this._resetTimer);
      this._resetTimer = setTimeout(() => { this._pending = null; this._update(); }, 15000);
    }

    // Zuwachs heute / diesen Monat aus der Langzeitstatistik, alle 2 Minuten
    async _refreshToday() {
      const wanted = new Set(
        this._infoKeys().filter((k) => INFO_ITEMS[k].stat).map((k) => `${INFO_ITEMS[k].sensor}|${INFO_ITEMS[k].stat}`)
      );
      if (!wanted.size || this._loadingStats || Date.now() - this._statsAt < 120000) return;
      this._loadingStats = true;
      this._statsAt = Date.now();
      for (const key of wanted) {
        const [sensor, period] = key.split("|");
        const eid = findSensor(this._hass, this._config.entity, sensor);
        if (!eid) continue;
        try {
          const res = await this._hass.callWS({
            type: "recorder/statistic_during_period",
            statistic_id: eid,
            calendar: { period },
            types: ["change"],
          });
          this._stats[key] = res && res.change !== undefined ? res.change : null;
        } catch (e) {
          // Statistik noch nicht vorhanden – Anzeige bleibt "–"
        }
      }
      this._loadingStats = false;
      this._update();
    }

    _openMoreInfo(entityId) {
      if (!entityId) return;
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
    }

    _sensorValue(key) {
      const eid = findSensor(this._hass, this._config.entity, key);
      return eid && this._hass.states[eid] ? num(this._hass.states[eid].state) : null;
    }

    _infoValue(k, a) {
      const it = INFO_ITEMS[k];
      let value;
      if (k === "power") value = a.power;
      else if (k === "inlet") value = a.inlet;
      else if (it.stat) value = this._stats[`${it.sensor}|${it.stat}`];
      else value = this._sensorValue(it.sensor);
      if (it.cost) {
        const price = this._sensorValue("power_costs"); // ct/kWh, im Gerät eingestellt
        return value == null || price == null ? "–" : `${fmt((value * price) / 100, 2)} €`;
      }
      return `${fmt(value, it.digits)}${it.unit ? " " + it.unit : ""}`;
    }

    _renderInfo(a) {
      const el = this.shadowRoot.querySelector(".info");
      const keys = this._infoKeys();
      el.style.display = keys.length && this._open.info ? "grid" : "none";
      const cols = this._compact() ? 4 : 3;
      el.style.gridTemplateColumns = `repeat(${Math.min(keys.length, cols) || 1}, minmax(0, 1fr))`;
      const sig = keys.join(",");
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.innerHTML = "";
        keys.forEach((k) => {
          const d = document.createElement("div");
          d.className = "tile";
          d.dataset.key = k;
          d.title = "Lange drücken für den Verlauf";
          d.innerHTML = `<b></b>${INFO_ITEMS[k].label}`;
          let timer = null;
          const cancel = () => { clearTimeout(timer); timer = null; d.classList.remove("hold"); };
          d.addEventListener("pointerdown", () => {
            cancel();
            d.classList.add("hold"); // färbt sich während des Haltens blau
            timer = setTimeout(() => {
              timer = null;
              d.classList.remove("hold");
              this._openMoreInfo(findSensor(this._hass, this._config.entity, INFO_ITEMS[k].sensor));
            }, LONG_PRESS_MS);
          });
          ["pointerup", "pointerleave", "pointercancel"].forEach((t) => d.addEventListener(t, cancel));
          d.addEventListener("contextmenu", (ev) => ev.preventDefault());
          el.appendChild(d);
        });
      }
      el.querySelectorAll(":scope > div").forEach((d) => {
        d.querySelector("b").textContent = this._infoValue(d.dataset.key, a);
      });
    }

    // Tasten zum Auf-/Zuklappen: als Modus-Tasten unter der Kurzwahl ("chips") oder als Symbole im Kopf ("header").
    // Die Automatik-Taste leuchtet grün, solange die Automatik eingeschaltet ist.
    _renderToggles(hasAuto, autoOn) {
      const root = this.shadowRoot;
      const hasInfo = this._infoKeys().length > 0;
      const header = this._config.toggle_style === "header";
      root.querySelector(".hdr").style.display = header && (hasInfo || hasAuto) ? "flex" : "none";
      root.querySelector(".modes").style.display = !header && (hasInfo || hasAuto) ? "" : "none";
      root.querySelectorAll(".info-btn").forEach((b) => {
        b.style.display = hasInfo ? "" : "none";
        b.classList.toggle(b.classList.contains("mode") ? "on-blue" : "on", this._open.info);
      });
      root.querySelectorAll(".auto-btn").forEach((b) => {
        b.style.display = hasAuto ? "" : "none";
        if (b.classList.contains("mode")) {
          b.classList.toggle("on-green", Boolean(autoOn));
          b.classList.toggle("open", this._open.auto);
        } else {
          b.classList.toggle("on", this._open.auto);
        }
      });
    }

    // Automatik Waschbecken/Dusche: Schalter, Schwelle, letzte Erkennung
    _renderAuto() {
      const root = this.shadowRoot;
      const box = root.querySelector(".auto");
      const sw = findSensor(this._hass, this._config.entity, "auto_mode", "switch");
      const num_ = findSensor(this._hass, this._config.entity, "auto_threshold", "number");
      const det = findSensor(this._hass, this._config.entity, "auto_state");
      const show = this._config.show_auto === true && sw && num_;
      const swState = show ? this._hass.states[sw] : null;
      const on = Boolean(swState && swState.state === "on");
      box.style.display = show && this._open.auto ? "block" : "none";
      this._renderToggles(Boolean(show), on);
      if (!show) return;
      root.querySelector(".auto-switch").classList.toggle("on", on);
      const detState = det ? this._hass.states[det] : null;
      let stateText = on ? (detState && AUTO_STATE_TEXT[detState.state]) || "ein" : "aus";
      const ret = detState && detState.attributes.return_at;
      if (on && detState.state === "hold" && ret) {
        stateText += ` · ${retTxt(ret, this._config.return_display)}`;
      }
      root.querySelector(".auto-state").textContent = stateText;
      const thrState = this._hass.states[num_];
      const slider = root.querySelector(".auto-thr");
      const idle = document.activeElement !== this;
      if (thrState && !slider.matches(":active") && idle) {
        slider.value = Number(thrState.state);
        root.querySelector(".auto-thr-val").textContent = `${fmt(thrState.state)} l/min`;
      }
      const holdId = findSensor(this._hass, this._config.entity, "auto_hold", "number");
      const holdState = holdId ? this._hass.states[holdId] : null;
      root.querySelector(".auto-hold-row").style.display = holdState ? "" : "none";
      const holdSlider = root.querySelector(".auto-hold");
      if (holdState && !holdSlider.matches(":active") && idle) {
        holdSlider.value = Number(holdState.state);
        root.querySelector(".auto-hold-val").textContent = fmtHold(holdState.state);
      }
      const attrs = detState ? detState.attributes : {};
      root.querySelector(".auto-hint").textContent = attrs.last_draw_off
        ? `Letzte Zapfung: ${AUTO_STATE_TEXT[attrs.last_draw_off] || attrs.last_draw_off}, max. ${fmt(attrs.last_max_flow)} l/min`
        : "Noch keine Zapfung erkannt";
    }

    _update() {
      if (!this._built || !this._hass) return;
      const root = this.shadowRoot;
      const compact = this._compact();
      const a = this._attrs();
      const lim = this._limits();
      const name = this._config.name || (a.st && a.st.attributes.friendly_name) || this._config.entity;
      root.querySelector(".title").textContent = name;
      const body = root.querySelector(".body");
      if (!a.st || a.st.state === "unavailable") {
        body.classList.add("unavailable");
        if (compact) root.querySelector(".subtitle").textContent = "Nicht erreichbar";
        else root.querySelector(".status").textContent = "Nicht erreichbar";
        return;
      }
      body.classList.remove("unavailable");
      if (this._pending !== null && a.target !== undefined && Math.abs(Number(a.target) - this._pending) < 0.05 && !this._dragging) {
        this._pending = null; // Gerät hat den Wert übernommen
      }
      const target = this._pending ?? Number(a.target);
      const heating = Boolean(a.flowing || a.st.state === "electric");
      const problem = Boolean(a.error && a.error !== "ok");
      const tone = problem ? C_ERR : tempColor(target);
      root.querySelector("ha-card").style.setProperty("--tone", tone);
      // Nutzung aus der Automatik-Erkennung: Waschbecken oder Duschen/Baden
      const detId = findSensor(this._hass, this._config.entity, "auto_state");
      const det = detId ? this._hass.states[detId] : null;
      const usage = !problem && det ? USAGE[det.state] : null;
      let usageTxt = usage ? usage.text : null;
      const holding = Boolean(usage && det.state === "hold" && det.attributes.return_at);
      if (holding) usageTxt += ` ${retTxt(det.attributes.return_at, this._config.return_display)}`;
      // Countdown: jede Sekunde neu zeichnen, solange die Rückschaltzeit läuft
      const ticking = holding && this._config.return_display !== "time";
      if (ticking && !this._tick) this._tick = setInterval(() => this._update(), 1000);
      if (!ticking && this._tick) { clearInterval(this._tick); this._tick = null; }
      const headIcon = usage && det.state !== "detecting" ? usage.icons[0] : "mdi:water-boiler";
      const hi = root.querySelector(".pz-icon ha-icon");
      if (hi.getAttribute("icon") !== headIcon) hi.setAttribute("icon", headIcon);
      root.querySelector(".pz-icon").classList.toggle("on", heating || problem || Boolean(usage));
      const stateTxt = problem ? "Störung" : usageTxt || (heating ? "Heizt" : "Bereit");
      const frac = isNaN(target) ? 0 : Math.max(0, Math.min(1, (target - lim.min) / (lim.max - lim.min || 1)));

      if (compact) {
        root.querySelector(".subtitle").textContent =
          `${stateTxt} · Ist ${fmt(a.current)} °C` + (heating ? ` · ${fmt(a.flow)} l/min` : "");
        root.querySelector(".big").innerHTML = isNaN(target) ? "–" : `${fmt(target)}<small>°C</small>`;
        root.querySelector(".big").classList.toggle("heating", heating && !problem);
        root.querySelector(".minlbl").textContent = `${fmt(lim.min, 0)} °C`;
        // Verlauf über die ganze Skala, die Füllung zeigt davon den Teil bis zum Soll-Wert
        const span = lim.max - lim.min || 1;
        const stops = TEMP_STOPS.map(([t]) => `${tempColor(t)} ${(((t - lim.min) / span) * 100).toFixed(1)}%`).join(", ");
        const fill = root.querySelector(".fill");
        const w = Math.max(4, frac * 100);
        fill.style.width = `calc(${w}% - 6px)`;
        fill.style.background = problem ? C_ERR : `linear-gradient(90deg, ${stops})`;
        fill.style.backgroundSize = `${(100 / w) * 100}% 100%`;
      } else {
        const dash = `${Math.max(0.001, frac) * ARC_LEN} ${C}`;
        root.querySelectorAll(".arc, .arc-edge").forEach((c) => c.setAttribute("stroke-dasharray", dash));
        const [hx, hy] = point(frac);
        root.querySelector(".handle").setAttribute("transform", `translate(${hx} ${hy})`);
        const status = root.querySelector(".status");
        const icons = problem ? ["mdi:alert-circle-outline"] : usage ? usage.icons : [heating ? "mdi:fire" : "mdi:sleep"];
        const html = `<span class="ic">${icons.map((i) => `<ha-icon icon="${i}"></ha-icon>`).join("")}</span><span>${stateTxt}</span>`;
        if (status.innerHTML !== html) status.innerHTML = html;
        status.classList.toggle("heat", heating || problem || Boolean(usage));
        status.classList.toggle("usage", Boolean(usage));
        root.querySelector(".num").textContent = isNaN(target) ? "–" : fmt(target);
        root.querySelector(".unit").textContent = isNaN(target) ? "" : "°C";
        root.querySelector(".cur span").textContent = `${fmt(a.current)} °C`;
        root.querySelector(".target").classList.toggle("heating", heating && !problem);
        root.querySelector(".flow span").textContent = `${fmt(a.flow)} l/min`;
      }

      // Obergrenze: Verbrühschutz des Geräts oder eigene Grenze der Karte
      const scald = num(a.scald);
      const limitEl = root.querySelector(".limit");
      const showLimit = lim.max < 60;
      const maxTxt = fmt(lim.max, lim.max % 1 ? 1 : 0);
      const why = lim.byScald && scald !== null ? "Verbrühschutz" : "Karte";
      limitEl.innerHTML = showLimit
        ? compact
          ? `<ha-icon icon="mdi:shield-alert-outline"></ha-icon><span>max. ${maxTxt} °C</span>`
          : `<span style="display:flex;align-items:center;gap:3px"><ha-icon icon="mdi:shield-alert-outline"></ha-icon>max. ${maxTxt} °C</span><span>${why}</span>`
        : compact ? `${maxTxt} °C` : "";
      limitEl.title = showLimit ? `Obergrenze: ${why}` : "";
      // Plus nicht deaktivieren, damit ein Klick den Hinweis aufblinken lässt
      root.querySelector(".plus").classList.toggle("atmax", !isNaN(target) && target >= lim.max - 0.01);
      root.querySelector(".minus").disabled = !isNaN(target) && target <= lim.min + 0.01;

      const presetsEl = root.querySelector(".presets");
      const showPresets = this._config.show_presets !== false;
      presetsEl.style.visibility = showPresets ? "" : "hidden";
      if (!compact) presetsEl.style.display = showPresets ? "" : "none";
      const presets = this._presets();
      const presetKey = JSON.stringify(presets) + target + "|" + lim.max;
      if (presetsEl.dataset.key !== presetKey) {
        presetsEl.dataset.key = presetKey;
        presetsEl.innerHTML = "";
        presets.forEach((p) => {
          const b = document.createElement("button");
          const over = p !== null && p > lim.max + 0.01;
          b.className = "btn" + (p !== null && Math.abs(p - target) < 0.05 ? " active" : "") + (over ? " over" : "");
          b.textContent = p === null ? "–" : `${fmt(p, p % 1 ? 1 : 0)}°`;
          b.title = over ? `Über der Obergrenze (max. ${maxTxt} °C) – nicht einstellbar` : `${fmt(p)} °C`;
          b.disabled = p === null;
          b.addEventListener("click", () => {
            if (p === null) return;
            if (over) { this._flashLimit(); return; }
            this._pending = p; this._send(); this._update();
          });
          presetsEl.appendChild(b);
        });
      }
      this._renderInfo(a);
      this._renderAuto();
      const err = root.querySelector(".error");
      err.classList.toggle("hidden", !problem);
      err.textContent = problem ? `Gerät meldet: ${a.error}` : "";
    }
  }

  // ------------------------------------------------------------ Editor
  const LABELS = {
    entity: "Durchlauferhitzer",
    name: "Name (optional)",
    layout: "Darstellung",
    theme: "Design",
    max_temp: "Höchsttemperatur",
    show_presets: "Kurzwahl-Tasten anzeigen",
    kurzwahl_1: "Kurzwahl 1",
    kurzwahl_2: "Kurzwahl 2",
    kurzwahl_3: "Kurzwahl 3",
    info: "Werte unter dem Regler (Reihenfolge per Ziehen; lange drücken öffnet den Verlauf)",
    show_auto: "Automatik Waschbecken/Duschen/Baden anzeigen (Schalter, Schwelle, Rückschaltzeit)",
    toggle_style: "Werte und Automatik aufklappen über",
    open_info: "Werte anfangs offen",
    open_auto: "Automatik anfangs offen",
    return_display: "Rückschaltung anzeigen als",
  };

  const buildSchema = (hass, config) => {
    const st = hass && config.entity ? hass.states[config.entity] : null;
    const at = st ? st.attributes : {};
    const min = Number(at.min_temp ?? 20);
    const max = deviceMax(st);
    const tempSel = { number: { min, max, step: 0.5, mode: "box", unit_of_measurement: "°C" } };
    const select = (options) => ({ select: { mode: "dropdown", options } });
    return [
      {
        name: "entity",
        required: true,
        selector: { entity: { filter: [{ domain: "water_heater", integration: "clage_wlan" }] } },
      },
      { name: "name", selector: { text: {} } },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "layout", selector: select([{ value: "dial", label: "Rund (Regler)" }, { value: "compact", label: "Kompakt (Schieberegler)" }]) },
          { name: "theme", selector: select([{ value: "auto", label: "Automatisch (wie Home Assistant)" }, { value: "light", label: "Hell" }, { value: "dark", label: "Dunkel" }]) },
        ],
      },
      { name: "max_temp", selector: { number: { min, max, step: 0.5, mode: "slider", unit_of_measurement: "°C" } } },
      { name: "show_presets", selector: { boolean: {} } },
      {
        type: "grid",
        name: "",
        schema: [1, 2, 3].map((i) => ({ name: `kurzwahl_${i}`, selector: tempSel })),
      },
      {
        name: "info",
        selector: {
          select: {
            multiple: true,
            reorder: true, // Reihenfolge per Ziehen = Reihenfolge auf der Karte
            options: Object.entries(INFO_ITEMS).map(([value, v]) => ({ value, label: v.label })),
          },
        },
      },
      { name: "show_auto", selector: { boolean: {} } },
      {
        name: "return_display",
        selector: select([
          { value: "countdown", label: "Countdown (noch 1:45)" },
          { value: "time", label: "Uhrzeit (bis 18:42)" },
        ]),
      },
      {
        name: "toggle_style",
        selector: select([
          { value: "chips", label: "Tasten unter der Kurzwahl" },
          { value: "header", label: "Symbole oben rechts im Kopf" },
        ]),
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "open_info", selector: { boolean: {} } },
          { name: "open_auto", selector: { boolean: {} } },
        ],
      },
    ];
  };

  class ClageCardEditor extends HTMLElement {
    setConfig(config) {
      const cfg = { show_presets: true, layout: "dial", theme: "auto", ...config };
      if (!Array.isArray(cfg.info)) cfg.info = cfg.show_info === false ? [] : [...DEFAULT_INFO];
      cfg.info = cfg.info.filter((k) => INFO_ITEMS[k]);
      delete cfg.show_info;
      delete cfg.kurzwahl_4;
      this._config = cfg;
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      if (this._form) this._form.hass = hass;
      else this._render();
    }

    _render() {
      if (!this._hass || !this._config) return;
      if (!this._form) {
        this._form = document.createElement("ha-form");
        this._form.computeLabel = (s) => LABELS[s.name] || s.name;
        this._form.computeHelper = (s) => {
          if (s.name === "max_temp") return "Leer = bis zum Verbrühschutz des Geräts";
          if (s.name && s.name.startsWith("kurzwahl_")) {
            return `Leer = ${DEFAULT_KURZWAHL[Number(s.name.slice(-1)) - 1]} °C`;
          }
          return undefined;
        };
        this._form.addEventListener("value-changed", (ev) => {
          const config = { ...ev.detail.value };
          for (const k of ["name", "max_temp", "kurzwahl_1", "kurzwahl_2", "kurzwahl_3"]) {
            if (config[k] === "" || config[k] === null || config[k] === undefined) delete config[k];
          }
          const entityChanged = config.entity !== this._config.entity;
          this._config = config;
          if (entityChanged) this._form.schema = buildSchema(this._hass, config);
          this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
        });
        this.appendChild(this._form);
      }
      this._form.hass = this._hass;
      this._form.schema = buildSchema(this._hass, this._config);
      this._form.data = this._config;
    }
  }

  if (!customElements.get("clage-card-editor")) customElements.define("clage-card-editor", ClageCardEditor);
  if (!customElements.get("clage-card")) customElements.define("clage-card", ClageCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === "clage-card")) {
    window.customCards.push({
      type: "clage-card",
      name: "CLAGE Durchlauferhitzer",
      description: "Durchlauferhitzer-Karte im Prism-Design: runder Regler oder kompakt (CLAGE WLAN)",
      preview: true,
    });
  }
  console.info(`%c CLAGE-CARD %c ${VERSION} `, "background:#ff7a00;color:#fff", "background:#333;color:#fff");
})();

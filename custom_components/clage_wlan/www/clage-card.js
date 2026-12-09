/* CLAGE WLAN – Dashboard-Karte "custom:clage-card"
 * Durchlauferhitzer-Karte in der Formensprache der ezaiot-Thermostate:
 * dicker Ring mit Skala, weißer Knopf, große dünne Ziffern, hell oder dunkel
 * je nach HA-Design. Ringfarbe nach Wunschtemperatur (grün → gelb → orange → rot).
 * Konfiguration (alles auch im grafischen Editor):
 *   type: custom:clage-card
 *   entity: water_heater.badezimmer_durchlauferhitzer_links
 *   name: Dusche                 (optional)
 *   layout: dial                 dial = runder Regler, compact = Schieberegler
 *   theme: auto                  auto = wie HA, light = hell, dark = dunkel
 *   max_temp: 42                 (optional, höchstens Verbrühschutz des Geräts)
 *   show_presets: true           Kurzwahl-Tasten anzeigen
 *   kurzwahl_1..kurzwahl_3: 38   (optional, Standard 35 / 40 / 45 °C)
 *   info: [power, energy_today, water_today]   Werte unter dem Regler
 *   show_auto: true              Automatik Waschbecken/Dusche mit Schwellen-Regler
 */
(() => {
  const VERSION = "2026.12.9";
  const ARC = 270; // Grad
  const START = 135; // Startwinkel (links unten)
  const R = 108, CX = 150, CY = 140, VB_W = 300, VB_H = 292;
  const BTN_Y = 266; // Mitte der −/+ unter den Ring-Enden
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
  // cost = Energie mal Strompreis aus dem Gerät. Auslauf und Durchfluss stehen
  // schon im Regler.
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

  const polar = (deg, r = R) => {
    const rad = (deg * Math.PI) / 180;
    return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
  };
  const arcPath = (fromDeg, toDeg) => {
    const [x1, y1] = polar(fromDeg);
    const [x2, y2] = polar(toDeg);
    const large = toDeg - fromDeg > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2}`;
  };
  // Skalenstriche zwischen Ring und Mitte, jeder fünfte länger
  const ticks = () => {
    let s = "";
    for (let i = 0; i <= 100; i++) {
      const deg = START + (i * ARC) / 100;
      const [x1, y1] = polar(deg, i % 10 ? 85 : 81);
      const [x2, y2] = polar(deg, 90);
      s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    }
    return s;
  };
  const pct = (v, total) => `${((v / total) * 100).toFixed(2)}%`;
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
  const AUTO_STATE_TEXT = {
    idle: "bereit",
    ready: "Dusche erwartet",
    detecting: "erkennt …",
    sink: "Waschbecken",
    shower: "Dusche",
  };

  // höchste erlaubte Temperatur: Verbrühschutz bzw. max_temp des Geräts
  const deviceMax = (st) => {
    if (!st) return 60;
    const at = st.attributes;
    return Number(at.max_temp ?? 60);
  };

  // ------------------------------------------------------------ CSS (hell / dunkel)
  const CSS = `
    :host {
      display:block; font-family: system-ui, -apple-system, sans-serif;
      --bg: linear-gradient(160deg, rgba(252,252,253,0.92), rgba(229,230,233,0.92)); --glass-top: rgba(255,255,255,0.9); --glass-bot: rgba(0,0,0,0.08); --fg:#1f2125; --fg2:#45484f; --fg3:#666a72;
      --track:#e2e4e8; --rim: rgba(0,0,0,0.10); --rim-hi: rgba(255,255,255,0.95); --groove-sh: rgba(0,0,0,0.10); --arc-mix:#fff; --disc:#ffffff; --disc2:#e9ebee; --disc-sh: rgba(0,0,0,0.16); --tick: rgba(30,40,60,0.18);
      --raised: linear-gradient(145deg, #ffffff, #e7e8ea);
      --sh-raised: 4px 4px 10px rgba(0,0,0,0.12), -3px -3px 8px rgba(255,255,255,0.9);
      --sh-pressed: inset 3px 3px 7px rgba(0,0,0,0.15), inset -2px -2px 5px rgba(255,255,255,0.8);
      --tile-bg: rgba(0,0,0,0.04); --tile-sh: inset 1px 1px 3px rgba(0,0,0,0.08);
      --card-sh: 0 10px 24px rgba(0,0,0,0.12); --line: rgba(0,0,0,0.1); --acc:#3b82f6;
      --toggle-bg: rgba(0,0,0,0.12);
    }
    :host([dark]) {
      --bg: linear-gradient(160deg, rgba(52,53,57,0.72), rgba(26,27,30,0.72)); --glass-top: rgba(255,255,255,0.15); --glass-bot: rgba(0,0,0,0.4); --fg:#ffffff; --fg2: rgba(255,255,255,0.72); --fg3: rgba(255,255,255,0.45);
      --track:#0f1012; --rim: rgba(255,255,255,0.09); --rim-hi: rgba(0,0,0,0.5); --groove-sh: rgba(0,0,0,0.6); --arc-mix:#000; --disc:#36373c; --disc2:#1e1f22; --disc-sh: rgba(0,0,0,0.6); --tick: rgba(255,255,255,0.16);
      --raised: linear-gradient(145deg, #35363a, #27282b);
      --sh-raised: 4px 4px 10px rgba(0,0,0,0.45), -2px -2px 6px rgba(255,255,255,0.04);
      --sh-pressed: inset 3px 3px 7px rgba(0,0,0,0.6), inset -2px -2px 4px rgba(255,255,255,0.03);
      --tile-bg: rgba(0,0,0,0.18); --tile-sh: inset 1px 1px 3px rgba(0,0,0,0.4);
      --card-sh: 0 10px 24px rgba(0,0,0,0.35); --line: rgba(255,255,255,0.08); --acc:#60a5fa;
      --toggle-bg: rgba(0,0,0,0.45);
    }
    ha-card { background: var(--bg); color: var(--fg); border-radius: 22px; box-shadow: var(--card-sh);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255,255,255,0.05); border-top: 1px solid var(--glass-top); border-bottom: 1px solid var(--glass-bot);
      padding: 14px 16px 16px; user-select:none; -webkit-user-select:none; }
    button { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
    ha-icon { display:flex; }
    .hidden { display:none !important; }

    /* Kopf: Titel in der Mitte, rechts Symbole und Menü-Punkte */
    .head { display:grid; grid-template-columns: 1fr auto 1fr; align-items:center; gap:8px; min-height:32px; }
    .title { grid-column:2; text-align:center; font-weight:600; font-size:1.06rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; cursor:pointer; }
    .hright { grid-column:3; justify-self:end; display:flex; align-items:center; gap:2px; }
    .ib { background:none; border:none; padding:5px; border-radius:50%; cursor:pointer; color: var(--fg3); display:flex; }
    .ib ha-icon { --mdc-icon-size:20px; }
    .ib.on { color: var(--acc); }
    .hdr { display:flex; gap:2px; }
    .head > .icon-box { grid-column:1; justify-self:start; }

    /* Kopf kompakt: Symbol, Titel/Zeile, Soll-Wert */
    .head.c { grid-template-columns: auto 1fr auto auto; }
    .head.c .title { grid-column:auto; text-align:left; }
    .head.c .hright { grid-column:auto; }
    .icon-box { width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; cursor:pointer;
      background: var(--raised); box-shadow: var(--sh-raised); color: var(--fg3); transition: color .3s, box-shadow .3s, border-color .3s;
      border:1.5px solid transparent; box-sizing:border-box; }
    .icon-box ha-icon { --mdc-icon-size:22px; }
    .icon-box.on { color: var(--clage-color); border-color: var(--clage-color);
      box-shadow: var(--sh-pressed), 0 0 8px color-mix(in srgb, var(--clage-color) 60%, transparent); }
    .icon-box.on ha-icon { filter: drop-shadow(0 0 5px var(--clage-color)); }
    .tbox { min-width:0; cursor:pointer; }
    .subtitle { font-size:0.75rem; color: var(--fg2); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .big { text-align:right; }
    .big .v { font-size:1.75rem; font-weight:300; line-height:1; white-space:nowrap; }
    .big .v small { font-size:0.85rem; color: var(--fg2); margin-left:1px; }
    .big .l { font-size:0.68rem; color: var(--fg3); margin-top:3px; }

    /* runder Regler */
    .dial { position:relative; width:100%; max-width:300px; margin:2px auto 0; touch-action:none; container-type: inline-size; }
    .dial svg { width:100%; display:block; overflow:visible; }
    .rim-hi { stroke: var(--rim-hi); } .rim { stroke: var(--rim); } .track { stroke: var(--track); }
    .value-edge { stroke: rgba(0,0,0,0.3); }
    .value { transition: stroke .4s; stroke: color-mix(in srgb, var(--clage-color) 78%, var(--arc-mix)); }
    .value.glow { stroke: var(--clage-color); filter: drop-shadow(0 0 4px color-mix(in srgb, var(--clage-color) 70%, transparent)); }
    .ticks line { stroke: var(--tick); stroke-width:1; }
    .disc-bg { fill: url(#dsc); filter: drop-shadow(0 8px 14px var(--disc-sh)); }
    .knob-o { fill:#fff; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35)); cursor:grab; }
    .disc { position:absolute; left:${pct(CX - 76, VB_W)}; width:${pct(152, VB_W)}; top:${pct(CY - 76, VB_H)}; aspect-ratio:1;
      display:flex; flex-direction:column; align-items:center; justify-content:center; pointer-events:none; }
    .state { display:flex; align-items:center; gap:4px; font-size:4.2cqw; color: var(--fg2); }
    .state ha-icon { --mdc-icon-size:4.6cqw; }
    .state.heat { color: var(--clage-color); font-weight:600; }
    .target { font-size:16cqw; line-height:1; font-weight:300; margin:1.2cqw 0 1.8cqw; position:relative; }
    .target sup { font-size:5cqw; vertical-align: top; position:relative; top:1cqw; margin-left:1px; color: var(--fg2); }
    .sub { display:flex; flex-direction:column; align-items:center; gap:1.2cqw; font-size:4.2cqw; color: var(--fg2); }
    .sub span { display:flex; align-items:center; gap:1.6cqw; }
    .sub ha-icon { --mdc-icon-size:4.8cqw; }
    .rb { position:absolute; width:15.3%; aspect-ratio:1; border-radius:50%; border:none; padding:0; cursor:pointer; display:flex; align-items:center; justify-content:center;
      background: var(--raised); box-shadow: var(--sh-raised); color: var(--fg); top:${pct(BTN_Y, VB_H)}; transform: translate(-50%, -50%); }
    .rb ha-icon { --mdc-icon-size:7cqw; }
    .rb:active { box-shadow: var(--sh-pressed); }
    .rb.minus { left:${pct(CX - 80, VB_W)}; } .rb.plus { left:${pct(CX + 80, VB_W)}; }
    .rb[disabled], .rb.atmax { opacity:.4; }
    .dial .limit { position:absolute; left:50%; top:${pct(BTN_Y, VB_H)}; transform: translate(-50%, -50%); width:34%;
      flex-direction:column; text-align:center; white-space:normal; gap:1px; }

    /* kompakt */
    .scale { display:flex; justify-content:space-between; gap:8px; font-size:0.7rem; color: var(--fg3); margin-top:10px; }
    .trk-hit { padding:6px 0 14px; cursor:pointer; touch-action:none; }
    .trk { height:14px; border-radius:14px; background: var(--track); position:relative; overflow:hidden; box-shadow: var(--tile-sh); }
    .fill { position:absolute; left:0; top:0; bottom:0; border-radius:14px; transition: width .3s ease-out; }
    .fill.glow { box-shadow: 0 0 8px var(--clage-color); }
    .row { display:flex; gap:8px; align-items:center; }
    .row .presets { flex:1; margin:0; }
    .btn.sq { width:40px; min-width:40px; padding:0; border-radius:50%; }

    .limit { display:flex; align-items:center; justify-content:center; gap:4px; font-size:0.68rem; line-height:13px; color: var(--fg3); transition: color .3s; white-space:nowrap; }
    .limit ha-icon { --mdc-icon-size:14px; }
    .limit.flash { color:#f59e0b; font-weight:600; }

    .presets { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:10px; margin-top:12px; }
    .btn { height:38px; border-radius:12px; border:1.5px solid transparent; display:flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; padding:0 6px;
      background: var(--raised); box-shadow: var(--sh-raised); color: var(--fg2); font-size:0.9rem; font-weight:600; transition: color .2s; }
    .btn ha-icon { --mdc-icon-size:20px; }
    .btn:active, .btn.active { box-shadow: var(--sh-pressed); color: var(--clage-color); }
    .btn.active { border-color: var(--clage-color); background: var(--tile-bg);
      box-shadow: var(--sh-pressed), 0 0 8px color-mix(in srgb, var(--clage-color) 60%, transparent); }
    .btn[disabled] { opacity:.35; cursor:not-allowed; }
    .btn.atmax { opacity:.45; }
    .btn.over { opacity:.4; text-decoration: line-through; }

    .chips { display:flex; justify-content:center; gap:8px; margin-top:12px; }
    .chip { display:flex; align-items:center; gap:6px; cursor:pointer; border-radius:16px; padding:5px 12px; font-size:0.75rem; font-weight:600;
      background:none; border:1px solid var(--line); color: var(--fg3); transition: color .2s, border-color .2s; }
    .chip ha-icon { --mdc-icon-size:16px; }
    .chip.on { color: var(--acc); border-color: var(--acc); background: var(--tile-bg);
      box-shadow: 0 0 8px color-mix(in srgb, var(--acc) 50%, transparent); }

    /* Werte: flach und vertieft, leuchten beim langen Drücken auf */
    .info { display:grid; gap:8px; margin-top:12px; }
    .tile { border-radius:10px; padding:7px 4px; text-align:center; -webkit-touch-callout:none;
      background: var(--tile-bg); box-shadow: var(--tile-sh); border:1px solid transparent;
      font-size:0.68rem; color: var(--fg3); transition: border-color .45s ease, box-shadow .45s ease; }
    .tile b { display:block; font-size:0.88rem; font-weight:600; color: var(--fg); margin-bottom:1px; white-space:nowrap; }
    .tile.hold { border-color: var(--acc); box-shadow: var(--tile-sh), 0 0 10px var(--acc); }

    .auto { margin-top:12px; padding:10px 12px; border-radius:14px; background: var(--raised); box-shadow: var(--sh-raised); border:1px solid transparent; }
    .auto.on { border-color: var(--acc); box-shadow: var(--sh-raised), 0 0 10px color-mix(in srgb, var(--acc) 40%, transparent); }
    .auto-row { display:flex; align-items:center; gap:12px; }
    .ab-icon { width:34px; height:34px; min-width:34px; border-radius:50%; display:flex; align-items:center; justify-content:center;
      color: var(--fg3); background: var(--tile-bg); box-shadow: var(--tile-sh); }
    .ab-icon ha-icon { --mdc-icon-size:18px; }
    .auto.on .ab-icon { color: var(--acc); }
    .ab-text { flex:1; min-width:0; }
    .auto-label { font-weight:700; font-size:0.9rem; }
    .auto-state { font-size:0.75rem; color: var(--fg2); }
    .toggle { width:36px; min-width:36px; height:20px; border-radius:12px; position:relative; cursor:pointer; padding:0; border:none;
      background: var(--toggle-bg); box-shadow: inset 2px 2px 4px rgba(0,0,0,0.3); transition: background .2s; }
    .toggle::after { content:""; position:absolute; top:3px; left:3px; width:14px; height:14px; border-radius:50%;
      background:#fff; transition: transform .2s; box-shadow: 0 1px 3px rgba(0,0,0,0.4); }
    .toggle.on { background: var(--acc); }
    .toggle.on::after { transform: translateX(16px); }
    .auto-thr-row { display:flex; align-items:center; gap:8px; margin-top:8px; font-size:0.8rem; color: var(--fg2); }
    .auto-thr-row ha-slider { flex:1; --md-sys-color-primary: var(--acc); }
    .auto-thr-row > span { white-space:nowrap; }
    .auto-thr-val { min-width:72px; text-align:right; color: var(--fg); }
    .auto-hint { margin-top:2px; font-size:0.72rem; color: var(--fg3); }

    .error { margin-top:10px; padding:6px 10px; border-radius:10px; background: rgba(239,68,68,0.15); color:${C_ERR}; font-size:0.8rem; text-align:center; }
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
      // hell oder dunkel: fest per Karteneinstellung oder wie das HA-Design
      const mode = this._config.theme;
      this.toggleAttribute("dark", mode === "dark" || (mode !== "light" && Boolean(hass.themes && hass.themes.darkMode)));
      if (!this._built) this._build();
      this._update();
      this._refreshToday();
    }

    disconnectedCallback() { clearTimeout(this._timer); }

    _infoKeys() {
      if (Array.isArray(this._config.info)) return this._config.info.filter((k) => INFO_ITEMS[k]);
      if (this._config.show_info === false) return [];
      return DEFAULT_INFO;
    }

    _build() {
      const compact = this._compact();
      const hright = `
        <div class="hright">
          <div class="hdr">
            <button class="ib info-btn" title="Werte"><ha-icon icon="mdi:chart-bar"></ha-icon></button>
            <button class="ib auto-btn" title="Automatik"><ha-icon icon="mdi:auto-mode"></ha-icon></button>
          </div>
          <button class="ib dots" title="Details"><ha-icon icon="mdi:dots-vertical"></ha-icon></button>
        </div>`;
      const dialHtml = `
        <div class="head">
          <div class="icon-box"><ha-icon icon="mdi:water-boiler"></ha-icon></div>
          <div class="title"></div>${hright}
        </div>
        <div class="body">
          <div class="dial">
            <svg viewBox="0 0 ${VB_W} ${VB_H}">
              <defs><radialGradient id="grv" gradientUnits="userSpaceOnUse" cx="${CX}" cy="${CY}" r="${R + 13}">
                <stop offset="${((R - 13) / (R + 13)).toFixed(3)}" style="stop-color:var(--groove-sh)"/>
                <stop offset="0.85" style="stop-color:var(--groove-sh);stop-opacity:0"/>
                <stop offset="0.93" style="stop-color:var(--groove-sh);stop-opacity:0"/>
                <stop offset="1" style="stop-color:var(--groove-sh)"/>
              </radialGradient>
              <radialGradient id="dsc" cx="50%" cy="28%" r="78%">
                <stop offset="0" style="stop-color:var(--disc)"/><stop offset="1" style="stop-color:var(--disc2)"/>
              </radialGradient></defs>
              <path class="rim-hi" d="${arcPath(START, START + ARC)}" fill="none" stroke-width="30" stroke-linecap="round" transform="translate(0 1.2)"/>
              <path class="rim" d="${arcPath(START, START + ARC)}" fill="none" stroke-width="30" stroke-linecap="round"/>
              <path class="track" d="${arcPath(START, START + ARC)}" fill="none" stroke-width="26" stroke-linecap="round"/>
              <path d="${arcPath(START, START + ARC)}" fill="none" stroke="url(#grv)" stroke-width="26" stroke-linecap="round"/>
              <path class="value-edge" fill="none" stroke-width="19" stroke-linecap="round"/>
              <path class="value" fill="none" stroke-width="16" stroke-linecap="round"/>
              <g class="ticks">${ticks()}</g>
              <circle class="disc-bg" cx="${CX}" cy="${CY}" r="76"/>
              <circle class="knob-o" r="13"/>
              <circle class="knob-i" r="6"/>
            </svg>
            <div class="disc">
              <div class="state"></div>
              <div class="target"></div>
              <div class="sub"></div>
            </div>
            <button class="rb minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>
            <div class="limit"></div>
            <button class="rb plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>
          </div>
          <div class="presets"></div>`;
      const compactHtml = `
        <div class="head c">
          <div class="icon-box"><ha-icon icon="mdi:water-boiler"></ha-icon></div>
          <div class="tbox"><div class="title"></div><div class="subtitle"></div></div>
          <div class="big"><div class="v target"></div><div class="l">Soll</div></div>
          ${hright}
        </div>
        <div class="body">
          <div class="scale"><span class="minlbl"></span><span class="limit"></span></div>
          <div class="trk-hit"><div class="trk"><div class="fill"></div></div></div>
          <div class="row">
            <button class="btn sq minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>
            <div class="presets"></div>
            <button class="btn sq plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>
          </div>`;
      this.shadowRoot.innerHTML = `
        <style>${CSS}</style>
        <ha-card>
          ${compact ? compactHtml : dialHtml}
            <div class="chips">
              <button class="chip info-btn"><ha-icon icon="mdi:chart-bar"></ha-icon>Werte</button>
              <button class="chip auto-btn"><ha-icon icon="mdi:auto-mode"></ha-icon>Automatik</button>
            </div>
            <div class="info"></div>
            <div class="auto">
              <div class="auto-row">
                <div class="ab-icon"><ha-icon icon="mdi:auto-mode"></ha-icon></div>
                <div class="ab-text"><div class="auto-label">Automatik</div><div class="auto-state"></div></div>
                <button class="toggle auto-switch" title="Automatik ein/aus"></button>
              </div>
              <div class="auto-thr-row">
                <span>Dusche ab</span>
                <ha-slider class="auto-thr" min="1" max="15" step="0.5" labeled></ha-slider>
                <span class="auto-thr-val"></span>
              </div>
              <div class="auto-hint"></div>
            </div>
            <div class="error hidden"></div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      root.querySelector(".minus").addEventListener("click", () => this._step(-1));
      root.querySelector(".plus").addEventListener("click", () => this._step(1));
      const more = () => this._openMoreInfo(this._config.entity);
      root.querySelectorAll(".dots, .title, .icon-box, .tbox").forEach((el) => el.addEventListener("click", (ev) => {
        if (el.classList.contains("title") && el.closest(".tbox")) return; // Klick zählt schon für .tbox
        ev.stopPropagation();
        more();
      }));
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
      if (compact) this._bindSlider(); else this._bindDial();
      this._built = true;
    }

    // Ziehen am Ring des runden Reglers
    _bindDial() {
      const svg = this.shadowRoot.querySelector("svg");
      const toBox = (ev) => {
        const rect = svg.getBoundingClientRect();
        return [((ev.clientX - rect.left) / rect.width) * VB_W - CX, ((ev.clientY - rect.top) / rect.height) * VB_H - CY];
      };
      const onMove = (ev) => {
        if (!this._dragging) return;
        const [x, y] = toBox(ev);
        let deg = (Math.atan2(y, x) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        let rel = deg - START;
        if (rel < 0) rel += 360;
        if (rel > ARC) rel = rel > ARC + (360 - ARC) / 2 ? 0 : ARC;
        const lim = this._limits();
        this._setLocal(this._round(lim.min + (rel / ARC) * (lim.max - lim.min)), false);
      };
      svg.addEventListener("pointerdown", (ev) => {
        // nur am Ring greifen, nicht in der Mitte
        const [x, y] = toBox(ev);
        const d = Math.hypot(x, y);
        if (d < R - 26 || d > R + 22) return;
        this._dragging = true;
        svg.setPointerCapture(ev.pointerId);
        onMove(ev);
      });
      svg.addEventListener("pointermove", onMove);
      const end = () => { if (this._dragging) { this._dragging = false; this._send(); } };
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
            d.classList.add("hold"); // leuchtet während des Haltens auf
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

    // Knöpfe zum Auf-/Zuklappen: unter der Kurzwahl ("chips") oder im Kopf ("header")
    _renderToggles(hasAuto) {
      const root = this.shadowRoot;
      const hasInfo = this._infoKeys().length > 0;
      const header = this._config.toggle_style === "header";
      root.querySelector(".hdr").style.display = header && (hasInfo || hasAuto) ? "flex" : "none";
      root.querySelector(".chips").style.display = !header && (hasInfo || hasAuto) ? "flex" : "none";
      root.querySelectorAll(".info-btn").forEach((b) => {
        b.style.display = hasInfo ? "" : "none";
        b.classList.toggle("on", this._open.info);
      });
      root.querySelectorAll(".auto-btn").forEach((b) => {
        b.style.display = hasAuto ? "" : "none";
        b.classList.toggle("on", this._open.auto);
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
      box.style.display = show && this._open.auto ? "block" : "none";
      this._renderToggles(Boolean(show));
      if (!show) return;
      const swState = this._hass.states[sw];
      const on = swState && swState.state === "on";
      root.querySelector(".auto-switch").classList.toggle("on", on);
      box.classList.toggle("on", on);
      const detState = det ? this._hass.states[det] : null;
      root.querySelector(".auto-state").textContent = on
        ? (detState && AUTO_STATE_TEXT[detState.state]) || "ein"
        : "aus";
      const thrState = this._hass.states[num_];
      const slider = root.querySelector(".auto-thr");
      if (thrState && !slider.matches(":active") && document.activeElement !== this) {
        slider.value = Number(thrState.state);
        root.querySelector(".auto-thr-val").textContent = `${fmt(thrState.state)} l/min`;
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
      const targetEl = root.querySelector(".target");
      if (!a.st || a.st.state === "unavailable") {
        body.classList.add("unavailable");
        if (compact) root.querySelector(".subtitle").textContent = "Nicht erreichbar";
        else root.querySelector(".state").textContent = "Nicht erreichbar";
        targetEl.innerHTML = "–";
        return;
      }
      body.classList.remove("unavailable");
      if (this._pending !== null && a.target !== undefined && Math.abs(Number(a.target) - this._pending) < 0.05 && !this._dragging) {
        this._pending = null; // Gerät hat den Wert übernommen
      }
      const target = this._pending ?? Number(a.target);
      const heating = a.flowing || a.st.state === "electric";
      const problem = a.error && a.error !== "ok";
      const color = problem ? C_ERR : tempColor(target);
      this.style.setProperty("--clage-color", color);
      const stateIcon = problem ? "mdi:alert-circle-outline" : heating ? "mdi:fire" : "mdi:sleep";
      const stateTxt = problem ? "Störung" : heating ? "Heizt" : "Bereit";

      const frac = isNaN(target) ? 0 : Math.max(0, Math.min(1, (target - lim.min) / (lim.max - lim.min || 1)));
      root.querySelector(".icon-box").classList.toggle("on", Boolean(heating || problem));
      if (compact) {
        root.querySelector(".subtitle").textContent =
          `${stateTxt} · Ist ${fmt(a.current)} °C` + (heating ? ` · ${fmt(a.flow)} l/min` : "");
        targetEl.innerHTML = isNaN(target) ? "–" : `${fmt(target)}<small>°C</small>`;
        // Verlauf über die ganze Skala, die Füllung zeigt davon den Teil bis zum Soll-Wert
        const span = lim.max - lim.min || 1;
        const stops = TEMP_STOPS.map(([t]) => `${tempColor(t)} ${(((t - lim.min) / span) * 100).toFixed(1)}%`).join(", ");
        const fill = root.querySelector(".fill");
        const w = Math.max(4, frac * 100);
        fill.style.width = `${w}%`;
        fill.style.background = problem ? C_ERR : `linear-gradient(90deg, ${stops})`;
        fill.style.backgroundSize = `${(100 / w) * 100}% 100%`;
        fill.classList.toggle("glow", Boolean(heating));
        root.querySelector(".minlbl").textContent = `${fmt(lim.min, 0)} °C`;
      } else {
        const toDeg = START + Math.max(0.001, frac) * ARC;
        const value = root.querySelector(".value");
        value.setAttribute("d", arcPath(START, toDeg));
        root.querySelector(".value-edge").setAttribute("d", arcPath(START, toDeg));
        value.setAttribute("stroke", color);
        value.classList.toggle("glow", Boolean(heating || problem));
        value.classList.toggle("dim", !heating && !problem);
        const [kx, ky] = polar(toDeg);
        ["knob-o", "knob-i"].forEach((c) => {
          const k = root.querySelector("." + c);
          k.setAttribute("cx", kx);
          k.setAttribute("cy", ky);
        });
        root.querySelector(".knob-i").setAttribute("fill", color);
        const stateEl = root.querySelector(".state");
        stateEl.innerHTML = `<ha-icon icon="${stateIcon}"></ha-icon>${stateTxt}`;
        stateEl.classList.toggle("heat", Boolean(heating || problem));
        targetEl.innerHTML = isNaN(target) ? "–" : `${fmt(target)}<sup>°C</sup>`;
        root.querySelector(".sub").innerHTML =
          `<span><ha-icon icon="mdi:thermometer-water"></ha-icon>${fmt(a.current)} °C</span>` +
          `<span><ha-icon icon="mdi:waves-arrow-right"></ha-icon>${fmt(a.flow)} l/min</span>`;
      }

      // Obergrenze: Verbrühschutz des Geräts oder eigene Grenze der Karte
      const scald = num(a.scald);
      const limitEl = root.querySelector(".limit");
      const showLimit = lim.max < 60;
      const maxTxt = fmt(lim.max, lim.max % 1 ? 1 : 0);
      const why = lim.byScald && scald !== null ? "Verbrühschutz" : "Karte";
      limitEl.innerHTML = showLimit
        ? compact
          ? `<ha-icon icon="mdi:shield-alert-outline"></ha-icon><span>max. ${maxTxt} °C (${why})</span>`
          : `<span style="display:flex;align-items:center;gap:3px"><ha-icon icon="mdi:shield-alert-outline"></ha-icon>max. ${maxTxt} °C</span><span>${why}</span>`
        : compact ? `${maxTxt} °C` : "";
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
    show_auto: "Automatik Waschbecken/Dusche anzeigen (Schalter und Dusch-Schwelle)",
    toggle_style: "Werte und Automatik aufklappen über",
    open_info: "Werte anfangs offen",
    open_auto: "Automatik anfangs offen",
  };

  const buildSchema = (hass, config) => {
    const st = hass && config.entity ? hass.states[config.entity] : null;
    const at = st ? st.attributes : {};
    const min = Number(at.min_temp ?? 20);
    const max = deviceMax(st);
    const tempSel = { number: { min, max, step: 0.5, mode: "box", unit_of_measurement: "°C" } };
    return [
      {
        name: "entity",
        required: true,
        selector: { entity: { filter: [{ domain: "water_heater", integration: "clage_wlan" }] } },
      },
      { name: "name", selector: { text: {} } },
      {
        name: "layout",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "dial", label: "Rund (Regler)" },
              { value: "compact", label: "Kompakt (Schieberegler)" },
            ],
          },
        },
      },
      {
        name: "theme",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "auto", label: "Automatisch (wie Home Assistant)" },
              { value: "light", label: "Hell" },
              { value: "dark", label: "Dunkel" },
            ],
          },
        },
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
        name: "toggle_style",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "chips", label: "Knöpfe unter der Kurzwahl" },
              { value: "header", label: "Symbole oben rechts im Kopf" },
            ],
          },
        },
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
      description: "Durchlauferhitzer-Karte im Stil der ezaiot-Thermostate: runder Regler oder kompakt (CLAGE WLAN)",
      preview: true,
    });
  }
  console.info(`%c CLAGE-CARD %c ${VERSION} `, "background:#ff7a00;color:#fff", "background:#333;color:#fff");
})();

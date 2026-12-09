/* CLAGE WLAN – Dashboard-Karte "custom:clage-card"
 * Durchlauferhitzer-Karte im Prism-Look (dunkles Glas, Tasten mit Tiefe).
 * Optik angelehnt an das Prism Dashboard (BangerTech, MIT License).
 * Konfiguration (alles auch im grafischen Editor):
 *   type: custom:clage-card
 *   entity: water_heater.badezimmer_durchlauferhitzer_links
 *   name: Dusche                 (optional)
 *   layout: dial                 dial = runder Regler, compact = Schieberegler
 *   max_temp: 42                 (optional, höchstens Verbrühschutz des Geräts)
 *   show_presets: true           Kurzwahl-Tasten anzeigen
 *   kurzwahl_1..kurzwahl_3: 38   (optional, Standard 35 / 40 / 45 °C)
 *   info: [power, energy_today, water_today]   Werte unter dem Regler
 *   show_auto: true              Automatik Waschbecken/Dusche mit Schwellen-Regler
 */
(() => {
  const VERSION = "2026.12.4";
  const ARC = 270; // Grad
  const START = 135; // Startwinkel (links unten)
  const R = 80, CX = 100, CY = 100, VB_H = 172;
  const LONG_PRESS_MS = 500;
  const C_HEAT = "#fb923c", C_READY = "#60a5fa", C_ERR = "#f87171", C_COLD = "#3b82f6";

  // Werte unter dem Regler. sensor = translation_key des Sensors desselben Geräts;
  // stat = Zeitraum, dessen Zuwachs aus der Langzeitstatistik kommt (day / month);
  // cost = Energie mal Strompreis aus dem Gerät. Auslauf und Durchfluss stehen
  // schon im Regler bzw. im Kopf.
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

  const polar = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return [CX + R * Math.cos(rad), CY + R * Math.sin(rad)];
  };
  const arcPath = (fromDeg, toDeg) => {
    const [x1, y1] = polar(fromDeg);
    const [x2, y2] = polar(toDeg);
    const large = toDeg - fromDeg > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2}`;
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

  // ------------------------------------------------------------ Prism-CSS
  const CSS = `
    :host { display:block; font-family: system-ui, -apple-system, sans-serif; }
    ha-card {
      background: rgba(30,32,36,0.6); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border-radius: 20px; border: 1px solid rgba(255,255,255,0.05);
      border-top: 1px solid rgba(255,255,255,0.15); border-bottom: 1px solid rgba(0,0,0,0.4);
      box-shadow: 0 10px 20px -5px rgba(0,0,0,0.5), 0 2px 4px rgba(0,0,0,0.3);
      padding: 16px; color: #fff; user-select:none; -webkit-user-select:none;
      --raised: linear-gradient(145deg, rgba(35,38,45,1), rgba(28,30,35,1));
      --pressed: linear-gradient(145deg, rgba(25,27,30,1), rgba(30,32,38,1));
      --sh-raised: 4px 4px 10px rgba(0,0,0,0.5), -2px -2px 6px rgba(255,255,255,0.03), inset 0 1px 2px rgba(255,255,255,0.05);
      --sh-pressed: inset 3px 3px 8px rgba(0,0,0,0.7), inset -2px -2px 4px rgba(255,255,255,0.03);
    }
    button { font: inherit; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
    ha-icon { display:flex; }
    .hidden { display:none !important; }

    .header { display:flex; gap:14px; align-items:center; margin-bottom:14px; }
    .icon-box { width:40px; height:40px; min-width:40px; border-radius:50%; cursor:pointer; display:flex; align-items:center; justify-content:center;
      background: var(--raised); color: rgba(255,255,255,0.4); border:1px solid rgba(255,255,255,0.05); box-shadow: var(--sh-raised);
      transition: color .3s, box-shadow .3s, background .3s; }
    .icon-box ha-icon { --mdc-icon-size:22px; }
    .icon-box.on { background: var(--pressed); box-shadow: var(--sh-pressed); color: var(--clage-color); }
    .icon-box.on ha-icon { filter: drop-shadow(0 0 6px var(--clage-color)); }
    .info-head { flex:1; min-width:0; cursor:pointer; }
    .title { font-size:1.125rem; font-weight:700; color: rgba(255,255,255,0.9); line-height:1.15; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .subtitle { font-size:0.75rem; font-weight:500; color: rgba(255,255,255,0.6); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .big { text-align:right; }
    .big .v { font-size:1.7rem; font-weight:600; line-height:1; white-space:nowrap; }
    .big .v small { font-size:0.85rem; color: rgba(255,255,255,0.55); font-weight:500; margin-left:1px; }
    .big .l { font-size:0.68rem; color: rgba(255,255,255,0.45); margin-top:3px; }
    .hdr { display:flex; gap:6px; }
    .mini { width:30px; height:30px; border-radius:50%; display:flex; align-items:center; justify-content:center; cursor:pointer; padding:0;
      color: rgba(255,255,255,0.45); background: var(--raised); border:1px solid rgba(255,255,255,0.05);
      box-shadow: 3px 3px 8px rgba(0,0,0,0.45), -1px -1px 4px rgba(255,255,255,0.03); transition: color .2s; }
    .mini ha-icon { --mdc-icon-size:18px; }
    .mini.on { color:#60a5fa; box-shadow: var(--sh-pressed); background: var(--pressed); }
    .mini.on ha-icon { filter: drop-shadow(0 0 5px rgba(96,165,250,0.6)); }

    .btn { height:40px; border-radius:12px; display:flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; padding:0 6px;
      background: var(--raised); border:1px solid rgba(255,255,255,0.05); box-shadow: var(--sh-raised);
      color: rgba(255,255,255,0.65); font-size:0.9rem; font-weight:600; transition: color .2s, background .2s; }
    .btn ha-icon { --mdc-icon-size:20px; }
    @media (hover: hover) { .btn:hover:not(.active):not([disabled]) { color: var(--clage-color); } }
    .btn:active, .btn.active { background: var(--pressed); box-shadow: var(--sh-pressed); color: var(--clage-color); border-top:1px solid rgba(0,0,0,0.4); }
    .btn.active { text-shadow: 0 0 8px var(--clage-color); }
    .btn[disabled] { opacity:.35; cursor:not-allowed; }
    .btn.atmax { opacity:.45; }
    .btn.over { opacity:.4; text-decoration: line-through; }
    .btn.sq { width:40px; min-width:40px; padding:0; }

    /* runder Regler */
    .dial { position:relative; width:100%; max-width:300px; margin:0 auto; touch-action:none; container-type: inline-size; }
    .dial svg { width:100%; display:block; overflow:visible; }
    .track { stroke: rgba(10,11,13,0.9); }
    .value { transition: stroke .3s; filter: drop-shadow(0 0 5px var(--clage-color)); }
    .knob { cursor:grab; fill:#e5e7eb; stroke: rgba(0,0,0,0.45); stroke-width:2; filter: drop-shadow(0 1px 3px rgba(0,0,0,.7)); }
    .disc { position:absolute; left:20%; width:60%; top:${((CY - 60) / VB_H) * 100}%; aspect-ratio:1; border-radius:50%;
      background: linear-gradient(145deg, rgba(26,28,32,1), rgba(34,37,43,1));
      box-shadow: inset 4px 4px 10px rgba(0,0,0,0.6), inset -2px -2px 6px rgba(255,255,255,0.03);
      display:flex; flex-direction:column; align-items:center; justify-content:center; pointer-events:none; }
    .state { font-size:4.4cqw; color: var(--clage-color); font-weight:600; }
    .target { font-size:15cqw; line-height:1; font-weight:600; margin:1cqw 0; }
    .target sup { font-size:5.5cqw; vertical-align: top; position:relative; top:1.6cqw; margin-left:1px; color: rgba(255,255,255,0.6); font-weight:500; }
    .target small { font-size:7cqw; }
    .sub { font-size:4.4cqw; color: rgba(255,255,255,0.6); }
    .ctl { display:flex; align-items:center; gap:10px; margin-top:-6px; }
    .ctl .limit { flex:1; justify-content:center; }

    /* kompakt */
    .scale { display:flex; justify-content:space-between; gap:8px; font-size:0.7rem; color: rgba(255,255,255,0.4); }
    .trk-hit { padding:6px 0 14px; cursor:pointer; touch-action:none; }
    .trk { height:12px; border-radius:12px; background: rgba(20,20,20,0.8); position:relative; overflow:hidden;
      box-shadow: inset 2px 2px 5px rgba(0,0,0,0.8), inset -1px -1px 2px rgba(255,255,255,0.1);
      border-bottom:1px solid rgba(255,255,255,0.05); border-top:1px solid rgba(0,0,0,0.4); }
    .fill { position:absolute; left:0; top:0; bottom:0; border-radius:12px; transition: width .3s ease-out; }
    .row { display:flex; gap:8px; align-items:center; }
    .row .presets { flex:1; margin:0; }

    .limit { display:flex; align-items:center; gap:4px; font-size:0.7rem; line-height:14px; color: rgba(255,255,255,0.45); transition: color .3s; white-space:nowrap; }
    .limit ha-icon { --mdc-icon-size:14px; }
    .limit.flash { color:#fbbf24; font-weight:600; }
    .presets { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:10px; margin-top:14px; }

    .chips { display:flex; justify-content:center; gap:8px; margin-top:12px; }
    .chip { display:flex; align-items:center; gap:6px; cursor:pointer; border-radius:16px; padding:5px 12px; font-size:0.75rem; font-weight:600;
      background:none; border:1px solid rgba(255,255,255,0.08); color: rgba(255,255,255,0.5); transition: color .2s, border-color .2s; }
    .chip ha-icon { --mdc-icon-size:16px; }
    .chip.on { color:#60a5fa; border-color: rgba(96,165,250,0.35); }

    /* Werte: flach und vertieft, leuchten beim langen Drücken auf */
    .info { display:grid; gap:8px; margin-top:12px; }
    .tile { border-radius:10px; padding:7px 4px; text-align:center; cursor:default; -webkit-touch-callout:none;
      background: rgba(0,0,0,0.18); box-shadow: inset 1px 1px 3px rgba(0,0,0,0.45); border:1px solid transparent;
      font-size:0.68rem; color: rgba(255,255,255,0.45); transition: border-color .45s ease, box-shadow .45s ease; }
    .tile b { display:block; font-size:0.88rem; font-weight:600; color: rgba(255,255,255,0.85); margin-bottom:1px; white-space:nowrap; }
    .tile.hold { border-color: rgba(96,165,250,0.6); box-shadow: inset 1px 1px 3px rgba(0,0,0,0.45), 0 0 10px rgba(96,165,250,0.35); }

    .auto { margin-top:12px; padding:10px 12px; border-radius:14px; background: var(--raised); border:1px solid rgba(255,255,255,0.06);
      box-shadow: 4px 4px 10px rgba(0,0,0,0.45), -2px -2px 6px rgba(255,255,255,0.03); }
    .auto.on { border-color: rgba(96,165,250,0.4); }
    .auto-row { display:flex; align-items:center; gap:12px; }
    .ab-icon { width:34px; height:34px; min-width:34px; border-radius:50%; display:flex; align-items:center; justify-content:center;
      color: rgba(255,255,255,0.4); background: rgba(20,20,20,0.7); box-shadow: inset 2px 2px 5px rgba(0,0,0,0.6); }
    .ab-icon ha-icon { --mdc-icon-size:18px; }
    .auto.on .ab-icon { color:#60a5fa; }
    .auto.on .ab-icon ha-icon { filter: drop-shadow(0 0 5px rgba(96,165,250,0.6)); }
    .ab-text { flex:1; min-width:0; }
    .auto-label { font-weight:700; font-size:0.9rem; color: rgba(255,255,255,0.9); }
    .auto-state { font-size:0.75rem; color: rgba(255,255,255,0.55); }
    .toggle { width:36px; min-width:36px; height:20px; border-radius:12px; position:relative; cursor:pointer; padding:0; border:none;
      background: rgba(20,20,20,0.9); box-shadow: inset 2px 2px 4px rgba(0,0,0,0.8), inset -1px -1px 2px rgba(255,255,255,0.08); transition: background .2s; }
    .toggle::after { content:""; position:absolute; top:3px; left:3px; width:14px; height:14px; border-radius:50%;
      background: rgba(255,255,255,0.55); transition: transform .2s, background .2s; box-shadow: 0 1px 3px rgba(0,0,0,0.5); }
    .toggle.on { background: rgba(59,130,246,0.35); }
    .toggle.on::after { transform: translateX(16px); background:#60a5fa; box-shadow: 0 0 6px rgba(96,165,250,0.7); }
    .auto-thr-row { display:flex; align-items:center; gap:8px; margin-top:8px; font-size:0.8rem; color: rgba(255,255,255,0.6); }
    .auto-thr-row ha-slider { flex:1; --md-sys-color-primary:#60a5fa; --md-sys-color-on-primary:#fff; --md-sys-color-outline-variant: rgba(255,255,255,0.15); }
    .auto-thr-row > span { white-space:nowrap; }
    .auto-thr-val { min-width:72px; text-align:right; color: rgba(255,255,255,0.9); }
    .auto-hint { margin-top:2px; font-size:0.72rem; color: rgba(255,255,255,0.45); }

    .error { margin-top:10px; padding:6px 10px; border-radius:10px; background: rgba(248,113,113,0.15); color:#fca5a5; font-size:0.8rem; text-align:center; }
    .unavailable { opacity:.45; pointer-events:none; }

    @media (max-width: 768px) {
      ha-card { padding:12px; border-radius:16px; }
      .btn { height:36px; border-radius:10px; } .btn.sq { width:36px; min-width:36px; }
      .trk { height:10px; }
    }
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
      const minus = `<button class="btn sq minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>`;
      const plus = `<button class="btn sq plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>`;
      const dialHtml = `
        <div class="dial">
          <svg viewBox="0 0 200 ${VB_H}">
            <defs><linearGradient id="clg" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="180" y2="0">
              <stop offset="0" stop-color="${C_COLD}"/><stop class="stop2" offset="1" stop-color="${C_HEAT}"/>
            </linearGradient></defs>
            <path class="track" d="${arcPath(START, START + ARC)}" fill="none" stroke-width="14" stroke-linecap="round"/>
            <path class="value" fill="none" stroke="url(#clg)" stroke-width="10" stroke-linecap="round"/>
            <circle class="knob" r="8"/>
          </svg>
          <div class="disc">
            <div class="state"></div>
            <div class="target"></div>
            <div class="sub"></div>
          </div>
        </div>
        <div class="ctl">${minus}<div class="limit"></div>${plus}</div>
        <div class="presets"></div>`;
      const compactHtml = `
        <div class="scale"><span class="minlbl"></span><span class="limit"></span></div>
        <div class="trk-hit"><div class="trk"><div class="fill"></div></div></div>
        <div class="row">${minus}<div class="presets"></div>${plus}</div>`;
      this.shadowRoot.innerHTML = `
        <style>${CSS}</style>
        <ha-card>
          <div class="header">
            <div class="icon-box"><ha-icon icon="mdi:water-boiler"></ha-icon></div>
            <div class="info-head"><div class="title"></div><div class="subtitle"></div></div>
            ${compact ? `<div class="big"><div class="v target"></div><div class="l">Soll</div></div>` : ""}
            <div class="hdr">
              <button class="mini info-btn" title="Werte"><ha-icon icon="mdi:chart-bar"></ha-icon></button>
              <button class="mini auto-btn" title="Automatik"><ha-icon icon="mdi:auto-mode"></ha-icon></button>
            </div>
          </div>
          <div class="body">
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
      root.querySelector(".icon-box").addEventListener("click", more);
      root.querySelector(".info-head").addEventListener("click", more);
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
        return [((ev.clientX - rect.left) / rect.width) * 200 - CX, ((ev.clientY - rect.top) / rect.height) * VB_H - CY];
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
        if (d < R - 24 || d > R + 18) return;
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
        root.querySelector(".subtitle").textContent = "Nicht erreichbar";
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
      const color = problem ? C_ERR : heating ? C_HEAT : C_READY;
      this.style.setProperty("--clage-color", color);
      root.querySelector(".icon-box").classList.toggle("on", Boolean(heating || problem));
      const stateTxt = problem ? "Störung" : heating ? "Heizt" : "Bereit";

      const frac = isNaN(target) ? 0 : Math.max(0, Math.min(1, (target - lim.min) / (lim.max - lim.min || 1)));
      const flowTxt = `${fmt(a.flow)} l/min`;
      if (compact) {
        root.querySelector(".subtitle").textContent =
          `${stateTxt} · Ist ${fmt(a.current)} °C` + (heating ? ` · ${flowTxt}` : "");
        targetEl.innerHTML = isNaN(target) ? "–" : `${fmt(target)}<small>°C</small>`;
        const fill = root.querySelector(".fill");
        fill.style.width = `${Math.max(4, frac * 100)}%`;
        fill.style.background = `linear-gradient(90deg, ${C_COLD}, ${color})`;
        fill.style.boxShadow = `2px 0 6px ${color}66`;
        root.querySelector(".minlbl").textContent = `${fmt(lim.min, 0)} °C`;
      } else {
        root.querySelector(".subtitle").textContent =
          heating ? `${flowTxt} · ${fmt(a.power)} kW` : `Zulauf ${fmt(a.inlet)} °C`;
        const toDeg = START + Math.max(0.001, frac) * ARC;
        root.querySelector(".value").setAttribute("d", arcPath(START, toDeg));
        root.querySelector(".stop2").setAttribute("stop-color", color);
        const [kx, ky] = polar(toDeg);
        const knob = root.querySelector(".knob");
        knob.setAttribute("cx", kx);
        knob.setAttribute("cy", ky);
        root.querySelector(".state").textContent = stateTxt;
        const whole = isNaN(target) ? "–" : Math.trunc(target);
        const dec = isNaN(target) ? "" : `<small>,${Math.round((target % 1) * 10)}</small>`;
        targetEl.innerHTML = `${whole}${dec}<sup>°C</sup>`;
        root.querySelector(".sub").textContent = `Ist ${fmt(a.current)} °C`;
      }

      // Obergrenze: Verbrühschutz des Geräts oder eigene Grenze der Karte
      const scald = num(a.scald);
      const limitEl = root.querySelector(".limit");
      const showLimit = lim.max < 60;
      const maxTxt = fmt(lim.max, lim.max % 1 ? 1 : 0);
      limitEl.innerHTML = showLimit
        ? `<ha-icon icon="mdi:shield-alert-outline"></ha-icon><span>max. ${maxTxt} °C` +
          (lim.byScald && scald !== null ? " (Verbrühschutz)" : " (Karte)") + "</span>"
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
      const cfg = { show_presets: true, layout: "dial", ...config };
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
      description: "Durchlauferhitzer-Karte im Prism-Look: runder Regler oder kompakt (CLAGE WLAN)",
      preview: true,
    });
  }
  console.info(`%c CLAGE-CARD %c ${VERSION} `, "background:#ff7a00;color:#fff", "background:#333;color:#fff");
})();

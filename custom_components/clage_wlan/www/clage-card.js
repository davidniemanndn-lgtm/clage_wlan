/* CLAGE WLAN – Dashboard-Karte "custom:clage-card"
 * Runder Regler wie die Thermostat-Karte für einen CLAGE-Durchlauferhitzer.
 * Konfiguration (alles auch im grafischen Editor):
 *   type: custom:clage-card
 *   entity: water_heater.badezimmer_durchlauferhitzer_links
 *   name: Dusche                 (optional)
 *   max_temp: 42                 (optional, höchstens Verbrühschutz des Geräts)
 *   show_presets: true           Kurzwahl-Tasten anzeigen
 *   kurzwahl_1..kurzwahl_4: 38   (optional, sonst Werte vom Gerät)
 *   info: [power, energy_today, water_today]   Werte unter dem Regler
 */
(() => {
  const VERSION = "2026.12.0";
  const ARC = 270; // Grad
  const START = 135; // Startwinkel (links unten)
  const R = 80, CX = 100, CY = 100;
  const LONG_PRESS_MS = 500;

  // Werte unter dem Regler: key -> Beschriftung, Sensor (translation_key) und Wert
  const INFO_ITEMS = {
    power: { label: "Leistung", sensor: "power" },
    energy_today: { label: "Energie heute", sensor: "energy_total" },
    water_today: { label: "Wasser heute", sensor: "water_total" },
    inlet: { label: "Zulauf", sensor: "inlet_temperature" },
  };
  // Auslauf und Durchfluss stehen schon in der Mitte des Reglers
  const DEFAULT_INFO = ["power", "energy_today", "water_today"];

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

  // Sensor-Entität desselben Geräts über den translation_key finden
  const findSensor = (hass, waterHeater, key) => {
    const ents = hass.entities || {};
    const dev = ents[waterHeater] && ents[waterHeater].device_id;
    if (dev) {
      const hit = Object.values(ents).find(
        (e) => e.device_id === dev && e.translation_key === key && e.entity_id.startsWith("sensor.")
      );
      if (hit) return hit.entity_id;
    }
    return null;
  };

  // höchste erlaubte Temperatur: Verbrühschutz bzw. max_temp des Geräts
  const deviceMax = (st) => {
    if (!st) return 60;
    const at = st.attributes;
    return Number(at.max_temp ?? 60);
  };

  class ClageCard extends HTMLElement {
    setConfig(config) {
      if (!config || !config.entity) throw new Error("Bitte eine Entität angeben (water_heater.…)");
      this._config = config;
      this._pending = null;
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
      this._built = false;
      this._today = {};
      this._todayAt = 0;
    }

    static getStubConfig(hass) {
      const ent = Object.keys(hass.states).find(
        (e) => e.startsWith("water_heater.") && hass.states[e].attributes.presets !== undefined
      );
      return { entity: ent || "water_heater.durchlauferhitzer", show_presets: true, info: DEFAULT_INFO };
    }

    // grafischer Editor (Kartenkonfiguration in der Oberfläche)
    static getConfigElement() { return document.createElement("clage-card-editor"); }

    getCardSize() { return 9; }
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
      this.shadowRoot.innerHTML = `
        <style>
          :host { display:block; }
          ha-card { padding: 12px 16px 16px; }
          .title { text-align:center; font-weight:500; font-size:16px; margin: 4px 0 4px; }
          .dial { position:relative; width:100%; max-width:320px; margin: 0 auto; touch-action:none; user-select:none; }
          svg { width:100%; display:block; }
          .track { stroke: var(--disabled-color, #555); opacity:.35; }
          .value { transition: stroke .3s; }
          .knob { cursor:grab; }
          .center { position:absolute; left:0; right:0; top:16%; bottom:22%; display:flex; flex-direction:column; align-items:center; justify-content:center; pointer-events:none; }
          .state { font-size:15px; color: var(--secondary-text-color); margin-bottom: 4px; }
          .target { font-size:58px; line-height:1; font-weight:400; }
          .target sup { font-size:20px; vertical-align: top; position:relative; top:8px; margin-left:2px; }
          .target small { font-size:22px; }
          .sub { margin-top:10px; font-size:16px; color: var(--secondary-text-color); display:flex; flex-direction:column; align-items:flex-start; gap:8px; }
          .sub span { display:flex; align-items:center; gap:8px; line-height:20px; }
          .sub ha-icon { --mdc-icon-size:20px; display:flex; }
          .buttons { position:absolute; left:0; right:0; top:79%; display:flex; justify-content:center; gap:24px; z-index:1; }
          .round { width:44px; height:44px; border-radius:50%; border:1px solid var(--divider-color, #666);
                   background: transparent; color: var(--primary-text-color); display:flex; align-items:center; justify-content:center; cursor:pointer; padding:0; }
          .round:active { background: var(--secondary-background-color); }
          .round[disabled], .round.atmax { opacity:.35; cursor:not-allowed; }
          .limit { display:flex; align-items:center; justify-content:center; gap:4px; font-size:12px; line-height:14px; color: var(--secondary-text-color); margin-top:4px; transition: color .3s; }
          .limit ha-icon { --mdc-icon-size:14px; display:flex; }
          .limit.flash { color: var(--warning-color, #ffa600); font-weight:500; }
          .presets { display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-top:14px; }
          .preset { border:none; border-radius:10px; padding:8px 4px; cursor:pointer; font: inherit; font-size:14px;
                    background: var(--secondary-background-color, rgba(255,255,255,.06)); color: var(--primary-text-color); }
          .preset.active { background: var(--clage-color); color:#fff; }
          .preset .n { display:block; font-size:11px; opacity:.7; }
          .preset.over { opacity:.45; cursor:not-allowed; text-decoration: line-through; }
          .preset.over .n { text-decoration:none; }
          .info { display:grid; gap:8px; margin-top:12px; text-align:center; font-size:12px; color: var(--secondary-text-color); }
          .info > div { padding:6px 2px; border-radius:10px; cursor:pointer; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
          .info > div:active { background: var(--secondary-background-color); }
          .info b { display:block; font-size:15px; font-weight:500; color: var(--primary-text-color); }
          .error { margin-top:10px; padding:6px 10px; border-radius:8px; background: var(--error-color, #db4437); color:#fff; font-size:13px; text-align:center; display:none; }
          .unavailable { opacity:.5; pointer-events:none; }
        </style>
        <ha-card>
          <div class="title"></div>
          <div class="body">
            <div class="dial">
              <svg viewBox="0 0 200 180">
                <path class="track" d="${arcPath(START, START + ARC)}" fill="none" stroke-width="12" stroke-linecap="round"/>
                <path class="value" fill="none" stroke-width="12" stroke-linecap="round"/>
                <circle class="knob" r="8" fill="#fff" stroke-width="4"/>
              </svg>
              <div class="center">
                <div class="state"></div>
                <div class="target"></div>
                <div class="sub"></div>
              </div>
              <div class="buttons">
                <button class="round minus" title="Kälter"><ha-icon icon="mdi:minus"></ha-icon></button>
                <button class="round plus" title="Wärmer"><ha-icon icon="mdi:plus"></ha-icon></button>
              </div>
            </div>
            <div class="limit"></div>
            <div class="presets"></div>
            <div class="info"></div>
            <div class="error"></div>
          </div>
        </ha-card>`;
      const root = this.shadowRoot;
      root.querySelector(".minus").addEventListener("click", () => this._step(-1));
      root.querySelector(".plus").addEventListener("click", () => this._step(1));
      const svg = root.querySelector("svg");
      const toBox = (ev) => {
        const rect = svg.getBoundingClientRect();
        return [((ev.clientX - rect.left) / rect.width) * 200 - CX, ((ev.clientY - rect.top) / rect.height) * 180 - CY];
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
        const value = lim.min + (rel / ARC) * (lim.max - lim.min);
        this._setLocal(this._round(value), false);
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
      this._built = true;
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
      const a = this._attrs();
      return [0, 1, 2, 3].map((i) => {
        const own = num(this._config[`kurzwahl_${i + 1}`]);
        return own !== null ? own : num(a.presets[i]);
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

    // Tageswerte (Energie / Wasser heute) aus der Langzeitstatistik
    async _refreshToday() {
      const keys = this._infoKeys().filter((k) => k === "energy_today" || k === "water_today");
      if (!keys.length || this._loadingToday || Date.now() - this._todayAt < 120000) return;
      this._loadingToday = true;
      this._todayAt = Date.now();
      try {
        for (const k of keys) {
          const eid = findSensor(this._hass, this._config.entity, INFO_ITEMS[k].sensor);
          if (!eid) continue;
          const res = await this._hass.callWS({
            type: "recorder/statistic_during_period",
            statistic_id: eid,
            calendar: { period: "day" },
            types: ["change"],
          });
          this._today[k] = res && res.change !== undefined ? res.change : null;
        }
      } catch (e) {
        // Statistik noch nicht vorhanden – Anzeige bleibt "–"
      }
      this._loadingToday = false;
      this._update();
    }

    _openMoreInfo(entityId) {
      if (!entityId) return;
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
    }

    _infoValue(k, a) {
      switch (k) {
        case "power": return `${fmt(a.power, 1)} kW`;
        case "energy_today": return `${fmt(this._today.energy_today, 2)} kWh`;
        case "water_today": return `${fmt(this._today.water_today, 0)} l`;
        case "inlet": return `${fmt(a.inlet)} °C`;
      }
      return "–";
    }

    _renderInfo(a) {
      const el = this.shadowRoot.querySelector(".info");
      const keys = this._infoKeys();
      el.style.display = keys.length ? "grid" : "none";
      el.style.gridTemplateColumns = `repeat(${Math.min(keys.length, 3) || 1}, 1fr)`;
      const sig = keys.join(",");
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.innerHTML = "";
        keys.forEach((k) => {
          const d = document.createElement("div");
          d.dataset.key = k;
          d.title = "Lange drücken für den Verlauf";
          d.innerHTML = `<b></b>${INFO_ITEMS[k].label}`;
          let timer = null;
          const cancel = () => { clearTimeout(timer); timer = null; };
          d.addEventListener("pointerdown", () => {
            cancel();
            timer = setTimeout(() => {
              timer = null;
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

    _update() {
      if (!this._built || !this._hass) return;
      const root = this.shadowRoot;
      const a = this._attrs();
      const lim = this._limits();
      const name = this._config.name || (a.st && a.st.attributes.friendly_name) || this._config.entity;
      root.querySelector(".title").textContent = name;
      const body = root.querySelector(".body");
      if (!a.st || a.st.state === "unavailable") {
        body.classList.add("unavailable");
        root.querySelector(".state").textContent = "Nicht erreichbar";
        root.querySelector(".target").innerHTML = "–";
        return;
      }
      body.classList.remove("unavailable");
      if (this._pending !== null && a.target !== undefined && Math.abs(Number(a.target) - this._pending) < 0.05 && !this._dragging) {
        this._pending = null; // Gerät hat den Wert übernommen
      }
      const target = this._pending ?? Number(a.target);
      const heating = a.flowing || a.st.state === "electric";
      const problem = a.error && a.error !== "ok";
      const color = problem ? "var(--error-color, #db4437)" : heating ? "#ff7a00" : "var(--state-water_heater-eco-color, #2b9af9)";
      this.style.setProperty("--clage-color", color);

      const frac = isNaN(target) ? 0 : (target - lim.min) / (lim.max - lim.min || 1);
      const toDeg = START + Math.max(0.001, Math.min(1, frac)) * ARC;
      const valuePath = root.querySelector(".value");
      valuePath.setAttribute("d", arcPath(START, toDeg));
      valuePath.setAttribute("stroke", color);
      const [kx, ky] = polar(toDeg);
      const knob = root.querySelector(".knob");
      knob.setAttribute("cx", kx);
      knob.setAttribute("cy", ky);
      knob.setAttribute("stroke", color);

      root.querySelector(".state").textContent = problem ? "Störung" : heating ? "Heizt" : "Bereit";
      const whole = isNaN(target) ? "–" : Math.trunc(target);
      const dec = isNaN(target) ? "" : `<small>,${Math.round((target % 1) * 10)}</small>`;
      root.querySelector(".target").innerHTML = `${whole}<sup>°C</sup>${dec}`;
      root.querySelector(".sub").innerHTML =
        `<span><ha-icon icon="mdi:thermometer-water"></ha-icon>${fmt(a.current)} °C</span>` +
        `<span><ha-icon icon="mdi:waves-arrow-right"></ha-icon>${fmt(a.flow)} l/min</span>`;

      // Obergrenze: Verbrühschutz des Geräts oder eigene Grenze der Karte
      const scald = num(a.scald);
      const limitEl = root.querySelector(".limit");
      const showLimit = lim.max < 60;
      const maxTxt = fmt(lim.max, lim.max % 1 ? 1 : 0);
      limitEl.innerHTML = showLimit
        ? `<ha-icon icon="mdi:shield-alert-outline"></ha-icon><span>max. ${maxTxt} °C` +
          (lim.byScald && scald !== null ? " (Verbrühschutz)" : " (Karteneinstellung)") + "</span>"
        : "";
      limitEl.style.display = showLimit ? "" : "none";
      // Plus nicht deaktivieren, damit ein Klick den Hinweis aufblinken lässt
      root.querySelector(".plus").classList.toggle("atmax", !isNaN(target) && target >= lim.max - 0.01);
      root.querySelector(".minus").disabled = !isNaN(target) && target <= lim.min + 0.01;

      const presetsEl = root.querySelector(".presets");
      presetsEl.style.display = this._config.show_presets === false ? "none" : "";
      const presets = this._presets();
      const presetKey = JSON.stringify(presets) + target + "|" + lim.max;
      if (presetsEl.dataset.key !== presetKey) {
        presetsEl.dataset.key = presetKey;
        presetsEl.innerHTML = "";
        presets.forEach((p, i) => {
          const b = document.createElement("button");
          const over = p !== null && p > lim.max + 0.01;
          b.className = "preset" + (p !== null && Math.abs(p - target) < 0.05 ? " active" : "") + (over ? " over" : "");
          b.innerHTML = `<span class="n">Kurzwahl ${i + 1}</span>${p === null ? "–" : fmt(p) + " °C"}`;
          b.title = over ? `Über der Obergrenze (max. ${maxTxt} °C) – nicht einstellbar` : "";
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
      const err = root.querySelector(".error");
      err.style.display = problem ? "block" : "none";
      err.textContent = problem ? `Gerät meldet: ${a.error}` : "";
    }
  }

  // ------------------------------------------------------------ Editor
  const LABELS = {
    entity: "Durchlauferhitzer",
    name: "Name (optional)",
    max_temp: "Höchsttemperatur",
    show_presets: "Kurzwahl-Tasten anzeigen",
    kurzwahl_1: "Kurzwahl 1",
    kurzwahl_2: "Kurzwahl 2",
    kurzwahl_3: "Kurzwahl 3",
    kurzwahl_4: "Kurzwahl 4",
    info: "Werte unter dem Regler (lange drücken öffnet den Verlauf)",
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
      { name: "max_temp", selector: { number: { min, max, step: 0.5, mode: "slider", unit_of_measurement: "°C" } } },
      { name: "show_presets", selector: { boolean: {} } },
      {
        type: "grid",
        name: "",
        schema: [1, 2, 3, 4].map((i) => ({ name: `kurzwahl_${i}`, selector: tempSel })),
      },
      {
        name: "info",
        selector: {
          select: {
            multiple: true,
            mode: "list",
            options: Object.entries(INFO_ITEMS).map(([value, v]) => ({ value, label: v.label })),
          },
        },
      },
    ];
  };

  class ClageCardEditor extends HTMLElement {
    setConfig(config) {
      const cfg = { show_presets: true, ...config };
      if (!Array.isArray(cfg.info)) cfg.info = cfg.show_info === false ? [] : [...DEFAULT_INFO];
      cfg.info = cfg.info.filter((k) => INFO_ITEMS[k]);
      delete cfg.show_info;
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
            const st = this._hass.states[this._config.entity];
            const dev = st ? st.attributes.presets || [] : [];
            const v = dev[Number(s.name.slice(-1)) - 1];
            return v != null ? `Leer = Gerät (${String(v).replace(".", ",")} °C)` : "Leer = Wert vom Gerät";
          }
          return undefined;
        };
        this._form.addEventListener("value-changed", (ev) => {
          const config = { ...ev.detail.value };
          for (const k of ["name", "max_temp", "kurzwahl_1", "kurzwahl_2", "kurzwahl_3", "kurzwahl_4"]) {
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
      description: "Runder Regler für CLAGE-Durchlauferhitzer (CLAGE WLAN)",
      preview: true,
    });
  }
  console.info(`%c CLAGE-CARD %c ${VERSION} `, "background:#ff7a00;color:#fff", "background:#333;color:#fff");
})();

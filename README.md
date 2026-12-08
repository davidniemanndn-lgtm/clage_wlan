# CLAGE WLAN DSX for Home Assistant (unofficial)

Custom integration that talks **directly over WLAN** to CLAGE instantaneous water
heaters with a built-in WLAN module (e.g. **CLAGE DSX Touch**). No CLAGE Homeserver,
no cloud: the heater itself offers the "Homeserver" API in your local network.

Includes a dashboard card (`custom:clage-card`) with a round dial in the style of the
Home Assistant thermostat card.

> **Not affiliated with or endorsed by CLAGE GmbH.**
> The integration uses the heater's local API, which is not officially documented.

## Features

Per heater:

| Entity | Notes |
|---|---|
| Water heater | set point (0.5 °C steps), outlet temperature; the maximum follows the scald protection set on the device |
| Outlet / inlet temperature, set point | °C |
| Flow, power | l/min, kW |
| Energy, water, usage time (total) | usable in the Energy dashboard (electricity and water) |
| Number of draw-offs | total |
| Temperature memories 1–4 | sensors and buttons to apply them |
| Beep | switch for the beep of the touch display |
| Scald protection, flow limit, rated power, electricity price in the device, operating hours, running time since last power failure, software version, serial number, device name, heater ID, error | diagnostic |
| Water flowing, connected, problem | binary sensors |

The heater is polled every 10 seconds; settings and totals every 5 minutes.
*Download diagnostics* on the device page returns the raw answers of the heater
(the password is redacted).

## Dashboard card

The card is loaded automatically by the integration, no resource needs to be added.

```yaml
type: custom:clage-card
entity: water_heater.bathroom_heater
name: Shower            # optional
max_temp: 42            # optional, at most the scald protection of the device
show_presets: true      # quick-select buttons
kurzwahl_1: 38          # optional, quick-select temperatures 1-3 (default 35 / 40 / 45 °C)
info: [power, energy_today, water_today, cost_today]   # values below the dial
```

Values available below the dial: power, energy / water / cost / draw-offs / usage today, energy / water / cost this month, energy / water / draw-offs in total, inlet temperature. Costs use the electricity price set in the heater.

Everything can be set in the graphical card editor. A long press on a value below the
dial opens its history. Quick-select buttons above the maximum are shown greyed out.

## Requirements

* CLAGE heater with WLAN module, connected to your network.
* IP address of the heater (best reserve a fixed address in your router),
  the heater ID (shown in the CLAGE Smart Control app) and the API password
  (default `smart`).

## Installation

### HACS (custom repository)

1. Add this repository as a custom repository (type: Integration).
2. Install **CLAGE WLAN DSX (unofficial)** and restart Home Assistant.

### Manual

Copy `custom_components/clage_wlan` into your `config/custom_components` folder and
restart Home Assistant.

## Setup

*Settings → Devices & services → Add integration → CLAGE WLAN DSX* and enter name,
IP address, heater ID and password. If the community integration `clage_homeserver`
is installed, its heaters can be taken over with one click.

## Icon

The repository contains no logo: the CLAGE logo is a trademark of CLAGE GmbH.
Home Assistant shows its default icon. You can add your own icon locally as
`custom_components/clage_wlan/brand/icon.png` (256×256 px) and `icon@2x.png`
(512×512 px).

## Versioning

Versions follow the scheme `YEAR.MONTH.PATCH`, e.g. `2026.12.0`.

## License

[MIT](LICENSE)

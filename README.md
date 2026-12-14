# CLAGE WLAN DSX for Home Assistant (unofficial)

Custom integration that talks **directly over WLAN** to CLAGE instantaneous water
heaters with a built-in WLAN module (e.g. **CLAGE DSX Touch**). No CLAGE Homeserver,
no cloud: the heater itself offers the "Homeserver" API in your local network.

Includes a dashboard card (`custom:clage-card`) in the Prism design of the [EZAIoT Bridge](https://github.com/davidniemanndn-lgtm/ezaiot_bridge) thermostat card (card colour from the HA theme, raised and recessed surfaces, ring with groove and scale), light or dark like the HA theme, with a round dial or a compact slider. The ring colour follows the target temperature (green to red).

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

## Automatic mode: wash basin / shower

Optional, per heater (switch *Automatic wash basin/shower*, off by default):

* Between draw-offs the heater rests at the **wash basin temperature** (default 35 °C).
* When water runs, the flow is judged after 2 seconds. Above the **shower threshold**
  (default 6 l/min) the **shower temperature** (default 40 °C) is set.
* 15 seconds after the water stops the heater goes back to the wash basin temperature.
  After a shower or bath it waits for the **return delay** (default 2 min, 0–15 min):
  turning the shower head off and on again within that time keeps the shower
  temperature without a new detection.
* Temperatures, threshold and return delay are sliders on the device page; they survive restarts.
  The sensor *Automatic detection* shows the result and, as attributes, the kind and
  the highest flow of the last draw-off – handy for choosing the threshold.

Two optional sensors (integration → *Configure*) detect a shower earlier; without them
the flow decides:

* **Shower door contact** – opening the door sets the shower temperature at once; water
  within the next 5 minutes counts as a shower. Opening it within 2 minutes after a
  shower (leaving) is ignored.
* **Presence sensor in the shower** – while presence is reported, the shower temperature
  is kept and every draw-off counts as a shower.

The scald protection of the device always remains the upper limit.

The heater is polled every 10 seconds (every second while water runs or a shower is
expected); settings and totals every 5 minutes.
*Download diagnostics* on the device page returns the raw answers of the heater
(password, address and identifiers are redacted, see *Security*).

## Outage notice

If the heater cannot be reached for longer than the delay, a repair issue appears
under **Settings → Repairs**. It names the heater, the time since when it is
missing and what to check, and it disappears on its own as soon as the heater
answers again.

- Two cases: the WLAN module does not answer, or it answers but the heater
  itself has no radio link.
- On by default, also for existing entries.
- Turn it off or change the delay under **Configure → Notifications**
  (default: 15 minutes).
- For automations, use the **Connected** binary sensor: it stays available and
  turns off during an outage.

## Dashboard card

The card is loaded automatically by the integration, no resource needs to be added.

```yaml
type: custom:clage-card
entity: water_heater.bathroom_heater
name: Shower            # optional
layout: dial            # dial = round dial, compact = slider
theme: auto             # auto = like the HA theme, light, dark
max_temp: 42            # optional, at most the scald protection of the device
show_presets: true      # quick-select buttons
kurzwahl_1: 38          # optional, quick-select temperatures 1-3 (default 35 / 40 / 45 °C)
info: [power, energy_today, water_today, cost_today]   # values below the dial (in this order)
show_auto: true         # automatic mode: switch, shower threshold, return delay, last detection
                        # while water runs the dial shows a faucet (wash basin) or
                        # shower head + bathtub (shower/bath) from the automatic detection
return_display: countdown  # return delay as countdown (countdown) or clock time (time)
toggle_style: chips     # values / automatic open via buttons below the quick-select (chips)
                        # or via icons in the header (header)
open_info: false        # values open at first
open_auto: false        # automatic section open at first
```

Values and automatic section fold away; each browser remembers what was open last.

Values available below the dial: power, energy / water / cost / draw-offs / usage today, energy / water / cost this month, energy / water / draw-offs in total, inlet temperature. Costs use the electricity price set in the heater.

Everything can be set in the graphical card editor. A long press on a value below the
dial opens its history. Quick-select buttons above the maximum are shown greyed out.

## Requirements

* CLAGE heater with WLAN module, connected to your network.
* IP address of the heater (best reserve a fixed address in your router),
  the heater ID (shown in the CLAGE Smart Control app) and the API password
  (default `smart`).

## Installation

### HACS

Search for **CLAGE WLAN DSX** in HACS and install it. Until the integration is listed in the HACS default store, add this repository as a custom repository first (HACS → ⋮ → Custom repositories, type *Integration*).

Install **CLAGE WLAN DSX (unofficial)** and restart Home Assistant.

### Manual

Copy `custom_components/clage_wlan` into your `config/custom_components` folder and
restart Home Assistant.

## Setup

*Settings → Devices & services → Add integration → CLAGE WLAN DSX* and enter name,
IP address, heater ID and password. If the community integration `clage_homeserver`
is installed, its heaters can be taken over with one click.

## Security

The heater only offers HTTPS with a self-signed certificate, which no authority can
verify. The integration therefore pins it: the SHA-256 fingerprint of the certificate
is saved during setup (entries from older versions save it at their next start, no new
setup needed), and the password is only sent over a connection that presents exactly
this certificate.

If the certificate changes (WLAN module replaced or reset, firmware update), Home
Assistant stops polling and asks you to **re-authenticate**. The dialog shows the saved
and the new fingerprint; submit only if you know why it changed. The fingerprint is
trusted on first use, so set the heater up in your own network.

The diagnostics file is redacted (password, address, heater ID, serial number and
similar values). Have a look before you share it.

## Icon

The integration ships its own neutral icon (water drop with WLAN waves). The CLAGE logo is a
trademark of CLAGE GmbH and is not included. You can replace the icon locally with your own:
`custom_components/clage_wlan/brand/icon.png` (256×256 px) and `icon@2x.png`
(512×512 px).

## Versioning

Versions follow the scheme `YEAR.MONTH.PATCH`, e.g. `2026.12.0`.

## License

[MIT](LICENSE)

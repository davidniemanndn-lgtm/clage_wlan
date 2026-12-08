"""Constants for CLAGE WLAN."""

from __future__ import annotations

from datetime import timedelta
from typing import Final

DOMAIN: Final = "clage_wlan"

CONF_HEATER_ID: Final = "heater_id"
CONF_HOMESERVER_ID: Final = "homeserver_id"

DEFAULT_USER: Final = "appuser"
DEFAULT_PASSWORD: Final = "smart"

# Live values (temperature, flow, power) - short interval so a running tap shows up quickly.
STATUS_INTERVAL: Final = timedelta(seconds=10)
# Setup data and consumption totals change rarely.
SLOW_INTERVAL: Final = timedelta(minutes=5)

# The DSX Touch accepts 20..60 °C; the scald protection may lower the maximum.
MIN_TEMP: Final = 20.0
MAX_TEMP: Final = 60.0

# powerMax code -> nominal power in W (from the CLAGE API / clage-homeserver library)
POWER_MAX_W: Final = {0: 0, 120: 18000, 140: 21000, 160: 24000, 180: 27000}
# special flowMax codes
FLOW_MAX_CODES: Final = {0: "off", 253: "eco", 254: "auto"}
ERRORS: Final = {0: "ok"}

URL_BASE: Final = "/clage_wlan_static"
CARD_FILENAME: Final = "clage-card.js"

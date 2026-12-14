"""Constants for CLAGE WLAN."""

from __future__ import annotations

from datetime import timedelta
from typing import Final

DOMAIN: Final = "clage_wlan"

CONF_HEATER_ID: Final = "heater_id"
CONF_HOMESERVER_ID: Final = "homeserver_id"
CONF_FINGERPRINT: Final = "cert_fingerprint"  # SHA-256 of the heater's certificate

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

# Automatic mode "wash basin / shower": while water runs the heater is polled fast,
# a draw-off with a flow above the threshold counts as a shower.
FAST_INTERVAL: Final = timedelta(seconds=1)
AUTO_DETECT_DELAY: Final = 2.0  # s after the start of a draw-off before the flow is judged
AUTO_END_DELAY: Final = 15.0  # s without flow before a draw-off counts as finished
AUTO_HOLD_MAX: Final = 15.0  # min, upper limit of the return delay after a shower
DEFAULT_AUTO_TEMP_LOW: Final = 35.0
DEFAULT_AUTO_TEMP_HIGH: Final = 40.0
DEFAULT_AUTO_THRESHOLD: Final = 6.0  # l/min
DEFAULT_AUTO_HOLD: Final = 2.0  # min the shower temperature is kept after a shower
AUTO_DOOR_ARM_TIME: Final = 300.0  # s after opening the shower door a draw-off counts as shower
AUTO_DOOR_EXIT_IGNORE: Final = 120.0  # s after a shower the door is ignored (leaving)
# options: optional sensors for the automatic mode
CONF_DOOR_ENTITY: Final = "door_entity"
CONF_PRESENCE_ENTITY: Final = "presence_entity"
# options: outage notice (repair issue), on by default; see the shared outage standard
CONF_OUTAGE_ISSUE: Final = "outage_issue"
CONF_OUTAGE_MINUTES: Final = "outage_minutes"
DEFAULT_OUTAGE_MINUTES: Final = 15
SECTION_NOTIFICATIONS: Final = "notifications"

URL_BASE: Final = "/clage_wlan_static"
CARD_FILENAME: Final = "clage-card.js"

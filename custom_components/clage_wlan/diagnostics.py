"""Diagnostics of CLAGE WLAN: raw answers of the heater, without identifying values."""

from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import REDACTED
from homeassistant.const import CONF_HOST, CONF_PASSWORD
from homeassistant.core import HomeAssistant

from .const import CONF_FINGERPRINT, CONF_HEATER_ID, CONF_HOMESERVER_ID
from .coordinator import ClageConfigEntry

# The raw answers are not documented, so keys are matched by what they contain
# rather than by a fixed list: better one value too many redacted.
_EXACT = {"ip", "name", "host", "mac", "user", "key"}
_PARTS = ("serial", "password", "passwd", "ssid", "ipaddr", "macaddr", "token", "fingerprint", "location")


def _sensitive(key: str) -> bool:
    key = key.lower().replace("_", "")
    return key in _EXACT or key.endswith(("id", "name", "mac", "ip")) or any(p in key for p in _PARTS)


def _redact(value: Any, secrets: set[str], key: str = "") -> Any:
    if key and _sensitive(key) and value not in (None, ""):
        return REDACTED
    if isinstance(value, dict):
        return {k: _redact(v, secrets, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact(v, secrets) for v in value]
    # the same identifier under another key or inside a longer text
    if isinstance(value, str) and any(s in value for s in secrets):
        return REDACTED
    if isinstance(value, int) and str(value) in secrets:
        return REDACTED
    return value


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ClageConfigEntry) -> dict[str, Any]:
    coordinator = entry.runtime_data
    raw = coordinator.data.raw if coordinator.data else {}
    secrets = {
        str(entry.data.get(k))
        for k in (CONF_HOST, CONF_PASSWORD, CONF_HEATER_ID, CONF_HOMESERVER_ID, CONF_FINGERPRINT)
    }
    if coordinator.data and coordinator.data.serial_device:
        secrets.add(str(coordinator.data.serial_device))
    secrets = {s for s in secrets if len(s) >= 4 and s != "None"}
    return {
        "entry": _redact(dict(entry.data), secrets),
        "raw": _redact(raw, secrets),
    }

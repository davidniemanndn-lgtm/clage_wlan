"""Diagnostics of CLAGE WLAN: raw answers of the heater."""

from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.const import CONF_PASSWORD
from homeassistant.core import HomeAssistant

from .coordinator import ClageConfigEntry

TO_REDACT = {CONF_PASSWORD, "password"}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ClageConfigEntry) -> dict[str, Any]:
    coordinator = entry.runtime_data
    return {
        "entry": async_redact_data(dict(entry.data), TO_REDACT),
        "raw": coordinator.data.raw if coordinator.data else {},
    }

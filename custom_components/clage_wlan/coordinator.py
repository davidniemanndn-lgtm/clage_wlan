"""Coordinator: fast status polling, slow setup/consumption polling."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import ClageApi, ClageAuthError, ClageCertError, ClageError
from .auto import AutoController
from .const import DOMAIN, ERRORS, FLOW_MAX_CODES, POWER_MAX_W, SLOW_INTERVAL, STATUS_INTERVAL

_LOGGER = logging.getLogger(__name__)


def _tenth(value: Any) -> float | None:
    try:
        return round(float(value) / 10, 1)
    except (TypeError, ValueError):
        return None


@dataclass
class ClageData:
    """Parsed values of one heater."""

    # live
    connected: bool = False
    setpoint: float | None = None
    t_in: float | None = None
    t_out: float | None = None
    flow: float | None = None  # l/min
    power: float | None = None  # kW
    valve_pos: int | None = None
    error_code: int | None = None
    presets: list[float | None] = field(default_factory=lambda: [None] * 4)
    flow_limit: float | None = None  # l/min, None if special mode
    flow_limit_mode: str | None = None  # off / eco / auto / limit
    power_max_kw: float | None = None
    signal: int | None = None
    name: str | None = None  # name stored in the heater
    # setup
    sw_version: str | None = None
    serial_device: str | None = None
    sound: bool | None = None  # beep of the touch display
    standby_h: float | None = None  # running time since the last power failure
    scald_protection: float | None = None
    power_costs: float | None = None  # ct/kWh as configured on the device
    lifetime_h: float | None = None
    # totals
    energy_kwh: float | None = None
    water_l: float | None = None
    usage_min: float | None = None
    taps: int | None = None  # number of draw-offs
    last_slow: datetime | None = None
    # raw answers for diagnostics
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def is_heating(self) -> bool:
        return bool(self.flow and self.flow > 0) or bool(self.power and self.power > 0)

    @property
    def error_text(self) -> str:
        if self.error_code is None:
            return "unknown"
        return ERRORS.get(self.error_code, f"error_{self.error_code}")


type ClageConfigEntry = ConfigEntry[ClageCoordinator]


class ClageCoordinator(DataUpdateCoordinator[ClageData]):
    """Polls one heater."""

    config_entry: ClageConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ClageConfigEntry, api: ClageApi) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=STATUS_INTERVAL)
        self.api = api
        self._data = ClageData()
        self.auto = AutoController(self)

    async def _async_update_data(self) -> ClageData:
        data = self._data
        try:
            top, device = await self.api.async_get_status()
            data.raw["status"] = top
            self._parse_status(data, top, device)
            if data.last_slow is None or dt_util.utcnow() - data.last_slow >= SLOW_INTERVAL:
                try:
                    setup = await self.api.async_get_setup()
                    totals = await self.api.async_get_totals()
                    data.raw["setup"], data.raw["totals"] = setup, totals
                    self._parse_setup(data, setup)
                    self._parse_totals(data, totals)
                    data.last_slow = dt_util.utcnow()
                except ClageError as err:
                    _LOGGER.debug("Setup/consumption not available: %s", err)
        except (ClageAuthError, ClageCertError) as err:
            # both are confirmed by the user in the reauthentication dialog
            raise ConfigEntryAuthFailed(str(err)) from err
        except ClageError as err:
            raise UpdateFailed(str(err)) from err
        await self.auto.async_process(data)
        return data

    @staticmethod
    def _parse_status(data: ClageData, top: dict[str, Any], device: dict[str, Any]) -> None:
        status = device.get("status") or {}
        data.connected = bool(device.get("connected"))
        data.signal = device.get("signal")
        data.name = device.get("name") or data.name
        data.setpoint = _tenth(status.get("setpoint"))
        data.t_in = _tenth(status.get("tIn"))
        data.t_out = _tenth(status.get("tOut"))
        data.flow = _tenth(status.get("flow"))
        data.presets = [_tenth(status.get(f"tP{i}")) for i in range(1, 5)]
        try:
            data.valve_pos = int(status.get("valvePos"))
        except (TypeError, ValueError):
            data.valve_pos = None
        try:
            data.error_code = int(status.get("error", top.get("error", 0)))
        except (TypeError, ValueError):
            data.error_code = None
        raw_flow_max = status.get("flowMax")
        if raw_flow_max in FLOW_MAX_CODES:
            data.flow_limit_mode, data.flow_limit = FLOW_MAX_CODES[raw_flow_max], None
        else:
            data.flow_limit_mode, data.flow_limit = "limit", _tenth(raw_flow_max)
        try:
            power_max_code = int(status.get("powerMax"))
        except (TypeError, ValueError):
            power_max_code = None
        nominal_w = POWER_MAX_W.get(power_max_code) if power_max_code is not None else None
        data.power_max_kw = round(nominal_w / 1000, 1) if nominal_w else None
        try:
            raw_power = float(status.get("power"))
            data.power = round(raw_power * (nominal_w / power_max_code) / 1000, 2) if nominal_w else None
        except (TypeError, ValueError, ZeroDivisionError):
            data.power = None

    @staticmethod
    def _parse_setup(data: ClageData, setup: dict[str, Any]) -> None:
        if not setup:
            return
        data.sw_version = setup.get("swVersion")
        data.serial_device = setup.get("serialDevice")
        data.scald_protection = _tenth(setup.get("scaldProtection"))
        try:
            data.power_costs = float(setup.get("powerCosts"))
        except (TypeError, ValueError):
            data.power_costs = None
        try:
            data.lifetime_h = round(float(setup.get("timerLifetime")) / 3600, 0)
        except (TypeError, ValueError):
            pass
        try:
            data.standby_h = round(float(setup.get("timerStandby")) / 3600, 1)
        except (TypeError, ValueError):
            pass
        try:
            data.taps = int(setup.get("totalTappings"))
        except (TypeError, ValueError):
            pass
        if setup.get("sound") is not None:
            try:
                data.sound = bool(int(setup.get("sound")))
            except (TypeError, ValueError):
                data.sound = None

    @staticmethod
    def _parse_totals(data: ClageData, totals: dict[str, Any]) -> None:
        if not totals:
            return
        try:
            data.energy_kwh = round(float(totals.get("power")) / 1000, 2)
            data.water_l = round(float(totals.get("water")) / 100, 1)
            data.usage_min = round(float(totals.get("length")) / 60, 1)
        except (TypeError, ValueError):
            pass

"""Water heater entity: set point and live state of the instantaneous heater."""

from __future__ import annotations

from typing import Any

from homeassistant.components.water_heater import (
    STATE_ELECTRIC,
    WaterHeaterEntity,
    WaterHeaterEntityFeature,
)
from homeassistant.const import ATTR_TEMPERATURE, STATE_IDLE, UnitOfTemperature
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .api import ClageError
from .const import MAX_TEMP, MIN_TEMP
from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([ClageWaterHeater(entry.runtime_data)])


class ClageWaterHeater(ClageEntity, WaterHeaterEntity):
    """Set point (°C) and outlet temperature."""

    _attr_name = None  # the device name is the entity name
    _attr_translation_key = "heater"
    _attr_native_temperature_unit = UnitOfTemperature.CELSIUS
    _attr_supported_features = WaterHeaterEntityFeature.TARGET_TEMPERATURE
    _attr_target_temperature_step = 0.5
    _attr_precision = 0.1

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "water_heater")

    @property
    def available(self) -> bool:
        return super().available and self.coordinator.data.connected

    @property
    def native_current_temperature(self) -> float | None:
        return self.coordinator.data.t_out

    @property
    def native_target_temperature(self) -> float | None:
        return self.coordinator.data.setpoint

    @property
    def min_temp(self) -> float:
        return MIN_TEMP

    @property
    def max_temp(self) -> float:
        # the scald protection caps the set point on the device itself
        scald = self.coordinator.data.scald_protection
        return min(MAX_TEMP, scald) if scald and scald >= MIN_TEMP else MAX_TEMP

    @property
    def current_operation(self) -> str:
        return STATE_ELECTRIC if self.coordinator.data.is_heating else STATE_IDLE

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        d = self.coordinator.data
        return {
            "inlet_temperature": d.t_in,
            "flow": d.flow,
            "power": d.power,
            "power_max": d.power_max_kw,
            "valve_position": d.valve_pos,
            "presets": d.presets,
            "scald_protection": d.scald_protection,
            "flow_limit": d.flow_limit,
            "flow_limit_mode": d.flow_limit_mode,
            "water_flowing": bool(d.flow and d.flow > 0),
            "error": d.error_text,
            "energy_total": d.energy_kwh,
            "water_total": d.water_l,
        }

    async def async_set_temperature(self, **kwargs: Any) -> None:
        temperature = kwargs.get(ATTR_TEMPERATURE)
        if temperature is None:
            return
        temperature = max(self.min_temp, min(self.max_temp, float(temperature)))
        try:
            await self.coordinator.api.async_set_setpoint(temperature)
        except ClageError as err:
            raise HomeAssistantError(f"Temperatur konnte nicht gesetzt werden: {err}") from err
        self.coordinator.data.setpoint = temperature
        self.async_write_ha_state()
        await self.coordinator.async_request_refresh()

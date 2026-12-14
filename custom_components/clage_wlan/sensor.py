"""Sensors of CLAGE WLAN."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import (
    PERCENTAGE,
    EntityCategory,
    UnitOfEnergy,
    UnitOfPower,
    UnitOfTemperature,
    UnitOfTime,
    UnitOfVolume,
    UnitOfVolumeFlowRate,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .auto import STATES as AUTO_STATES
from .coordinator import ClageConfigEntry, ClageCoordinator, ClageData
from .entity import ClageEntity

DIAG = EntityCategory.DIAGNOSTIC


@dataclass(frozen=True, kw_only=True)
class ClageSensorDescription(SensorEntityDescription):
    value_fn: Callable[[ClageData], Any]


def _temp(key: str, fn: Callable[[ClageData], Any], diag: bool = False) -> ClageSensorDescription:
    return ClageSensorDescription(
        key=key,
        translation_key=key,
        device_class=SensorDeviceClass.TEMPERATURE,
        state_class=SensorStateClass.MEASUREMENT,
        native_unit_of_measurement=UnitOfTemperature.CELSIUS,
        suggested_display_precision=1,
        entity_category=DIAG if diag else None,
        value_fn=fn,
    )


SENSORS: tuple[ClageSensorDescription, ...] = (
    _temp("outlet_temperature", lambda d: d.t_out),
    _temp("inlet_temperature", lambda d: d.t_in),
    _temp("setpoint", lambda d: d.setpoint),
    ClageSensorDescription(
        key="flow", translation_key="flow",
        device_class=SensorDeviceClass.VOLUME_FLOW_RATE, state_class=SensorStateClass.MEASUREMENT,
        native_unit_of_measurement=UnitOfVolumeFlowRate.LITERS_PER_MINUTE, suggested_display_precision=1,
        value_fn=lambda d: d.flow,
    ),
    ClageSensorDescription(
        key="power", translation_key="power",
        device_class=SensorDeviceClass.POWER, state_class=SensorStateClass.MEASUREMENT,
        native_unit_of_measurement=UnitOfPower.KILO_WATT, suggested_display_precision=2,
        value_fn=lambda d: d.power,
    ),
    ClageSensorDescription(
        key="energy_total", translation_key="energy_total",
        device_class=SensorDeviceClass.ENERGY, state_class=SensorStateClass.TOTAL_INCREASING,
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR, suggested_display_precision=2,
        value_fn=lambda d: d.energy_kwh,
    ),
    ClageSensorDescription(
        key="water_total", translation_key="water_total",
        device_class=SensorDeviceClass.WATER, state_class=SensorStateClass.TOTAL_INCREASING,
        native_unit_of_measurement=UnitOfVolume.LITERS, suggested_display_precision=0,
        value_fn=lambda d: d.water_l,
    ),
    ClageSensorDescription(
        key="usage_time", translation_key="usage_time",
        device_class=SensorDeviceClass.DURATION, state_class=SensorStateClass.TOTAL_INCREASING,
        native_unit_of_measurement=UnitOfTime.MINUTES, suggested_display_precision=0,
        value_fn=lambda d: d.usage_min,
    ),
    ClageSensorDescription(
        key="valve_position", translation_key="valve_position",
        state_class=SensorStateClass.MEASUREMENT, native_unit_of_measurement=PERCENTAGE,
        entity_category=DIAG, value_fn=lambda d: d.valve_pos,
    ),
    *(_temp(f"preset_{i + 1}", (lambda d, i=i: d.presets[i]), diag=True) for i in range(4)),
    _temp("scald_protection", lambda d: d.scald_protection, diag=True),
    ClageSensorDescription(
        key="flow_limit", translation_key="flow_limit",
        device_class=SensorDeviceClass.ENUM, options=["off", "eco", "auto", "limit"],
        entity_category=DIAG, value_fn=lambda d: d.flow_limit_mode,
    ),
    ClageSensorDescription(
        key="flow_limit_value", translation_key="flow_limit_value",
        device_class=SensorDeviceClass.VOLUME_FLOW_RATE,
        native_unit_of_measurement=UnitOfVolumeFlowRate.LITERS_PER_MINUTE, suggested_display_precision=1,
        entity_category=DIAG, value_fn=lambda d: d.flow_limit,
    ),
    ClageSensorDescription(
        key="power_max", translation_key="power_max",
        device_class=SensorDeviceClass.POWER, native_unit_of_measurement=UnitOfPower.KILO_WATT,
        suggested_display_precision=1, entity_category=DIAG, value_fn=lambda d: d.power_max_kw,
    ),
    ClageSensorDescription(
        key="error", translation_key="error", entity_category=DIAG, value_fn=lambda d: d.error_text,
    ),
    ClageSensorDescription(
        key="power_costs", translation_key="power_costs", native_unit_of_measurement="ct/kWh",
        entity_category=DIAG, value_fn=lambda d: d.power_costs,
    ),
    ClageSensorDescription(
        key="lifetime", translation_key="lifetime",
        device_class=SensorDeviceClass.DURATION, native_unit_of_measurement=UnitOfTime.HOURS,
        state_class=SensorStateClass.TOTAL_INCREASING, entity_category=DIAG, value_fn=lambda d: d.lifetime_h,
    ),
    ClageSensorDescription(
        key="software", translation_key="software", entity_category=DIAG, value_fn=lambda d: d.sw_version,
    ),
    ClageSensorDescription(
        key="serial", translation_key="serial", entity_category=DIAG, value_fn=lambda d: d.serial_device,
    ),
    ClageSensorDescription(
        key="device_name", translation_key="device_name", entity_category=DIAG, value_fn=lambda d: d.name,
    ),
    ClageSensorDescription(
        key="taps", translation_key="taps",
        state_class=SensorStateClass.TOTAL_INCREASING, value_fn=lambda d: d.taps,
    ),
    ClageSensorDescription(
        key="standby_time", translation_key="standby_time",
        device_class=SensorDeviceClass.DURATION, native_unit_of_measurement=UnitOfTime.HOURS,
        suggested_display_precision=1, entity_category=DIAG, value_fn=lambda d: d.standby_h,
    ),
    ClageSensorDescription(
        key="sound", translation_key="sound",
        device_class=SensorDeviceClass.ENUM, options=["on", "off"], entity_category=DIAG,
        value_fn=lambda d: None if d.sound is None else ("on" if d.sound else "off"),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    coordinator = entry.runtime_data
    async_add_entities(
        [*(ClageSensor(coordinator, d) for d in SENSORS), ClageHeaterIdSensor(coordinator), ClageAutoStateSensor(coordinator)]
    )


class ClageSensor(ClageEntity, SensorEntity):
    entity_description: ClageSensorDescription

    def __init__(self, coordinator: ClageCoordinator, description: ClageSensorDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description

    @property
    def native_value(self) -> Any:
        return self.entity_description.value_fn(self.coordinator.data)


class ClageHeaterIdSensor(ClageEntity, SensorEntity):
    """ID of the heater as used by the local API."""

    _attr_translation_key = "heater_id"
    _attr_entity_category = DIAG

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "heater_id")

    @property
    def native_value(self) -> str:
        return str(self.coordinator.api.heater_id)


class ClageAutoStateSensor(ClageEntity, SensorEntity):
    """What the automatic mode detected; the attributes help to choose the threshold."""

    _attr_translation_key = "auto_state"
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = AUTO_STATES

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "auto_state")

    @property
    def native_value(self) -> str:
        return self.coordinator.auto.state

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        auto = self.coordinator.auto
        return {
            "last_draw_off": auto.last_kind,
            "last_max_flow": auto.last_max_flow,
            "return_at": auto.return_at.isoformat() if auto.return_at else None,
        }

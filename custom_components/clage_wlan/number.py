"""Numbers: settings of the automatic mode (wash basin / shower)."""

from __future__ import annotations

from homeassistant.components.number import NumberMode, RestoreNumber
from homeassistant.const import EntityCategory, UnitOfTemperature, UnitOfTime, UnitOfVolumeFlowRate
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import AUTO_HOLD_MAX, MAX_TEMP, MIN_TEMP
from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity

# key, attribute of the AutoController, min, max, step, unit
_NUMBERS = (
    ("auto_temp_low", "temp_low", MIN_TEMP, MAX_TEMP, 0.5, UnitOfTemperature.CELSIUS),
    ("auto_temp_high", "temp_high", MIN_TEMP, MAX_TEMP, 0.5, UnitOfTemperature.CELSIUS),
    ("auto_threshold", "threshold", 1.0, 15.0, 0.5, UnitOfVolumeFlowRate.LITERS_PER_MINUTE),
    ("auto_hold", "hold", 0.0, AUTO_HOLD_MAX, 0.5, UnitOfTime.MINUTES),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(ClageAutoNumber(entry.runtime_data, *spec) for spec in _NUMBERS)


class ClageAutoNumber(ClageEntity, RestoreNumber):
    """One setting of the automatic mode; kept over restarts."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_mode = NumberMode.SLIDER

    def __init__(
        self,
        coordinator: ClageCoordinator,
        key: str,
        attribute: str,
        minimum: float,
        maximum: float,
        step: float,
        unit: str,
    ) -> None:
        super().__init__(coordinator, key)
        self._attr_translation_key = key
        self._attribute = attribute
        self._attr_native_min_value = minimum
        self._attr_native_max_value = maximum
        self._attr_native_step = step
        self._attr_native_unit_of_measurement = unit

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_number_data()
        if last is not None and last.native_value is not None:
            setattr(self.coordinator.auto, self._attribute, float(last.native_value))

    @property
    def native_value(self) -> float:
        return getattr(self.coordinator.auto, self._attribute)

    async def async_set_native_value(self, value: float) -> None:
        setattr(self.coordinator.auto, self._attribute, float(value))
        self.async_write_ha_state()
        if self._attribute == "temp_low":
            # new resting temperature applies right away when no water runs
            await self.coordinator.auto.async_rest(self.coordinator.data)
            self.coordinator.async_update_listeners()

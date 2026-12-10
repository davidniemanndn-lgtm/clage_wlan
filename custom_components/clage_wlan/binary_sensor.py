"""Binary sensors of CLAGE WLAN."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    c = entry.runtime_data
    async_add_entities([ClageFlowing(c), ClageConnected(c), ClageProblem(c)])


class ClageFlowing(ClageEntity, BinarySensorEntity):
    """Hot water is being drawn."""

    _attr_translation_key = "water_flowing"
    _attr_device_class = BinarySensorDeviceClass.RUNNING

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "water_flowing")

    @property
    def is_on(self) -> bool:
        flow = self.coordinator.data.flow
        return bool(flow and flow > 0)


class ClageConnected(ClageEntity, BinarySensorEntity):
    """Heater connected (radio link of the power unit)."""

    _attr_translation_key = "connected"
    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def available(self) -> bool:
        """Stays available, so automations see "off" instead of "unavailable" during an outage."""
        return self.coordinator.data is not None

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "connected")

    @property
    def is_on(self) -> bool:
        return self.coordinator.last_update_success and self.coordinator.data.connected


class ClageProblem(ClageEntity, BinarySensorEntity):
    """Device reports an error."""

    _attr_translation_key = "problem"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "problem")

    @property
    def is_on(self) -> bool:
        code = self.coordinator.data.error_code
        return code not in (None, 0)

"""Base entity for CLAGE WLAN."""

from __future__ import annotations

from homeassistant.const import CONF_HOST, CONF_NAME
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import CONF_HEATER_ID, DOMAIN
from .coordinator import ClageCoordinator


class ClageEntity(CoordinatorEntity[ClageCoordinator]):
    """Shared device info."""

    _attr_has_entity_name = True

    def __init__(self, coordinator: ClageCoordinator, key: str) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        heater_id = entry.data[CONF_HEATER_ID]
        self._attr_unique_id = f"{heater_id}_{key}"
        data = coordinator.data
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, heater_id)},
            name=entry.data.get(CONF_NAME) or entry.title,
            manufacturer="CLAGE",
            model="DSX Touch",
            serial_number=data.serial_device if data else None,
            sw_version=data.sw_version if data else None,
            configuration_url=f"https://{entry.data[CONF_HOST]}",
        )

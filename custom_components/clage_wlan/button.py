"""Buttons: apply one of the four temperature memories of the device."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .api import ClageError
from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(ClagePresetButton(entry.runtime_data, i) for i in range(4))


class ClagePresetButton(ClageEntity, ButtonEntity):
    """Set the set point to temperature memory 1..4."""

    def __init__(self, coordinator: ClageCoordinator, index: int) -> None:
        super().__init__(coordinator, f"apply_preset_{index + 1}")
        self._index = index
        self._attr_translation_key = "apply_preset"
        self._attr_translation_placeholders = {"number": str(index + 1)}

    @property
    def available(self) -> bool:
        return super().available and self.coordinator.data.presets[self._index] is not None

    async def async_press(self) -> None:
        temperature = self.coordinator.data.presets[self._index]
        if temperature is None:
            return
        try:
            await self.coordinator.api.async_set_setpoint(temperature)
        except ClageError as err:
            raise HomeAssistantError(f"Temperatur konnte nicht gesetzt werden: {err}") from err
        await self.coordinator.async_request_refresh()

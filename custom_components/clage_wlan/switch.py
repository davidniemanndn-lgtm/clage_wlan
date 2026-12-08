"""Switch: beep of the touch display."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .api import ClageError
from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([ClageSoundSwitch(entry.runtime_data)])


class ClageSoundSwitch(ClageEntity, SwitchEntity):
    """Beep of the touch display on/off."""

    _attr_translation_key = "sound_switch"
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "sound_switch")

    @property
    def is_on(self) -> bool | None:
        return self.coordinator.data.sound

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._set(False)

    async def _set(self, on: bool) -> None:
        try:
            reported = await self.coordinator.api.async_set_sound(on)
        except ClageError as err:
            raise HomeAssistantError(f"Signalton konnte nicht gesetzt werden: {err}") from err
        self.coordinator.data.sound = reported
        self.async_write_ha_state()
        if reported != on:
            raise HomeAssistantError("Das Gerät hat den Signalton nicht übernommen")

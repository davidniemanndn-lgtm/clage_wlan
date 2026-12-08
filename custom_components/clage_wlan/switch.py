"""Switch: beep of the touch display."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .api import ClageError
from .coordinator import ClageConfigEntry, ClageCoordinator
from .entity import ClageEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ClageConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([ClageSoundSwitch(entry.runtime_data), ClageAutoSwitch(entry.runtime_data)])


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


class ClageAutoSwitch(ClageEntity, SwitchEntity, RestoreEntity):
    """Automatic mode: wash basin / shower temperature by flow."""

    _attr_translation_key = "auto_mode"

    def __init__(self, coordinator: ClageCoordinator) -> None:
        super().__init__(coordinator, "auto_mode")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last is not None:
            self.coordinator.auto.enabled = last.state == "on"

    @property
    def is_on(self) -> bool:
        return self.coordinator.auto.enabled

    async def async_turn_on(self, **kwargs: Any) -> None:
        self.coordinator.auto.enabled = True
        self.async_write_ha_state()
        # start from the resting temperature
        await self.coordinator.auto.async_rest(self.coordinator.data)
        self.coordinator.async_update_listeners()

    async def async_turn_off(self, **kwargs: Any) -> None:
        self.coordinator.auto.enabled = False
        self.async_write_ha_state()

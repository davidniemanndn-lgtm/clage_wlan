"""CLAGE WLAN DSX (unofficial) - talks directly to CLAGE instantaneous water heaters over WLAN."""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import CONF_HOST, CONF_PASSWORD, Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .api import ClageApi
from .const import (
    CARD_FILENAME,
    CONF_DOOR_ENTITY,
    CONF_FINGERPRINT,
    CONF_HEATER_ID,
    CONF_PRESENCE_ENTITY,
    DOMAIN,
    URL_BASE,
)
from .coordinator import ClageConfigEntry, ClageCoordinator
from .outage import OutageWatch

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

PLATFORMS: list[Platform] = [
    Platform.WATER_HEATER,
    Platform.SENSOR,
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.SWITCH,
    Platform.NUMBER,
]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the dashboard card (custom:clage-card) and load it in the frontend."""
    integration = await async_get_integration(hass, DOMAIN)
    www = Path(__file__).parent / "www"
    await hass.http.async_register_static_paths([StaticPathConfig(URL_BASE, str(www), False)])
    # version parameter so browsers fetch a new card after an update
    add_extra_js_url(hass, f"{URL_BASE}/{CARD_FILENAME}?v={integration.version}")
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ClageConfigEntry) -> bool:
    api = ClageApi(
        async_get_clientsession(hass),
        entry.data[CONF_HOST],
        entry.data[CONF_HEATER_ID],
        entry.data[CONF_PASSWORD],
        entry.data.get(CONF_FINGERPRINT),
    )
    coordinator = ClageCoordinator(hass, entry, api)
    watch = OutageWatch(hass, entry.entry_id, entry.title, dict(entry.options))
    try:
        await coordinator.async_config_entry_first_refresh()
    except ConfigEntryNotReady as err:
        # HA retries the setup; the notice appears once the delay has passed.
        watch.report(False, "outage", str(err))
        raise
    entry.runtime_data = coordinator
    if api.fingerprint != entry.data.get(CONF_FINGERPRINT):
        # set up before pinning existed: remember the certificate seen now
        hass.config_entries.async_update_entry(entry, data={**entry.data, CONF_FINGERPRINT: api.fingerprint})

    @callback
    def _report() -> None:
        if not coordinator.last_update_success:
            watch.report(False, "outage", str(coordinator.last_exception or ""))
        elif not coordinator.data.connected:
            watch.report(False, "outage_radio")
        else:
            watch.report(True)

    _report()
    watch.start()
    entry.async_on_unload(watch.stop)
    entry.async_on_unload(coordinator.async_add_listener(_report))
    unsub = coordinator.auto.async_setup_sensors(
        hass, entry.options.get(CONF_DOOR_ENTITY), entry.options.get(CONF_PRESENCE_ENTITY)
    )
    if unsub:
        entry.async_on_unload(unsub)
    options = dict(entry.options)

    async def _async_options_updated(hass: HomeAssistant, entry: ClageConfigEntry) -> None:
        """Other sensors chosen for the automatic mode: set the entry up again."""
        if dict(entry.options) != options:  # data changes reload on their own
            await hass.config_entries.async_reload(entry.entry_id)

    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ClageConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ClageConfigEntry) -> None:
    """Remove the outage notice together with the entry."""
    OutageWatch(hass, entry.entry_id, entry.title, {}).clear()

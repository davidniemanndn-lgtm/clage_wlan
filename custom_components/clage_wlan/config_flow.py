"""Config flow for CLAGE WLAN."""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.data_entry_flow import section
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.const import CONF_HOST, CONF_NAME, CONF_PASSWORD
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    BooleanSelector,
    EntitySelector,
    EntitySelectorConfig,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import ClageApi, ClageAuthError, ClageError
from .const import (
    CONF_DOOR_ENTITY,
    CONF_HEATER_ID,
    CONF_HOMESERVER_ID,
    CONF_OUTAGE_ISSUE,
    CONF_OUTAGE_MINUTES,
    CONF_PRESENCE_ENTITY,
    DEFAULT_OUTAGE_MINUTES,
    DEFAULT_PASSWORD,
    DOMAIN,
    SECTION_NOTIFICATIONS,
)

_LOGGER = logging.getLogger(__name__)

# Keys used by the integration "clage_homeserver" (klacol), for the import.
_OLD_DOMAIN = "clage_homeserver"


class ClageWlanConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up one heater (one Homeserver)."""

    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return ClageOptionsFlow()

    def _importable(self) -> dict[str, dict[str, Any]]:
        """Entries of clage_homeserver whose heater is not set up here yet."""
        configured = {e.unique_id for e in self._async_current_entries()}
        result = {}
        for entry in self.hass.config_entries.async_entries(_OLD_DOMAIN):
            heater_id = entry.data.get("heaterId")
            if heater_id and heater_id not in configured:
                result[entry.entry_id] = {
                    CONF_NAME: entry.title,
                    CONF_HOST: entry.data.get("ipAddress"),
                    CONF_HEATER_ID: heater_id,
                    CONF_HOMESERVER_ID: entry.data.get("homeserverId", ""),
                    CONF_PASSWORD: entry.data.get("password") or DEFAULT_PASSWORD,
                }
        return result

    async def _test(self, data: dict[str, Any]) -> str | None:
        api = ClageApi(async_get_clientsession(self.hass), data[CONF_HOST], data[CONF_HEATER_ID], data[CONF_PASSWORD])
        try:
            await api.async_get_status()
        except ClageAuthError:
            return "invalid_auth"
        except ClageError as err:
            _LOGGER.warning("CLAGE heater %s not reachable: %s", data[CONF_HOST], err)
            return "cannot_connect"
        return None

    async def _create(self, data: dict[str, Any]) -> ConfigFlowResult:
        await self.async_set_unique_id(data[CONF_HEATER_ID])
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title=data[CONF_NAME], data=data)

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._importable():
            return self.async_show_menu(step_id="user", menu_options=["import_existing", "manual"])
        return await self.async_step_manual()

    async def async_step_import_existing(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        candidates = self._importable()
        if not candidates:
            return self.async_abort(reason="nothing_to_import")
        errors: dict[str, str] = {}
        if user_input is not None:
            data = candidates.get(user_input["entry"])
            if data:
                error = await self._test(data)
                if error is None:
                    return await self._create(data)
                errors["base"] = error
        options = [SelectOptionDict(value=k, label=f"{v[CONF_NAME]} ({v[CONF_HOST]})") for k, v in candidates.items()]
        return self.async_show_form(
            step_id="import_existing",
            data_schema=vol.Schema({vol.Required("entry"): SelectSelector(SelectSelectorConfig(options=options))}),
            errors=errors,
        )

    async def async_step_manual(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            data = {
                CONF_NAME: user_input[CONF_NAME].strip(),
                CONF_HOST: user_input[CONF_HOST].strip(),
                CONF_HEATER_ID: user_input[CONF_HEATER_ID].strip(),
                CONF_HOMESERVER_ID: user_input.get(CONF_HOMESERVER_ID, "").strip(),
                CONF_PASSWORD: user_input.get(CONF_PASSWORD) or DEFAULT_PASSWORD,
            }
            error = await self._test(data)
            if error is None:
                return await self._create(data)
            errors["base"] = error
        schema = vol.Schema(
            {
                vol.Required(CONF_NAME, default="Durchlauferhitzer"): str,
                vol.Required(CONF_HOST): str,
                vol.Required(CONF_HEATER_ID): str,
                vol.Optional(CONF_HOMESERVER_ID, default=""): str,
                vol.Optional(CONF_PASSWORD, default=DEFAULT_PASSWORD): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
            }
        )
        return self.async_show_form(step_id="manual", data_schema=schema, errors=errors)


class ClageOptionsFlow(OptionsFlow):
    """Optional sensors for the automatic mode and the outage notice."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            notifications = user_input.pop(SECTION_NOTIFICATIONS, {})
            data = {k: v for k, v in user_input.items() if v}  # empty sensor fields are left out
            data.update(notifications)
            return self.async_create_entry(data=data)
        options = self.config_entry.options
        sensor = EntitySelector(EntitySelectorConfig(domain="binary_sensor"))
        schema = vol.Schema(
            {
                vol.Optional(CONF_DOOR_ENTITY, description={"suggested_value": options.get(CONF_DOOR_ENTITY)}): sensor,
                vol.Optional(
                    CONF_PRESENCE_ENTITY, description={"suggested_value": options.get(CONF_PRESENCE_ENTITY)}
                ): sensor,
                vol.Required(SECTION_NOTIFICATIONS): section(
                    vol.Schema(
                        {
                            vol.Required(
                                CONF_OUTAGE_ISSUE, default=bool(options.get(CONF_OUTAGE_ISSUE, True))
                            ): BooleanSelector(),
                            vol.Required(
                                CONF_OUTAGE_MINUTES,
                                default=options.get(CONF_OUTAGE_MINUTES, DEFAULT_OUTAGE_MINUTES),
                            ): NumberSelector(
                                NumberSelectorConfig(
                                    min=5, max=1440, step=5, mode=NumberSelectorMode.BOX, unit_of_measurement="min"
                                )
                            ),
                        }
                    ),
                    {"collapsed": False},
                ),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)

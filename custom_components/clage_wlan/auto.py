"""Automatic mode: wash basin (low temperature) or shower (high temperature).

Between draw-offs the heater rests at the low temperature, so washing hands is
right at once. When water runs, the flow is judged after a short delay: above the
threshold it is a shower and the high temperature is set. When the draw-off has
ended, the heater goes back to the low temperature - after a shower only when no
water has run for the return delay, so turning the shower head off and on again
keeps the shower temperature without a new detection.

Two optional sensors (chosen in the options) make the shower detection earlier:

* shower door contact: opening the door sets the shower temperature at once; a
  draw-off within the next minutes counts as a shower. Opening the door shortly
  after a shower (leaving) is ignored.
* presence sensor in the shower: while it reports presence, the shower
  temperature is kept and every draw-off counts as a shower.

The draw-off is detected even while the mode is off, so the detection sensor can
be used to find a good threshold before switching it on.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
import logging
from time import monotonic
from typing import TYPE_CHECKING

from homeassistant.const import STATE_ON
from homeassistant.core import Event, EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.util import dt as dt_util

from .api import ClageError
from .const import (
    AUTO_DETECT_DELAY,
    AUTO_DOOR_ARM_TIME,
    AUTO_DOOR_EXIT_IGNORE,
    AUTO_END_DELAY,
    DEFAULT_AUTO_HOLD,
    DEFAULT_AUTO_TEMP_HIGH,
    DEFAULT_AUTO_TEMP_LOW,
    DEFAULT_AUTO_THRESHOLD,
    FAST_INTERVAL,
    MAX_TEMP,
    MIN_TEMP,
    STATUS_INTERVAL,
)

if TYPE_CHECKING:
    from .coordinator import ClageCoordinator, ClageData

_LOGGER = logging.getLogger(__name__)

STATE_IDLE = "idle"
STATE_READY = "ready"  # door opened / presence: shower temperature set, no water yet
STATE_DETECTING = "detecting"
STATE_SINK = "sink"
STATE_SHOWER = "shower"
STATE_HOLD = "hold"  # shower over, shower temperature kept for the return delay
STATES = [STATE_IDLE, STATE_READY, STATE_DETECTING, STATE_SINK, STATE_SHOWER, STATE_HOLD]


class AutoController:
    """Detects draw-offs of one heater and sets the temperature."""

    def __init__(self, coordinator: ClageCoordinator) -> None:
        self._coordinator = coordinator
        self.enabled = False
        self.temp_low = DEFAULT_AUTO_TEMP_LOW
        self.temp_high = DEFAULT_AUTO_TEMP_HIGH
        self.threshold = DEFAULT_AUTO_THRESHOLD
        self.hold = DEFAULT_AUTO_HOLD  # min the shower temperature is kept after a shower
        self.return_at: datetime | None = None  # when the hold ends (UTC)
        self.state = STATE_IDLE
        self.last_max_flow: float | None = None  # highest flow of the last draw-off
        self.last_kind: str | None = None  # sink / shower of the last draw-off
        self.door_entity: str | None = None
        self.presence_entity: str | None = None
        self._started = 0.0
        self._last_flow = 0.0
        self._max_flow = 0.0
        self._armed_until = 0.0  # door opened: shower expected until then
        self._shower_end = -1e9  # end of the last shower (to ignore leaving)
        self._hold_until = 0.0

    # ------------------------------------------------------------ sensors
    def async_setup_sensors(
        self, hass: HomeAssistant, door: str | None, presence: str | None
    ) -> Callable[[], None] | None:
        """Listen to the optional door contact and presence sensor."""
        self.door_entity = door or None
        self.presence_entity = presence or None
        entities = [e for e in (self.door_entity, self.presence_entity) if e]
        if not entities:
            return None
        return async_track_state_change_event(hass, entities, self._async_sensor_changed)

    @property
    def presence(self) -> bool:
        if not self.presence_entity:
            return False
        state = self._coordinator.hass.states.get(self.presence_entity)
        return state is not None and state.state == STATE_ON

    @callback
    def _async_sensor_changed(self, event: Event[EventStateChangedData]) -> None:
        new = event.data["new_state"]
        old = event.data["old_state"]
        if new is None:
            return
        turned_on = new.state == STATE_ON and (old is None or old.state != STATE_ON)
        turned_off = new.state != STATE_ON and old is not None and old.state == STATE_ON
        entity = event.data["entity_id"]
        if entity == self.door_entity and turned_on:
            self._coordinator.hass.async_create_task(self._async_door_opened())
        elif entity == self.presence_entity and (turned_on or turned_off):
            self._coordinator.hass.async_create_task(self._async_presence_changed(turned_on))

    async def _async_door_opened(self) -> None:
        now = monotonic()
        if now - self._shower_end < AUTO_DOOR_EXIT_IGNORE:
            return  # somebody leaves the shower
        self._armed_until = now + AUTO_DOOR_ARM_TIME
        await self._async_expect_shower()

    async def _async_presence_changed(self, present: bool) -> None:
        if present:
            await self._async_expect_shower()
        else:
            data = self._coordinator.data
            if self.state == STATE_READY and not self._armed(monotonic()):
                self.state = STATE_IDLE
            await self.async_rest(data)
            self._coordinator.async_update_listeners()

    async def _async_expect_shower(self) -> None:
        data = self._coordinator.data
        if self.state == STATE_IDLE:
            self.state = STATE_READY
        elif self.state in (STATE_DETECTING, STATE_SINK):
            self.state = STATE_SHOWER
        await self._set(data, self.temp_high)
        self._coordinator.async_update_listeners()

    def _armed(self, now: float) -> bool:
        return now < self._armed_until

    # ------------------------------------------------------------ polling
    async def async_process(self, data: ClageData) -> None:
        """Called after every status update."""
        now = monotonic()
        flow = data.flow or 0.0
        flowing = flow > 0
        if flowing:
            self._last_flow = now
        shower_expected = self.presence or self._armed(now)

        if self.state == STATE_HOLD:
            if flowing:
                # water again within the return delay: still showering
                self.state = STATE_SHOWER
                self._started = now
                self._max_flow = flow
                self.return_at = None
                await self._set(data, self.temp_high)
            elif now >= self._hold_until:
                self.state = STATE_IDLE
                self.return_at = None
                await self.async_rest(data)
        elif self.state in (STATE_IDLE, STATE_READY):
            if flowing:
                self._started = now
                self._max_flow = flow
                self._armed_until = 0.0
                if shower_expected:
                    self.state = STATE_SHOWER
                    await self._set(data, self.temp_high)
                else:
                    self.state = STATE_DETECTING
            elif self.state == STATE_READY and not shower_expected:
                self.state = STATE_IDLE  # door opened, but nobody showered
                await self.async_rest(data)
        else:
            self._max_flow = max(self._max_flow, flow)
            if (
                flowing
                and self.state in (STATE_DETECTING, STATE_SINK)
                and now - self._started >= AUTO_DETECT_DELAY
            ):
                if flow >= self.threshold:
                    self.state = STATE_SHOWER
                    await self._set(data, self.temp_high)
                elif self.state == STATE_DETECTING:
                    self.state = STATE_SINK
            if not flowing and now - self._last_flow >= AUTO_END_DELAY:
                self.last_max_flow = round(self._max_flow, 1)
                self.last_kind = STATE_SHOWER if self.state == STATE_SHOWER else STATE_SINK
                hold = self.hold * 60
                if self.state == STATE_SHOWER:
                    self._shower_end = now
                if self.state == STATE_SHOWER and now - self._last_flow < hold:
                    # keep the shower temperature for a while: water again = shower
                    self.state = STATE_HOLD
                    self._hold_until = self._last_flow + hold
                    self.return_at = dt_util.utcnow() + timedelta(
                        seconds=self._hold_until - now
                    )
                else:
                    self.state = STATE_IDLE
                    await self.async_rest(data)

        # poll every second while a draw-off is going on or expected
        busy = self.state not in (STATE_IDLE, STATE_HOLD)
        self._coordinator.update_interval = FAST_INTERVAL if busy else STATUS_INTERVAL

    async def async_rest(self, data: ClageData) -> None:
        """Go back to the resting (low) temperature unless water runs or a shower is expected."""
        if self.state == STATE_IDLE and not self.presence and not self._armed(monotonic()):
            await self._set(data, self.temp_low)

    async def _set(self, data: ClageData, temperature: float) -> None:
        if not self.enabled or data is None:
            return
        upper = MAX_TEMP
        if data.scald_protection and data.scald_protection >= MIN_TEMP:
            upper = min(MAX_TEMP, data.scald_protection)
        temperature = max(MIN_TEMP, min(upper, temperature))
        if data.setpoint is not None and abs(data.setpoint - temperature) < 0.05:
            return
        try:
            await self._coordinator.api.async_set_setpoint(temperature)
        except ClageError as err:
            _LOGGER.warning("Automatic mode could not set %.1f °C: %s", temperature, err)
            return
        _LOGGER.debug("Automatic mode (%s): set point %.1f °C", self.state, temperature)
        data.setpoint = temperature

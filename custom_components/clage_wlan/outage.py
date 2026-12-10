"""Outage notice: repair issue when the heater is not reachable (on by default)."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.util import dt as dt_util

from .const import CONF_OUTAGE_ISSUE, CONF_OUTAGE_MINUTES, DEFAULT_OUTAGE_MINUTES, DOMAIN

README_URL = "https://github.com/davidniemanndn-lgtm/clage_wlan#outage-notice"
CHECK_INTERVAL = timedelta(minutes=1)
# Since when an entry has been failing; survives reloads and setup retries.
DATA_DOWN_SINCE = f"{DOMAIN}_down_since"


def issue_id(entry_id: str) -> str:
    return f"outage_{entry_id}"


def outage_settings(options: dict[str, Any]) -> tuple[bool, timedelta]:
    """(enabled, delay) from the entry options; a missing option means on."""
    enabled = bool(options.get(CONF_OUTAGE_ISSUE, True))
    try:
        minutes = max(1.0, float(options.get(CONF_OUTAGE_MINUTES, DEFAULT_OUTAGE_MINUTES)))
    except (TypeError, ValueError):
        minutes = float(DEFAULT_OUTAGE_MINUTES)
    return enabled, timedelta(minutes=minutes)


class OutageWatch:
    """Raises the repair issue when one entry has been failing longer than the delay."""

    def __init__(self, hass: HomeAssistant, entry_id: str, title: str, options: dict[str, Any]) -> None:
        self.hass = hass
        self.entry_id = entry_id
        self.title = title
        self.enabled, self.delay = outage_settings(options)
        self._unsub: CALLBACK_TYPE | None = None
        self._kind = "outage"
        self._reason = ""

    @property
    def _store(self) -> dict[str, datetime]:
        return self.hass.data.setdefault(DATA_DOWN_SINCE, {})

    @property
    def down_since(self) -> datetime | None:
        return self._store.get(self.entry_id)

    @callback
    def start(self) -> None:
        """Check every minute, so the notice also appears while nothing else happens."""
        if self._unsub is None:
            self._unsub = async_track_time_interval(self.hass, self._check, CHECK_INTERVAL)

    @callback
    def stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None

    @callback
    def report(self, ok: bool, kind: str = "outage", reason: str = "") -> None:
        """Called after every poll: ok=True when the heater answered and is connected.

        kind: "outage" (WLAN module not reachable) or "outage_radio" (module reachable,
        but the power unit has no radio link).
        """
        if ok:
            self._store.pop(self.entry_id, None)
        else:
            self._store.setdefault(self.entry_id, dt_util.utcnow())
        self._kind, self._reason = kind, reason
        self._check()

    @callback
    def _check(self, _now: Any = None) -> None:
        since = self.down_since
        if not self.enabled or since is None:
            ir.async_delete_issue(self.hass, DOMAIN, issue_id(self.entry_id))
            return
        if dt_util.utcnow() - since < self.delay:
            return
        ir.async_create_issue(
            self.hass,
            DOMAIN,
            issue_id(self.entry_id),
            is_fixable=False,
            is_persistent=False,
            severity=ir.IssueSeverity.ERROR,
            learn_more_url=README_URL,
            translation_key=self._kind,
            translation_placeholders={
                "title": self.title,
                "since": dt_util.as_local(since).strftime("%d.%m.%Y %H:%M"),
                "reason": self._reason or "-",
            },
        )

    @callback
    def clear(self) -> None:
        """Entry removed: forget it completely."""
        self.stop()
        self._store.pop(self.entry_id, None)
        ir.async_delete_issue(self.hass, DOMAIN, issue_id(self.entry_id))

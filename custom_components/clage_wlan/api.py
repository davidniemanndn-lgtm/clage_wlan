"""Async client for the WLAN interface of a CLAGE instantaneous water heater.

The heater's built-in WLAN module offers the "Homeserver" API: HTTPS with a
self-signed certificate and HTTP basic auth (user "appuser"). Values are
integers; temperatures and flow are given in tenths.

A self-signed certificate cannot be verified against an authority, so its
SHA-256 fingerprint is pinned instead (trust on first use). The password is only
sent over a connection that presents exactly this certificate.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import ssl
from typing import Any
from urllib.parse import urlsplit

import aiohttp

from .const import DEFAULT_USER

_LOGGER = logging.getLogger(__name__)
_TIMEOUT = aiohttp.ClientTimeout(total=10)


class ClageError(Exception):
    """Heater not reachable or unexpected answer."""


class ClageAuthError(ClageError):
    """Password rejected."""


class ClageCertError(ClageError):
    """The heater presents another certificate than the pinned one."""


# no chain / host name check: the fingerprint is compared instead
_UNVERIFIED = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
_UNVERIFIED.check_hostname = False
_UNVERIFIED.verify_mode = ssl.CERT_NONE


async def async_fetch_fingerprint(host: str) -> str:
    """SHA-256 fingerprint (hex) of the certificate the heater presents. Sends no data."""
    try:
        address = urlsplit(f"//{host}")
        async with asyncio.timeout(10):
            _, writer = await asyncio.open_connection(address.hostname, address.port or 443, ssl=_UNVERIFIED)
        try:
            certificate = writer.get_extra_info("ssl_object").getpeercert(binary_form=True)
        finally:
            writer.close()
    except (OSError, TimeoutError, ValueError) as err:
        raise ClageError(f"Heater not reachable: {err}") from err
    if not certificate:
        raise ClageError("Heater presented no certificate")
    return hashlib.sha256(certificate).hexdigest()


class ClageApi:
    """Talks to one heater over WLAN."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        host: str,
        heater_id: str,
        password: str,
        fingerprint: str | None = None,
    ) -> None:
        self._session = session
        self._host = host
        self._base = f"https://{host}"
        self.fingerprint = fingerprint  # None: learned with the first request
        self.heater_id = heater_id
        self._auth = aiohttp.BasicAuth(DEFAULT_USER, password)

    async def _request(self, method: str, path: str, data: dict[str, str] | None = None) -> dict[str, Any]:
        if self.fingerprint is None:
            self.fingerprint = await async_fetch_fingerprint(self._host)
        try:
            pinned = aiohttp.Fingerprint(bytes.fromhex(self.fingerprint))
            async with self._session.request(
                method, f"{self._base}{path}", auth=self._auth, data=data, ssl=pinned, timeout=_TIMEOUT
            ) as resp:
                if resp.status == 401:
                    raise ClageAuthError("Password rejected by the heater")
                if resp.status != 200:
                    raise ClageError(f"{method} {path} returned HTTP {resp.status}")
                payload = await resp.json(content_type=None)
        except aiohttp.ServerFingerprintMismatch as err:
            raise ClageCertError("The certificate of the heater has changed") from err
        except (aiohttp.ClientError, TimeoutError) as err:
            raise ClageError(f"Heater not reachable: {err}") from err
        if not isinstance(payload, dict):
            raise ClageError(f"Unexpected answer from {path}")
        return payload

    @staticmethod
    def _first_device(payload: dict[str, Any]) -> dict[str, Any]:
        devices = payload.get("devices") or []
        if not devices:
            raise ClageError("Answer contains no heater")
        return devices[0]

    async def async_get_status(self) -> tuple[dict[str, Any], dict[str, Any]]:
        """Return (top level, device) of /devices/status."""
        payload = await self._request("GET", f"/devices/status/{self.heater_id}")
        return payload, self._first_device(payload)

    async def async_get_setup(self) -> dict[str, Any]:
        payload = await self._request("GET", f"/devices/setup/{self.heater_id}")
        return self._first_device(payload).get("setup") or {}

    async def async_get_totals(self) -> dict[str, Any]:
        """Total consumption (first log entry with showTotal)."""
        payload = await self._request("GET", "/devices/logs?showTotal=true")
        for device in payload.get("devices") or []:
            if str(device.get("id", "")) == str(self.heater_id):
                logs = device.get("logs") or []
                return logs[0] if logs else {}
        logs = self._first_device(payload).get("logs") or []
        return logs[0] if logs else {}

    async def async_set_sound(self, on: bool) -> bool:
        """Switch the beep of the touch display; returns the value the heater reports back."""
        payload = await self._request("PUT", f"/devices/setup/{self.heater_id}", data={"sound": "1" if on else "0"})
        setup = self._first_device(payload).get("setup") or {}
        try:
            return bool(int(setup.get("sound")))
        except (TypeError, ValueError) as err:
            raise ClageError("Heater did not report the beep setting") from err

    async def async_set_setpoint(self, temperature: float) -> None:
        await self._request(
            "PUT",
            f"/devices/setpoint/{self.heater_id}",
            data={"data": str(int(round(temperature * 10))), "cid": "1"},
        )

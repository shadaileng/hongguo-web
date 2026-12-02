"""Fetch the current official APK and extract hash-verified SDK materials.

The vendored `phone_sdk_assets_v5.py` downloads two compressed APK ranges at
fixed offsets. That source APK was observed on 2026-11-19 and now returns 404.
This module uses a stable zlink landing page to discover the current APK URL,
then reads the materials from standard ZIP entries instead of byte offsets:

  - lib/arm64-v8a/libmetasec_ml.so
  - the 304-byte sdk-app-config.encoded embedded in a classes*.dex

Content is accepted only when both SHA-256 digests match the pinned values.
No account, cookie or signed URL is involved.
"""
from __future__ import annotations

import hashlib
import io
import re
from urllib.parse import urlsplit
import zipfile

from phone_sdk_assets_v5 import CONFIG_NAME, FILES, IMAGE_NAME, SdkAssetsError

ZLINK_URL = 'https://applink.novelquickapp.com/doRXv'
APK_HOSTS = ('ugapk.cn', 'jspcdn.cn')
APK_MAX_BYTES = 256 * 1024 * 1024
LANDING_MAX_BYTES = 512 * 1024
URL_PATTERN = re.compile(r'"androidDownloadUrl"\s*:\s*"(https://[^"\\]+)"')


def _host_ok(host: str) -> bool:
    return any(host == suffix or host.endswith('.' + suffix) for suffix in APK_HOSTS)


def _validate_apk_url(url: str) -> str:
    try:
        parts = urlsplit(url)
    except ValueError:
        raise SdkAssetsError('sdk-material-url-invalid') from None
    if (parts.scheme != 'https' or parts.username is not None or parts.password is not None
            or parts.fragment or parts.port not in (None, 443, 20443)
            or not _host_ok(parts.hostname or '')):
        raise SdkAssetsError('sdk-material-url-invalid')
    return url


def discover_apk_url(client_factory=None) -> str:
    """Resolve the current APK URL from the official zlink landing page."""
    import requests

    factory = client_factory or requests.Session
    with factory() as client:
        client.trust_env = False
        client.auth = None
        client.cookies.clear()
        client.headers.clear()
        response = client.get(ZLINK_URL, timeout=(8, 20), verify=True)
        if response.status_code != 200:
            raise SdkAssetsError('sdk-material-landing-unavailable')
        body = response.content[:LANDING_MAX_BYTES + 1]
        if len(body) > LANDING_MAX_BYTES:
            raise SdkAssetsError('sdk-material-landing-limit')
    match = URL_PATTERN.search(body.decode('utf-8', 'ignore'))
    if not match:
        raise SdkAssetsError('sdk-material-url-not-found')
    return _validate_apk_url(match.group(1))


def _download_apk(url: str, client_factory=None) -> bytes:
    import requests

    factory = client_factory or requests.Session
    with factory() as client:
        client.trust_env = False
        client.auth = None
        client.cookies.clear()
        client.headers.clear()
        with client.get(url, timeout=(10, 60), verify=True, stream=True) as response:
            if response.status_code != 200:
                raise SdkAssetsError('sdk-material-apk-unavailable')
            declared = response.headers.get('Content-Length')
            if declared and declared.isdigit() and int(declared) > APK_MAX_BYTES:
                raise SdkAssetsError('sdk-material-apk-limit')
            buffer = bytearray()
            for chunk in response.iter_content(65536):
                if len(buffer) + len(chunk) > APK_MAX_BYTES:
                    raise SdkAssetsError('sdk-material-apk-limit')
                buffer.extend(chunk)
    if not buffer:
        raise SdkAssetsError('sdk-material-apk-empty')
    return bytes(buffer)


def _verify(data: bytes, name: str) -> bytes:
    size, digest = FILES[name]
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise SdkAssetsError('sdk-material-integrity-failed')
    return data


def _extract_config(apk: zipfile.ZipFile) -> bytes:
    size, digest = FILES[CONFIG_NAME]
    # Newer builds keep the config at a slightly different DEX offset; try the
    # known offsets first, then fall back to a bounded hash scan of each DEX.
    known_offsets = (1905116, 1918408)
    dexes = [name for name in apk.namelist() if name.startswith('classes') and name.endswith('.dex')]
    for name in dexes:
        data = apk.read(name)
        for offset in known_offsets:
            if offset + size <= len(data) and hashlib.sha256(data[offset:offset + size]).hexdigest() == digest:
                return data[offset:offset + size]
    for name in dexes:
        data = apk.read(name)
        for offset in range(0, max(0, len(data) - size + 1)):
            if hashlib.sha256(data[offset:offset + size]).hexdigest() == digest:
                return data[offset:offset + size]
    raise SdkAssetsError('sdk-material-config-not-found')


def fetch_materials(client_factory=None) -> dict[str, bytes]:
    """Download the current official APK and return both verified materials."""
    url = discover_apk_url(client_factory)
    apk_bytes = _download_apk(url, client_factory)
    try:
        apk = zipfile.ZipFile(io.BytesIO(apk_bytes))
    except (zipfile.BadZipFile, OSError):
        raise SdkAssetsError('sdk-material-apk-invalid') from None
    with apk:
        try:
            image = apk.read('lib/arm64-v8a/libmetasec_ml.so')
        except KeyError:
            raise SdkAssetsError('sdk-material-image-not-found') from None
        return {
            IMAGE_NAME: _verify(image, IMAGE_NAME),
            CONFIG_NAME: _extract_config(apk),
        }

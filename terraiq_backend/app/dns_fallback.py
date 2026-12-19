"""Opt-in (DNS_FALLBACK=1) resolver fallback for networks whose DNS cannot resolve some hosts
(e.g. *.neon.tech on certain ISPs). If the system resolver fails, the name is resolved through
Cloudflare DNS-over-HTTPS (by IP, so it needs no DNS itself). The original hostname is still used
for TLS/SNI and certificate checks, so security is unchanged."""
import json
import socket
import ssl
import urllib.request

_orig_getaddrinfo = socket.getaddrinfo
_cache: dict[str, list[str]] = {}


def _doh_lookup(host: str) -> list[str]:
    if host in _cache:
        return _cache[host]
    req = urllib.request.Request(
        f"https://1.1.1.1/dns-query?name={host}&type=A", headers={"accept": "application/dns-json"}
    )
    with urllib.request.urlopen(req, timeout=10, context=ssl.create_default_context()) as r:
        data = json.loads(r.read())
    ips = [a["data"] for a in data.get("Answer", []) if a.get("type") == 1]
    if ips:
        _cache[host] = ips
    return ips


def _getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    try:
        return _orig_getaddrinfo(host, port, family, type, proto, flags)
    except socket.gaierror:
        if not isinstance(host, str) or family == socket.AF_INET6:
            raise
        ips = _doh_lookup(host)
        if not ips:
            raise
        out = []
        for ip in ips:
            out.extend(_orig_getaddrinfo(ip, port, socket.AF_INET, type, proto, flags))
        return out


def install() -> None:
    socket.getaddrinfo = _getaddrinfo

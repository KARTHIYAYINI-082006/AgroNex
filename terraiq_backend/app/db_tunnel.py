"""Opt-in (DB_WS_TUNNEL=1) for networks that block outgoing port 5432.

Postgres traffic is carried over Neon's secure WebSocket endpoint (wss://<host>/v2, port 443) through a
loopback listener started on the running event loop. The WebSocket is TLS-encrypted with normal certificate
checks, so the inner Postgres connection itself does not need SSL."""
import asyncio
from urllib.parse import unquote, urlsplit

import asyncpg
import websockets

_servers: dict[int, asyncio.AbstractServer] = {}  # one listener per event loop


async def _bridge(host: str, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        async with websockets.connect(f"wss://{host}/v2", max_size=None, compression=None) as ws:
            async def upstream() -> None:
                while data := await reader.read(65536):
                    await ws.send(data)
                await ws.close()

            async def downstream() -> None:
                async for msg in ws:
                    writer.write(msg if isinstance(msg, bytes) else msg.encode())
                    await writer.drain()

            # When either side finishes (e.g. Neon closes after a Terminate), tear down both. Waiting for the
            # other direction would leave asyncpg waiting for a close that never comes (engine.dispose() hung).
            tasks = [asyncio.ensure_future(upstream()), asyncio.ensure_future(downstream())]
            _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        writer.close()


async def _local_port(host: str) -> int:
    key = id(asyncio.get_running_loop())
    if key not in _servers:
        srv = await asyncio.start_server(lambda r, w: _bridge(host, r, w), "127.0.0.1", 0)
        _servers.setdefault(key, srv)
    return _servers[key].sockets[0].getsockname()[1]


def creator(database_url: str):
    """An SQLAlchemy `async_creator` that opens asyncpg connections through the tunnel."""
    u = urlsplit(database_url)

    async def connect() -> asyncpg.Connection:
        return await asyncpg.connect(
            host="127.0.0.1", port=await _local_port(u.hostname), user=unquote(u.username or ""),
            password=unquote(u.password or ""), database=u.path.lstrip("/"), ssl=False,
            statement_cache_size=0, timeout=30,
        )

    return connect

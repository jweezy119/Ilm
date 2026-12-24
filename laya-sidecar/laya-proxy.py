#!/usr/bin/env python3
"""IPv6-only listener on [::]:8000 that forwards to the IPv4 model on 127.0.0.1:8000.

Fly private networking hands out IPv6 (fdaa:...), while the sidecar binds
0.0.0.0 so Fly's IPv4 health check can reach it. The IPv6-only proxy lets the
API use the .internal IPv6 address on the same port without changing the
model's bind address. IPV6_V6ONLY keeps the two sockets from colliding.
"""

import asyncio
import socket

LISTEN_HOST = "::"
LISTEN_PORT = 8000
UPSTREAM_HOST = "127.0.0.1"
UPSTREAM_PORT = 8000


async def pump(src, dst):
    try:
        while data := await src.read(65536):
            dst.write(data)
            await dst.drain()
    except (ConnectionResetError, BrokenPipeError):
        pass
    finally:
        try:
            dst.close()
        except Exception:
            pass


async def handle(client_reader, client_writer):
    try:
        upstream_reader, upstream_writer = await asyncio.open_connection(
            UPSTREAM_HOST, UPSTREAM_PORT
        )
    except OSError:
        client_writer.close()
        return
    await asyncio.gather(
        pump(client_reader, upstream_writer),
        pump(upstream_reader, client_writer),
    )


async def main():
    sock = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
    sock.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((LISTEN_HOST, LISTEN_PORT))
    sock.listen(128)
    server = await asyncio.start_server(handle, sock=sock)
    print(
        f"laya-proxy listening on [{LISTEN_HOST}]:{LISTEN_PORT} "
        f"-> {UPSTREAM_HOST}:{UPSTREAM_PORT}",
        flush=True,
    )
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
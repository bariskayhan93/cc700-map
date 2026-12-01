# Send one route file to the CC700 over BLE from the Mac, as js/ble.js does, and time each 10-packet window (30 Nov).
# Question: is the send time set by the radio or by the wait for the ack after each 10 packets?
# Use: python -I -B tools/ble_send_timing.py <route.bin> <route_id> [window]
#   window 1 = wait for each ack before the next 10 packets (the page's retry); window 2 = send the next 10 packets
#   before waiting for the previous ack (the page's first try: js/ble.js WINDOW = 2 since 3d571a9). The unit
#   CRC-checks TMP/TEMP_<name> before it keeps the route, so a failed send never becomes a route.
import asyncio, struct, sys, time
from bleak import BleakClient, BleakScanner

SERVICE = '8ce5cc01-0a4d-11e9-ab14-d663bd873d93'
CHARS = ['8ce5cc04-0a4d-11e9-ab14-d663bd873d93', '8ce5cc05-0a4d-11e9-ab14-d663bd873d93', '8ce5cc06-0a4d-11e9-ab14-d663bd873d93']


def crc16xmodem(d):
    c = 0
    for b in d:
        c ^= b << 8
        for _ in range(8):
            c = ((c << 1) ^ 0x1021) & 0xffff if c & 0x8000 else (c << 1) & 0xffff
    return c


async def main(path, rid, window):
    data = open(path, 'rb').read()
    name = f'route_{rid}.bin'
    ts = struct.unpack_from('<I', data, 0)[0]
    dev = await BleakScanner.find_device_by_filter(lambda d, a: (d.name or a.local_name or '').startswith('CC700'), timeout=20)
    if not dev:
        sys.exit('CC700 not found (on, and not connected to the phone?)')
    q, ev = [], asyncio.Event()
    async with BleakClient(dev) as cl:
        print('mtu', cl.mtu_size)
        chars = {}
        for u in CHARS:
            c = cl.services.get_characteristic(u)
            if not c:
                continue
            chars[u] = c
            if 'notify' in c.properties or 'indicate' in c.properties:
                await cl.start_notify(c, lambda _, v: (q.append(bytes(v)), ev.set()))

        async def wait(pred, ms):
            end = time.monotonic() + ms / 1000
            while True:
                for i, v in enumerate(q):
                    if pred(v):
                        return q.pop(i)
                left = end - time.monotonic()
                if left <= 0:
                    return None
                ev.clear()
                try:
                    await asyncio.wait_for(ev.wait(), left)
                except asyncio.TimeoutError:
                    pass

        async def write(u, b):
            c = chars[u]
            await cl.write_gatt_char(c, bytes(b), response='write-without-response' not in c.properties)

        async def cmd(u, b, pred, ms=3000):
            q.clear()
            await write(u, b)
            return await wait(pred, ms)

        cmd_u = None
        for u, c in chars.items():
            if 'write' in c.properties or 'write-without-response' in c.properties:
                if await cmd(u, [0x80, 0xf1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], lambda x: x[0] == 0xb0 and x[1] == 0xf5, 1500):
                    cmd_u = u
                    break
        if not cmd_u:
            sys.exit('no hello answer')
        data_u = next(u for u, c in chars.items() if u != cmd_u and ('write' in c.properties or 'write-without-response' in c.properties))
        print('cmd', cmd_u[4:8], 'data', data_u[4:8], 'props', chars[data_u].properties)
        le = lambda v, n: list(v.to_bytes(n, 'little'))
        ok = lambda v: v[0] == 0xb0 and v[1] == 0xf5
        n = (len(data) + 199) // 200
        t0 = time.monotonic()
        if not await cmd(cmd_u, [0xb0, 0xf2, 1, 0x24, 1, 0, 0, 0, 0, 1, 0, *le(ts, 4), 0, 0, 0, 0, 0, 0], ok):
            sys.exit('no answer to begin')
        info = [0xb0, 0xf2, 1, 0x25, 6, 0, 0, 0, 0, 0, 0, *le(len(data), 4), *le(n, 2), *le(crc16xmodem(data), 2), 0, 0, 0, 0, *name.encode()]
        if not await cmd(cmd_u, info, ok):
            sys.exit('no answer to file info; notes: ' + ' '.join(v.hex() for v in q))
        t1 = time.monotonic()
        wr = ack = 0.0
        pending = []                                    # windows sent, ack not yet seen
        for s in range(1, n + 1):
            a = time.monotonic()
            await write(data_u, [0xb0, 0xf2, 1, 0x26, *le(s, 2), *le(len(data[(s - 1) * 200:s * 200]), 2), *data[(s - 1) * 200:s * 200]])
            wr += time.monotonic() - a
            if s % 10 == 0 or s == n:
                pending.append(s)
                while len(pending) >= window or (s == n and pending):
                    a = time.monotonic()
                    want = pending.pop(0)
                    if not await wait(lambda v, w=want: v[0] == 0xb0 and v[1] == 0xf4 and (v[4] | v[5] << 8) == w, 5000):
                        sys.exit(f'no ack for packet {want} after {time.monotonic() - t1:.1f} s; notes: ' + ' '.join(v.hex() for v in q))
                    ack += time.monotonic() - a
                if s % 1000 == 0:
                    print(f'{s}/{n} {s * 200 / 1024 / (time.monotonic() - t1):.1f} KB/s', flush=True)
        t2 = time.monotonic()
        end = await cmd(cmd_u, [0xb0, 0xf2, 1, 0x24, 2, 0, 0, 0, 0, 1, 2, *le(ts, 4), 0, 0, 0, 0, 0, 0], ok, 15000)
        t3 = time.monotonic()
        print(f'bytes {len(data)} packets {n} window {window} | data {t2 - t1:.1f} s ({len(data) / 1024 / (t2 - t1):.1f} KB/s) '
              f'write {wr:.1f} s ack wait {ack:.1f} s | begin+info {t1 - t0:.1f} s end {t3 - t2:.1f} s answer {end.hex() if end else None}')


asyncio.run(main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1))

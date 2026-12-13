// CC700 file transfer over BLE (decoded from an OnelapFit HCI capture, 2026-11-11).
// cmd:  b0f2 0124 01 00000000 0100 <ts> 000000000000          begin   (end: ... 02 ... 0102 ...)
//       b0f2 0125 <type> 00000000 0000 <size u32> <npk u16> <crc16-xmodem u16> 00000000 <name>
// data: b0f2 0126 <seq u16 from 1> <len u16> <bytes>; device acks every 10 packets: b0f4 0126 <seq> <len> 0000
import { crc16xmodem } from './pb.js';
export const SERVICE = '8ce5cc01-0a4d-11e9-ab14-d663bd873d93';
const CHARS = ['8ce5cc04-0a4d-11e9-ab14-d663bd873d93', '8ce5cc05-0a4d-11e9-ab14-d663bd873d93', '8ce5cc06-0a4d-11e9-ab14-d663bd873d93'];
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const le = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// WINDOW: ack windows of 10 packets in flight. 30 Nov, Mac over BLE (tools/ble_send_timing.py): 1 window 3.6 KB/s
// (2.72 MB in 738 s, 735 s ack wait), 2 windows 5.7 KB/s, 4 windows 5.7 KB/s; the unit kept each file (CRC check).
export const WINDOW = 2;
// PACKET: data bytes per packet. The stock unit passes the GATT write length as one byte (0x420d3e84, buffer 0x101),
// so a frame (8 + data) must be at most 255 B: 247. 4 Dec: 400 B got no ack; OnelapFit used 200.
export const PACKET = 200;   // Use the OnelapFit size from the first attempt.
export class CC700 {
  constructor(log) { this.log = log || (() => {}); this.q = []; }
  async connect() {
    this.dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'CC700' }], optionalServices: [SERVICE] });
    this.dev.addEventListener('gattserverdisconnected', () => this.log('disconnected'));
    const srv = await (await this.dev.gatt.connect()).getPrimaryService(SERVICE);
    this.ch = {};
    for (const u of CHARS) {
      try {
        const c = await srv.getCharacteristic(u); this.ch[u] = c;
        const pr = c.properties; this.log('char ' + u.slice(4, 8) + ' props: ' + ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter(k => pr[k]).join(','));
        if (c.properties.notify || c.properties.indicate) { await c.startNotifications(); c.addEventListener('characteristicvaluechanged', e => this.onNote(u, new Uint8Array(e.target.value.buffer))); }
      } catch (e) { this.log('char ' + u.slice(4, 8) + ': ' + e.message); }
    }
    // find the command channel: the one that answers the hello
    for (const u of Object.keys(this.ch)) {
      if (!this.ch[u].properties.write && !this.ch[u].properties.writeWithoutResponse) continue;
      try {
        const r = await this.cmdOn(u, [0x80, 0xf1, 0x01, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0], x => x[0] === 0xb0 && x[1] === 0xf5, 1500);
        if (r) { this.cmd = u; break; }
      } catch (e) { this.log('hello on ' + u.slice(4, 8) + ': ' + e.message); }
    }
    if (!this.cmd) throw new Error('CC700 did not answer');
    this.data = Object.keys(this.ch).find(u => u !== this.cmd && (this.ch[u].properties.writeWithoutResponse || this.ch[u].properties.write));
    this.log('connected: ' + this.dev.name + ' cmd=' + this.cmd.slice(4, 8) + ' data=' + (this.data || '?').slice(4, 8));
  }
  onNote(u, v) { this.log('<- ' + u.slice(4, 8) + ' ' + hex(v).slice(0, 80)); this.q.push([u, v]); this.wake?.(); }
  async wait(pred, ms) {          // wakes on each notification (no 20 ms poll step: one ack per 10 packets)
    const end = Date.now() + ms;
    for (;;) {
      const i = this.q.findIndex(([u, v]) => pred(v, u)); if (i >= 0) return this.q.splice(i, 1)[0][1];
      const left = end - Date.now(); if (left <= 0) return null;
      await new Promise(r => { this.wake = r; setTimeout(r, left); });
      this.wake = null;
    }
  }
  async write(u, b) {
    this.log('-> ' + u.slice(4, 8) + ' ' + hex(b).slice(0, 80)); const c = this.ch[u], v = new Uint8Array(b);
    // 3 Dec: a browser without the newer write calls (Web Bluetooth browsers on iOS, e.g. Bluefy) uses writeValue
    if (!c.writeValueWithoutResponse || !c.writeValueWithResponse) return c.writeValue(v);
    if (c.properties.writeWithoutResponse) { try { return await c.writeValueWithoutResponse(v); } catch (e) { if (!c.properties.write) throw e; this.log('retry with response: ' + e.message); } }
    return c.writeValueWithResponse(v);
  }
  async cmdOn(u, b, pred, ms = 3000) { this.q = []; await this.write(u, b); return this.wait(pred, ms); }
  async routeList() {                         // route files on the device
    // answer: b0f5 0142 06 <count> 00 01 01 <name>\0<name>\0...; keep clean names only
    const r = await this.cmdOn(this.cmd, [0xb0, 0xf1, 0x01, 0x42, 0x06], v => v[2] === 0x01 && v[3] === 0x42);
    if (!r || r.length<9 || r[4]!==6) return null;
    const names = new TextDecoder('latin1').decode(r.slice(9)).split('\0').filter(n => /^route_[^\x00-\x1f/]+\.bin$/.test(n));
    if (names.length!==r[5]) return null;
    this.log('route files on device: ' + JSON.stringify(names));
    return names;
  }
  // one lost ack must not lose the route: the device CRC-checks TMP/TEMP_<name> before it moves it into NAVIGATION,
  // so a failed attempt never becomes a route. Retry the whole transfer (known commands only).
  // 2 Dec: the unit keeps the part of a failed transfer (TMP/TEMP_<name>, "continue trans") and appends a restart to it:
  // the size check then fails. So a retry sends under a new name: the 8 digits + 1 (route_12022217 -> route_12022218; route_x_2.bin stayed out of the menu); the result is the name the unit keeps.
  async sendFile(name, file, ts, onProgress, tries = 3, existing = []) {
    if (!/^route_\d{8}\.bin$/.test(name)) throw Error('Invalid route filename');
    const used=new Set(existing);
    let id=Number(name.slice(6,14));
    for (let t = 1; ; t++) {
      let as;
      do {
        as='route_'+String(id).padStart(8,'0')+'.bin';
        id=(id+1)%100000000;
      } while(used.has(as));
      used.add(as);
      const prog = onProgress && ((bytes, total) => onProgress(bytes, total, t));   // t: the attempt; a retry starts at 0 bytes
      try { await this.sendOnce(as, file, ts, prog, t === 1 ? WINDOW : 1); return as; }   // a retry waits for each ack
      catch (e) { if (t >= tries || !this.dev.gatt.connected) throw e; this.log(`attempt ${t} failed: ${e.message}; retry`); await sleep(2000); }
    }
  }
  async sendOnce(name, file, ts, onProgress, window = WINDOW) {
    const size = PACKET, n = Math.ceil(file.length / size), crc = crc16xmodem(file), t0 = Date.now();
    const ok = v => v[0] === 0xb0 && v[1] === 0xf5;
    if (!await this.cmdOn(this.cmd, [0xb0, 0xf2, 0x01, 0x24, 0x01, 0, 0, 0, 0, 0x01, 0x00, ...le(ts, 4), 0, 0, 0, 0, 0, 0], ok)) throw new Error('no answer to begin');
    const info = [0xb0, 0xf2, 0x01, 0x25, 0x06, 0, 0, 0, 0, 0, 0, ...le(file.length, 4), ...le(n, 2), ...le(crc, 2), 0, 0, 0, 0, ...new TextEncoder().encode(name)];
    const r = await this.cmdOn(this.cmd, info, ok); if (!r) throw new Error('no answer to file info');
    const pending = [];                         // ack windows sent, ack not yet seen
    for (let s = 1; s <= n; s++) {
      const part = file.subarray((s - 1) * size, s * size);
      await this.write(this.data, [0xb0, 0xf2, 0x01, 0x26, ...le(s, 2), ...le(part.length, 2), ...part]);
      if (s % 10 === 0 || s === n) {
        pending.push(s);
        while (pending.length >= window || (s === n && pending.length)) {
          // 2 Dec: an ack covers every packet before it. Unit log: it got packet 270 and acked it, the page waited for
          // the lost ack of 260 and the unit stopped after 4 s. So any ack >= w counts and clears the older windows.
          const w = pending[0], a = await this.wait(v => v[0] === 0xb0 && v[1] === 0xf4 && (v[4] | v[5] << 8) >= w && (v[4] | v[5] << 8) <= s, 5000);
          if (!a) throw new Error('no ack for packet ' + w);
          const got = a[4] | a[5] << 8; while (pending.length && pending[0] <= got) pending.shift();
          onProgress && onProgress(Math.min(file.length, got * size), file.length);   // bytes the unit acked
        }
      }
    }
    if (!await this.cmdOn(this.cmd, [0xb0, 0xf2, 0x01, 0x24, 0x02, 0, 0, 0, 0, 0x01, 0x02, ...le(ts, 4), 0, 0, 0, 0, 0, 0], ok)) throw new Error('no answer to end');
    const sec = (Date.now() - t0) / 1000;
    this.log(`file sent: ${name} ${file.length} bytes, crc ${crc.toString(16)}, packet ${size} B, ${sec.toFixed(1)} s, ${(file.length / 1024 / sec).toFixed(1)} KB/s`);
  }
  disconnect() { this.dev && this.dev.gatt.disconnect(); }
}

// js/ble.js sendOnce with a fake unit: every packet arrives in order, each ack window is waited for, and two windows
// are in flight (WINDOW = 2); window 1 sends no packet past an unacked window; an ack covers the packets before it;
// no ack at all fails the send.
import assert from 'node:assert/strict';
import {CC700, WINDOW, PACKET} from '../js/ble.js';

function fake({drop = () => false, size = PACKET} = {}) {
  const d = new CC700(), got = [], bytes = [], CMD = 'c', DATA = 'd';
  let unacked = 0, maxAhead = 0;
  d.cmd = CMD; d.data = DATA; d.ch = {[CMD]: {}, [DATA]: {}};
  d.write = async (u, b) => {
    if (u === CMD) { setTimeout(() => d.onNote(CMD, new Uint8Array([0xb0, 0xf5, 1, b[3]])), 1); return; }
    const s = b[4] | b[5] << 8, len = b[6] | b[7] << 8; got.push(s); bytes.push(...b.slice(8, 8 + len)); unacked++;
    if (s % 10 === 0 || len < size) {
      maxAhead = Math.max(maxAhead, unacked);
      if (!drop(s)) setTimeout(() => { unacked = Math.max(0, unacked - 10); d.onNote(DATA, new Uint8Array([0xb0, 0xf4, 1, 0x26, s & 255, s >> 8])); }, 3);
    }
  };
  d.log = () => {};
  return {d, got, bytes, ahead: () => maxAhead};
}
const file = new Uint8Array(PACKET * 95 + 17).map((_, i) => i);   // 96 packets, the last one short
let pass = 0; const test = async (name, f) => { await f(); pass++; console.log('ok', name); };

await test('two windows in flight, every packet once and in order', async () => {
  const f = fake(), prog = [];
  await f.d.sendOnce('route_1.bin', file, 1, (i, n) => prog.push(i));
  assert.equal(WINDOW, 2);
  assert.deepEqual(f.got, Array.from({length: 96}, (_, i) => i + 1));
  assert.deepEqual(prog, [10, 20, 30, 40, 50, 60, 70, 80, 90].map(i => i * PACKET).concat(file.length));   // acked bytes
  assert.ok(f.ahead() > 10 && f.ahead() <= 20, String(f.ahead()));
});
await test('sendFile starts with 200 B and two windows', async () => {
  const f = fake({size: 200});
  await f.d.sendFile('route_12131630.bin', file, 1);
  assert.ok(f.ahead() > 10);
  assert.equal(PACKET, 200);
  assert.equal(f.got.length, Math.ceil(file.length / 200));
  assert.deepEqual(Uint8Array.from(f.bytes), file);
});
await test('window 1 waits for each ack', async () => {
  const f = fake();
  await f.d.sendOnce('route_1.bin', file, 1, null, 1);
  assert.ok(f.ahead() <= 10, String(f.ahead()));
});
await test('a lost ack is covered by the next one (2 Dec unit log: ack 260 lost, ack 270 came)', async () => {
  const f = fake({drop: s => s === 30}), prog = [];
  await f.d.sendOnce('route_1.bin', file, 1, (i, n) => prog.push(i));
  assert.deepEqual(f.got, Array.from({length: 96}, (_, i) => i + 1));
  assert.ok(!prog.includes(30 * PACKET) && prog.includes(40 * PACKET));
});
await test('no ack at all from a packet on fails the send', async () => {
  const f = fake({drop: s => s >= 30});
  await assert.rejects(f.d.sendOnce('route_1.bin', file, 1, null), /no ack for packet 30/);
});
await test('write: writeValueWithoutResponse where the browser has it; writeValue where it has only the old call', async () => {
  const calls = [], d = new CC700();
  d.ch = {
    newer: {properties: {writeWithoutResponse: true, write: true}, writeValueWithoutResponse: async () => calls.push('without'),
      writeValueWithResponse: async () => calls.push('with'), writeValue: async () => calls.push('old')},
    older: {properties: {writeWithoutResponse: true, write: true}, writeValue: async () => calls.push('old')},
  };
  await d.write('newer', [1]); await d.write('older', [1]);
  assert.deepEqual(calls, ['without', 'old']);
});

await test('same-minute send and retry skip occupied names without extra list requests',async()=>{
  const d=new CC700(), names=[];
  d.dev={gatt:{connected:true}};
  d.sendOnce=async name=>{names.push(name);if(names.length===1)throw Error('lost ack');};
  const last=await d.sendFile('route_99999999.bin',file,1,null,2,['route_99999999.bin','route_00000001.bin']);
  assert.deepEqual(names,['route_00000000.bin','route_00000002.bin']);
  assert.equal(last,names.at(-1));
});
await test('list timeout and truncated listings differ from empty storage',async()=>{
  const d=new CC700();
  for(const [reply,expected] of [[null,null],[[176,245,1,66,6,1,0,1,1],null],[[176,245,1,66,6,0,0,1,1],[]]]){
    d.cmdOn=async()=>reply && Uint8Array.from(reply);
    assert.deepEqual(await d.routeList(),expected);
  }
});
console.log(`${pass} pass`);

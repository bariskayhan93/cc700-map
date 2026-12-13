// Bike rule (24 Nov, owner): one rule for the far map and the way-back graph. NRW: firm tracks are allowed (LFoG § 2,
// LNatSchG § 57); ways a rider would not take are cut (driveways, private, motorways, trails).
import assert from 'node:assert/strict';
import {bikeWay, bikeWayPolicy} from '../js/recovery_graph.js';
const ok = n => console.log('PASS ' + n);
const forest = [{highway: 'track', tracktype: 'grade2', surface: 'compacted'}, {highway: 'track', tracktype: 'grade3', surface: 'compacted', motor_vehicle: 'agricultural'},
  {highway: 'track', tracktype: 'grade2', surface: 'pebblestone'}, {highway: 'track', tracktype: 'grade2', surface: 'fine_gravel'}];
for (const t of forest) assert.equal(bikeWay(t), 'ride', JSON.stringify(t));
ok('the 21 Nov forest tracks are ways to ride');
for (const [t, want] of [
  [{highway: 'residential'}, 'ride'], [{highway: 'service'}, 'ride'], [{highway: 'cycleway'}, 'ride'], [{highway: 'primary'}, 'ride'],
  [{highway: 'trunk'}, 'ride'], [{highway: 'trunk', motorroad: 'yes'}, null], [{highway: 'motorway'}, null], [{highway: 'motorway_link'}, null],
  [{highway: 'service', service: 'driveway'}, null], [{highway: 'service', service: 'parking_aisle'}, null],
  [{highway: 'residential', access: 'private'}, null], [{highway: 'track', access: 'agricultural', bicycle: 'yes'}, 'ride'],
  [{highway: 'residential', access: 'destination'}, 'ride'], [{highway: 'residential', bicycle: 'no'}, null], [{highway: 'secondary', bicycle: 'use_sidepath'}, null],
  [{highway: 'footway'}, null], [{highway: 'footway', bicycle: 'yes'}, 'ride'], [{highway: 'path', surface: 'compacted'}, 'exit'],
  [{highway: 'path', bicycle: 'designated'}, 'ride'], [{highway: 'path', bicycle: 'yes', 'mtb:scale': '3'}, null],
  [{highway: 'track', tracktype: 'grade4'}, 'exit'], [{highway: 'track'}, 'exit'], [{highway: 'path'}, 'exit'], [{highway: 'bridleway'}, 'exit'],
  [{highway: 'track', tracktype: 'grade2', smoothness: 'horrible'}, null], [{highway: 'path', informal: 'yes'}, null], [{highway: 'steps'}, null],
  [{highway: 'construction'}, null], [{highway: 'pedestrian', area: 'yes'}, null], [{highway: 'cycleway', bicycle: 'dismount'}, null]]) assert.equal(bikeWay(t), want, JSON.stringify(t));
ok('allowed, cut and exit classes');
assert.deepEqual(bikeWayPolicy({highway: 'track', tracktype: 'grade2'}), {forward: true, backward: true});
assert.equal(bikeWayPolicy({highway: 'track'}).exit, true);
assert.deepEqual(bikeWayPolicy({highway: 'residential', oneway: 'yes'}), {forward: true, backward: false});
assert.equal(bikeWayPolicy({highway: 'service', service: 'driveway'}).reason, 'not-for-riding');
ok('graph policy: firm track both ways, untagged track exit only, one-way kept, driveway out');
const street = {highway:'residential', oneway:'yes'};
assert.deepEqual(bikeWayPolicy({...street,'oneway:bicycle':'no'}), {forward:true,backward:true});
assert.deepEqual(bikeWayPolicy({...street,'oneway:bicycle':'no','bicycle:forward':'no'}), {forward:false,backward:true});
assert.equal(bikeWayPolicy({...street,'bicycle:conditional':'no @ (Mo)'}).reason,'conditional-access');
assert.equal(bikeWayPolicy({highway:'track',oneway:'yes'}).backward,false);
assert.equal(bikeWay({...street,bicycle:'private'}),null);
assert.equal(bikeWay({highway:'track',tracktype:'grade2',access:'forestry',bicycle:'official'}),'ride');
assert.equal(bikeWayPolicy({highway:'track',tracktype:'grade2','vehicle:forward':'no'}).forward,false);
assert.equal(bikeWayPolicy({highway:'cycleway','access:backward':'private'}).backward,false);
assert.equal(bikeWayPolicy({highway:'cycleway','vehicle:backward':'no','bicycle:backward':'yes'}).backward,true);
// 13 Dec review: optional_sidepath (road use is legal) and destination stay ways to ride, in both directions;
// they do not open a way with a closed access tag.
assert.equal(bikeWay({highway:'secondary',bicycle:'optional_sidepath'}),'ride');
assert.equal(bikeWay({highway:'residential',bicycle:'destination'}),'ride');
assert.deepEqual(bikeWayPolicy({highway:'secondary',bicycle:'optional_sidepath'}),{forward:true,backward:true});
assert.equal(bikeWay({highway:'service',access:'private',bicycle:'destination'}),null);
assert.equal(bikeWay({highway:'secondary',bicycle:'use_sidepath'}),null);
ok('optional_sidepath and destination are ways to ride');
// Option B (13 Dec, owner): the far map draws destination streets; Way Back does not ride through them (ways and nodes).
for (const t of [{highway:'residential',bicycle:'destination'},{highway:'residential',access:'destination'},{highway:'residential',vehicle:'destination'},
  {highway:'residential','bicycle:forward':'destination'}]) {
  assert.equal(bikeWay(t),'ride',JSON.stringify(t));
  const p=bikeWayPolicy(t); assert.ok(p.reason||!p.forward,JSON.stringify(t));
}
assert.equal(bikeWayPolicy({highway:'residential',access:'destination'}).reason,'destination-only');
assert.deepEqual(bikeWayPolicy({highway:'residential',access:'destination',bicycle:'yes'}),{forward:true,backward:true});
assert.deepEqual(bikeWayPolicy({highway:'residential',motor_vehicle:'destination'}),{forward:true,backward:true});
ok('destination: drawn on the far map, not a Way Back street (option B)');

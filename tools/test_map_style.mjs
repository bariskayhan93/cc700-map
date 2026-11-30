import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rgb565,mapColor} from '../js/map_style.js';
test('display colors use RGB565 channel precision',()=>{
 assert.equal(rgb565('#ffffff'),'#ffffff');assert.equal(rgb565('#000000'),'#000000');
 assert.equal(rgb565('#0b4fb3'),'#084db5');assert.equal(rgb565(rgb565('#72b8f2')),rgb565('#72b8f2'));
});
test('the unit palette changes water, paths and cycleways and keeps roads and land',()=>{
 for(const [c,u] of [['#2f7fcf','#378b98'],['#72b8f2','#82cbd5'],['#5a3b20','#66615a'],['#0b4fb3','#7040b0']])assert.equal(mapColor(c),rgb565(u));
 for(const c of ['#d4d4d4','#a2d683','#3d4146','#ffffff','#6b4a2b'])assert.equal(mapColor(c),rgb565(c));
});

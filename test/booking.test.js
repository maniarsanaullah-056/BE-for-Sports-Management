import assert from 'node:assert/strict';
import { test } from 'node:test';
import {allowedTransition,local,normalizePhone,openFor,slotStarts} from '../src/booking/rules.js';
const at=x=>new Date(x);
test('hourly windows use the venue timezone, require complete duration, and reject past slots',()=>{
  const space={hours:[{day:5,start:19,end:21}]}, zone='Asia/Karachi', from=at('2026-12-25T14:00:00.000Z');
  assert.equal(local(from,zone).hour,19);
  assert.equal(openFor(space,zone,from,2,at('2026-12-21T00:00:00.000Z')),true);
  assert.equal(openFor(space,zone,from,3,at('2026-12-21T00:00:00.000Z')),false);
  assert.equal(openFor(space,zone,from,2,at('2026-12-25T14:01:00.000Z')),false);
  assert.notDeepEqual(slotStarts(from,2),slotStarts(at('2026-12-25T16:00:00.000Z'),1));
});
test('early completion and invalid transitions are blocked',()=>{
  const b={endUtc:at('2026-12-25T16:00:00.000Z'),expiresAt:at('2026-12-21T00:30:00.000Z')};
  assert.equal(allowedTransition('confirmed','completed',b,at('2026-12-23T12:00:00.000Z')),false);
  assert.equal(allowedTransition('confirmed','completed',b,at('2026-12-25T15:59:59.999Z')),false);
  assert.equal(allowedTransition('confirmed','completed',b,b.endUtc),true);
  assert.equal(allowedTransition('cancelled','completed',b,b.endUtc),false);
  assert.equal(allowedTransition('pending','confirmed',b,b.expiresAt),false);
});
test('guest phone normalization preserves matching across common Pakistan formats',()=>{
  assert.equal(normalizePhone('0300-1234567'),'+923001234567');
  assert.equal(normalizePhone('0092 300 1234567'),'+923001234567');
  assert.throws(()=>normalizePhone('abc'),/valid phone/);
});

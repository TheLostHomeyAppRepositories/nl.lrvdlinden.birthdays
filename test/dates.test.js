'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../lib/dates');

const leap = { id: 'l', name: 'Lea Leap', dateOfBirth: '2000-02-29' };

test('29 February is celebrated on 28 February or 1 March in non-leap years', () => {
  assert.equal(d.occursOn(leap, { year: 2027, month: 2, day: 28 }, 'feb28'), true);
  assert.equal(d.occursOn(leap, { year: 2027, month: 3, day: 1 }, 'feb28'), false);
  assert.equal(d.occursOn(leap, { year: 2027, month: 3, day: 1 }, 'mar1'), true);
  assert.equal(d.occursOn(leap, { year: 2028, month: 2, day: 29 }, 'feb28'), true);
  assert.equal(d.occursOn(leap, { year: 2028, month: 2, day: 28 }, 'feb28'), false);
  assert.equal(d.yearsOn(leap, { year: 2027, month: 2, day: 28 }, 'feb28'), 27);
  assert.equal(d.yearsOn(leap, { year: 2027, month: 2, day: 27 }, 'feb28'), 26);
});

test('next occurrence wraps the year and gives the age they turn', () => {
  const p = { name: 'Jan', dateOfBirth: '1980-01-05' };
  const next = d.nextOccurrence(p, { year: 2026, month: 12, day: 31 });
  assert.deepEqual([next.date, next.daysUntil, next.turning], ['2027-01-05', 5, 47]);
  const today = d.nextOccurrence(p, { year: 2027, month: 1, day: 5 });
  assert.deepEqual([today.daysUntil, today.turning], [0, 47]);
  assert.equal(d.nextOccurrence({ ...p, isBaby: true }, { year: 2026, month: 12, day: 31 }).turning, null);
});

test('upcoming sorts by next occurrence and can skip paused persons', () => {
  const persons = [
    { id: 'a', name: 'A', dateOfBirth: '1990-03-01' },
    { id: 'b', name: 'B', dateOfBirth: '1990-01-02', paused: true },
    { id: 'c', name: 'C', dateOfBirth: '1990-01-10' }
  ];
  const today = { year: 2027, month: 1, day: 1 };
  assert.deepEqual(d.upcoming(persons, today).map(e => e.person.id), ['b', 'c', 'a']);
  assert.deepEqual(d.upcoming(persons, today, 'feb28', { includePaused: false }).map(e => e.person.id), ['c', 'a']);
});

test('milestones', () => {
  assert.deepEqual([1, 18, 21, 10, 25, 50, 65].map(d.isMilestone), [true, true, true, true, true, true, true]);
  assert.deepEqual([0, 2, 17, 19, 22, 51, null, '', 'x'].map(d.isMilestone), [false, false, false, false, false, false, false, false, false]);
});

test('message placeholders in English and Dutch', () => {
  const ctx = { name: 'Anna de Vries', firstName: 'Anna', age: 40, category: 'Familie', days: 0 };
  assert.equal(d.formatMessage('Happy birthday {firstname}, {age} years! ({category})', ctx), 'Happy birthday Anna, 40 years! (Familie)');
  assert.equal(d.formatMessage('Gefeliciteerd {Voornaam}, {leeftijd} jaar {naam}', ctx), 'Gefeliciteerd Anna, 40 jaar Anna de Vries');
  assert.equal(d.formatMessage('Hoi {onbekend}', ctx), 'Hoi {onbekend}');
  assert.equal(d.formatMessage('Hello {firstname}', { ...ctx, firstName: '' }), 'Hello');
  assert.equal(d.formatMessage('', ctx), '');
});

test('event type and pause defaults keep old persons working', () => {
  assert.equal(d.eventTypeOf({}), 'birthday');
  assert.equal(d.eventTypeOf({ eventType: 'bogus' }), 'birthday');
  assert.equal(d.eventTypeOf({ eventType: 'anniversary' }), 'anniversary');
  assert.equal(d.isPaused({}), false);
  assert.equal(d.isPaused({ paused: true }), true);
});

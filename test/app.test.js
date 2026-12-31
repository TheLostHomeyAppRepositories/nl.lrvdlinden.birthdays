'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHomey } = require('./helpers/homey-mock');
const Birthdays = require('../app');

// Amsterdam is UTC+1 in winter and UTC+2 in summer
const at = iso => new Date(iso).getTime();

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

async function start(t, { now, persons, settings = {}, flows = {}, language = 'nl' }) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: at(now) });
  const env = createHomey({ settings: { persons, icalSources: [], ...settings }, language });
  const app = new Birthdays(env.homey);
  // Flows exist before the app starts, as on a real Homey
  for (const [id, list] of Object.entries(flows)) env.homey.flow.getTriggerCard(id).flows = list;
  const advance = async ms => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) { t.mock.timers.tick(1000); await flush(); }
  };
  // onInit waits for the first minute check, which pauses between persons: let the clock run until it is done
  let ready = false;
  app.onInit().then(() => { ready = true; });
  for (let i = 0; i < 120 && !ready; i++) await advance(1000);
  assert.ok(ready, 'onInit finished');
  return { app, env, advance };
}

const people = [
  { id: '1', name: 'Brian Dack', dateOfBirth: '1958-10-09', message: 'Happy birthday {firstname}! {age} today', imageUrl: '' },
  { id: '2', name: 'Harrie Rus', dateOfBirth: '1943-10-09', message: 'Gefeliciteerd', imageUrl: 'https://example.com/card.png', category: 'Familie' },
  { id: '3', name: 'Maria Migchelbrink', dateOfBirth: '1954-10-09', message: '' },
  { id: '4', name: 'Paused Pete', dateOfBirth: '1970-10-09', paused: true },
  { id: '5', name: 'Jan & Els', dateOfBirth: '2001-10-09', eventType: 'anniversary' },
  { id: '6', name: 'Lea Leap', dateOfBirth: '2000-02-29' },
  { id: '7', name: 'Night Owl', dateOfBirth: '1990-01-03' }
];

test('every birthday person of the day triggers once, paused persons do not, other event types use the event card', async (t) => {
  const { env, advance } = await start(t, {
    now: '2026-10-09T06:58:30Z', // 08:58:30 Amsterdam
    persons: people,
    flows: {
      'birthday-today': [{ run_at: '09:00' }],
      'event-today': [{ run_at: '09:00', event_type: { id: 'anniversary' } }],
      'category-birthday-today': [{ run_at: '09:00', category: { id: 'familie' } }]
    }
  });
  await advance(4 * 60 * 1000);
  const birthday = env.runs.filter(r => r.card === 'birthday-today').map(r => r.tokens.name);
  assert.deepEqual(birthday.sort(), ['Brian Dack', 'Harrie Rus', 'Maria Migchelbrink']);
  assert.deepEqual(env.runs.filter(r => r.card === 'event-today').map(r => r.tokens.name), ['Jan & Els']);
  assert.deepEqual(env.runs.filter(r => r.card === 'category-birthday-today').map(r => r.tokens.name), ['Harrie Rus']);
  assert.ok(env.runs.every(r => r.tokens.name !== 'Paused Pete'));

  const brian = env.runs.find(r => r.tokens.name === 'Brian Dack').tokens;
  assert.equal(brian.message, 'Happy birthday Brian! 68 today');
  assert.equal(brian.first_name, 'Brian');
  assert.equal(brian.imageUrl, '');
  assert.equal(brian.has_image, false);
  assert.equal(brian.event_type, 'Verjaardag');
  const harrie = env.runs.find(r => r.tokens.name === 'Harrie Rus').tokens;
  assert.equal(harrie.has_image, true);
  assert.equal(harrie.age, 83);
  const anniversary = env.runs.find(r => r.card === 'event-today').tokens;
  assert.equal(anniversary.age, 25);
  assert.equal(anniversary.is_milestone, true);
});

test('no timeline notifications at start-up', async (t) => {
  const { env } = await start(t, { now: '2026-10-09T06:58:30Z', persons: people });
  assert.deepEqual(env.notifications, []);
});

test('triggers fire between 00:01 and 01:00 (issue #18)', async (t) => {
  const { env, advance } = await start(t, {
    now: '2027-01-02T23:29:30Z', // 00:29:30 on 3 January Amsterdam
    persons: people,
    flows: { 'birthday-today': [{ run_at: '00:30' }] }
  });
  await advance(2 * 60 * 1000);
  assert.deepEqual(env.runs.map(r => r.tokens.name), ['Night Owl']);
});

test('29 February birthday triggers on 28 February in 2027, or on 1 March when chosen', async (t) => {
  const feb = await start(t, { now: '2027-02-28T07:59:30Z', persons: people, flows: { 'birthday-today': [{ run_at: '09:00' }] } });
  await feb.advance(2 * 60 * 1000);
  assert.deepEqual(feb.env.runs.map(r => [r.tokens.name, r.tokens.age]), [['Lea Leap', 27]]);
  t.mock.timers.reset();

  const mar = await start(t, { now: '2027-02-28T07:59:30Z', persons: people, settings: { leapDayMode: 'mar1' }, flows: { 'birthday-today': [{ run_at: '09:00' }] } });
  await mar.advance(2 * 60 * 1000);
  assert.deepEqual(mar.env.runs, []);
});

test('reminder X days before, only for flows with that time and day count', async (t) => {
  const { env, advance } = await start(t, {
    now: '2026-10-02T06:59:30Z', // 08:59:30 on 2 October, 7 days before 9 October
    persons: people,
    flows: { 'birthday-upcoming': [{ run_at: '09:00', days: 7, event_type: { id: 'birthday' } }, { run_at: '09:00', days: 3, event_type: { id: 'any' } }] }
  });
  await advance(2 * 60 * 1000);
  const names = env.runs.map(r => r.tokens.name).sort();
  assert.deepEqual(names, ['Brian Dack', 'Harrie Rus', 'Maria Migchelbrink']);
  const run = env.runs.find(r => r.tokens.name === 'Brian Dack');
  assert.equal(run.tokens.days, 7);
  assert.equal(run.tokens.date, '9 oktober');
  assert.equal(run.tokens.age, 68); // the age they turn
});

test('built-in notification once per day at the chosen time, with today and in advance', async (t) => {
  const { env, advance } = await start(t, {
    now: '2026-10-08T05:59:00Z', // 07:59 on 8 October
    persons: [...people, { id: '8', name: 'Oct Eight', dateOfBirth: '1996-10-08' }],
    settings: { notifyEnabled: true, notifyTime: '08:00', notifyDaysBefore: 1 }
  });
  await advance(3 * 60 * 1000);
  assert.equal(env.notifications.length, 1);
  assert.match(env.notifications[0], /^Vandaag: 🎂 Oct Eight \(30\) · Morgen: /);
  assert.match(env.notifications[0], /Brian Dack \(68\)/);
  assert.match(env.notifications[0], /💍 Jan & Els \(25 jaar\)/);
  assert.doesNotMatch(env.notifications[0], /Paused Pete/);
});

test('conditions and the next-birthday action', async (t) => {
  const { env } = await start(t, { now: '2026-12-31T10:00:00Z', persons: people, language: 'en' });
  const cond = id => env.cards.condition[id].runListener;
  const action = id => env.cards.action[id].runListener;
  assert.equal(await cond('birthday-within-days')({ days: 2 }), false);
  assert.equal(await cond('birthday-within-days')({ days: 3 }), true);
  assert.equal(await cond('is-milestone-age')({ age: 50 }), true);
  assert.equal(await cond('is-milestone-age')({ age: 51 }), false);
  assert.equal(await cond('has-card-image')({ imageUrl: '' }), false);
  assert.equal(await cond('has-card-image')({ imageUrl: 'https://' }), false);
  assert.equal(await cond('has-card-image')({ imageUrl: 'https://example.com/a.png' }), true);
  const next = await action('get-next-birthday')({ event_type: { id: 'birthday' } });
  assert.deepEqual([next.name, next.days, next.age, next.date], ['Night Owl', 3, 37, '3 January']);
  const anniversary = await action('get-next-birthday')({ event_type: { id: 'anniversary' } });
  assert.equal(anniversary.name, 'Jan & Els');
  await assert.rejects(action('temporary-image')({ imageUrl: '' }), /No image URL entered/);
});

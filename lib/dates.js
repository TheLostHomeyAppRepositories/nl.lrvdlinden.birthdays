'use strict';

/**
 * Pure date helpers for Birthdays (v2.1.7).
 * Shared by app.js, the widgets and the tests. No Homey dependencies.
 *
 * Person model (settings key "persons"):
 *   id, name, dateOfBirth "YYYY-MM-DD", isBaby (ignore birth year), mobile, mobile2,
 *   message (may contain placeholders), category, imageUrl ('' = no card),
 *   eventType: 'birthday' (default) | 'anniversary' | 'memorial' | 'other',
 *   paused: boolean (no triggers or notifications while true)
 */

const EVENT_TYPES = ['birthday', 'anniversary', 'memorial', 'other'];
const LEAP_DAY_MODES = ['feb28', 'mar1'];

function pad(value) {
  return String(value).padStart(2, '0');
}

function isLeapYear(year) {
  const y = Number(year);
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function eventTypeOf(person) {
  return person && EVENT_TYPES.includes(person.eventType) ? person.eventType : 'birthday';
}

function isPaused(person) {
  return !!(person && person.paused === true);
}

/** The month-day ("MM-DD") on which the person's event is celebrated in the given year. */
function celebrationMonthDay(person, year, leapDayMode = 'feb28') {
  const birth = parseDate(person && person.dateOfBirth);
  if (!birth) return null;
  if (birth.month === 2 && birth.day === 29 && !isLeapYear(year)) {
    return leapDayMode === 'mar1' ? '03-01' : '02-28';
  }
  return `${pad(birth.month)}-${pad(birth.day)}`;
}

/** True when the person's event falls on the given date parts ({ year, month, day }). */
function occursOn(person, dateParts, leapDayMode = 'feb28') {
  const monthDay = `${pad(dateParts.month)}-${pad(dateParts.day)}`;
  return celebrationMonthDay(person, Number(dateParts.year), leapDayMode) === monthDay;
}

/** Number of years completed on the given date (age, or years married for an anniversary). */
function yearsOn(person, dateParts, leapDayMode = 'feb28') {
  const birth = parseDate(person && person.dateOfBirth);
  if (!birth || (person && person.isBaby)) return null;
  const year = Number(dateParts.year);
  const celebration = celebrationMonthDay(person, year, leapDayMode);
  const today = `${pad(dateParts.month)}-${pad(dateParts.day)}`;
  const years = year - birth.year - (today < celebration ? 1 : 0);
  return years >= 0 ? years : null;
}

function toUtcDays(year, month, day) {
  return Math.floor(Date.UTC(Number(year), Number(month) - 1, Number(day)) / 86400000);
}

function addDays(dateParts, days) {
  const date = new Date(Date.UTC(Number(dateParts.year), Number(dateParts.month) - 1, Number(dateParts.day) + days));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/**
 * Next occurrence on or after today.
 * Returns { year, month, day, date: 'YYYY-MM-DD', daysUntil, turning } or null.
 * turning = the age (or years) the person reaches on that day; null when the year is unknown.
 */
function nextOccurrence(person, todayParts, leapDayMode = 'feb28') {
  const birth = parseDate(person && person.dateOfBirth);
  if (!birth) return null;
  const todayDays = toUtcDays(todayParts.year, todayParts.month, todayParts.day);
  for (let offset = 0; offset <= 1; offset++) {
    const year = Number(todayParts.year) + offset;
    const [month, day] = celebrationMonthDay(person, year, leapDayMode).split('-').map(Number);
    const daysUntil = toUtcDays(year, month, day) - todayDays;
    if (daysUntil >= 0) {
      const turning = person.isBaby ? null : year - birth.year;
      return {
        year, month, day,
        date: `${year}-${pad(month)}-${pad(day)}`,
        daysUntil,
        turning: turning !== null && turning >= 0 ? turning : null
      };
    }
  }
  return null;
}

/** Persons sorted by their next occurrence (soonest first), each with its occurrence. */
function upcoming(persons, todayParts, leapDayMode = 'feb28', { includePaused = true } = {}) {
  return (Array.isArray(persons) ? persons : [])
    .filter(person => person && (includePaused || !isPaused(person)))
    .map(person => ({ person, next: nextOccurrence(person, todayParts, leapDayMode) }))
    .filter(entry => entry.next)
    .sort((a, b) => a.next.daysUntil - b.next.daysUntil || String(a.person.name || '').localeCompare(String(b.person.name || '')));
}

/** Milestone ages: 1, 18, 21 and every multiple of 5 from 10 onwards. */
function isMilestone(age) {
  const n = Number(age);
  if (!Number.isInteger(n) || n <= 0) return false;
  return n === 1 || n === 18 || n === 21 || (n >= 10 && n % 5 === 0);
}

function firstName(name) {
  const trimmed = String(name || '').trim();
  return trimmed ? trimmed.split(/\s+/)[0] : '';
}

/**
 * Replaces placeholders in a message. Supported (case-insensitive, also in Dutch):
 *   {name} {naam}, {firstname} {voornaam}, {age} {leeftijd}, {category} {categorie}, {days} {dagen}
 * Unknown placeholders are left untouched; a missing value becomes an empty string.
 */
function formatMessage(template, context) {
  const values = {
    name: context.name, naam: context.name,
    firstname: context.firstName, voornaam: context.firstName,
    age: context.age, leeftijd: context.age,
    category: context.category, categorie: context.category,
    days: context.days, dagen: context.days
  };
  return String(template || '').replace(/\{\s*([a-z]+)\s*\}/gi, (match, key) => {
    const lower = key.toLowerCase();
    if (!(lower in values)) return match;
    const value = values[lower];
    return value === null || value === undefined ? '' : String(value);
  }).replace(/[ \t]{2,}/g, ' ').trim();
}

/** Date parts in a time zone: { year, month, day, hour, minute } as numbers. */
function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || 'UTC',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute)
  };
}

module.exports = {
  EVENT_TYPES,
  LEAP_DAY_MODES,
  pad,
  isLeapYear,
  parseDate,
  eventTypeOf,
  isPaused,
  celebrationMonthDay,
  occursOn,
  yearsOn,
  addDays,
  nextOccurrence,
  upcoming,
  isMilestone,
  firstName,
  formatMessage,
  zonedParts
};

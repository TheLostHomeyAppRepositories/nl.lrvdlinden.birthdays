'use strict';

const dates = require('../../lib/dates');

const LOCALES = { en: 'en-GB', nl: 'nl-NL', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', sv: 'sv-SE', no: 'nb-NO', es: 'es-ES', da: 'da-DK', ru: 'ru-RU', pl: 'pl-PL', ko: 'ko-KR', ar: 'ar-SA' };
const COUNTS = [3, 4, 5];
const DEFAULT_COUNT = 3;

function context(homey) {
  const l = homey.i18n.getLanguage();
  return { language: LOCALES[l] ? l : 'en', locale: LOCALES[l] || LOCALES.en, timeZone: homey.clock.getTimezone() || 'UTC' };
}

function countFrom(query) {
  const n = Number.parseInt(query && query.count, 10);
  return COUNTS.includes(n) ? n : DEFAULT_COUNT;
}

module.exports = {
  async getUpcomingBirthdays({ homey, query }) {
    const { language, locale, timeZone } = context(homey);
    const today = dates.zonedParts(new Date(), timeZone);
    const leapDayMode = homey.settings.get('leapDayMode') === 'mar1' ? 'mar1' : 'feb28';
    const count = countFrom(query);
    const persons = homey.settings.get('persons');
    const items = dates.upcoming(persons, today, leapDayMode, { includePaused: false })
      .slice(0, count)
      .map(({ person, next }) => ({
        id: person.id || '',
        name: person.name || '',
        category: person.category || '',
        eventType: dates.eventTypeOf(person),
        isBaby: !!person.isBaby,
        date: next.date,
        month: next.month,
        day: next.day,
        daysUntil: next.daysUntil,
        turning: !person.isBaby && Number.isInteger(next.turning) && next.turning > 0 ? next.turning : null
      }));
    return {
      language,
      locale,
      timeZone,
      today: `${today.year}-${dates.pad(today.month)}-${dates.pad(today.day)}`,
      count,
      items
    };
  }
};

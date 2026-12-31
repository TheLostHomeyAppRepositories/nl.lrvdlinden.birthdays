'use strict';

const dates = require('../../lib/dates');

const LOCALES = { en: 'en-GB', nl: 'nl-NL', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', sv: 'sv-SE', no: 'nb-NO', es: 'es-ES', da: 'da-DK', ru: 'ru-RU', pl: 'pl-PL', ko: 'ko-KR', ar: 'ar-SA' };
const DEFAULT_CARD = 'https://raw.githubusercontent.com/LRvdLinden/Homey_Brands/main/Birthdays/birthday_card.png';

function context(homey) {
  const l = homey.i18n.getLanguage();
  return { language: LOCALES[l] ? l : 'en', locale: LOCALES[l] || LOCALES.en, timeZone: homey.clock.getTimezone() || 'UTC' };
}

function utcDay(y, m, d) {
  return Date.UTC(Number(y), Number(m) - 1, Number(d)) / 86400000;
}

module.exports = {
  async getBirthdaysThisMonth({ homey }) {
    const { language, locale, timeZone } = context(homey);
    // Gregorian date parts in the Homey time zone (independent of the UI locale).
    const now = dates.zonedParts(new Date(), timeZone);
    const leapDayMode = homey.settings.get('leapDayMode') === 'mar1' ? 'mar1' : 'feb28';
    const persons = homey.settings.get('persons');
    // Paused persons are still shown: pausing only stops triggers and notifications.
    const birthdays = (Array.isArray(persons) ? persons : [])
      .map(p => ({ p, md: p ? dates.celebrationMonthDay(p, now.year, leapDayMode) : null }))
      .filter(({ md }) => md && Number(md.slice(0, 2)) === now.month)
      .map(({ p, md }) => {
        const day = Number(md.slice(3, 5));
        return {
          name: p.name || '',
          category: p.category || '',
          message: p.message || '',
          imageUrl: p.imageUrl || DEFAULT_CARD,
          dateOfBirth: p.dateOfBirth,
          day,
          // Age (or years) reached on this month's celebration day.
          age: dates.yearsOn(p, { year: now.year, month: now.month, day }, leapDayMode),
          isBaby: !!p.isBaby,
          eventType: dates.eventTypeOf(p),
          paused: dates.isPaused(p),
          daysUntil: utcDay(now.year, now.month, day) - utcDay(now.year, now.month, now.day)
        };
      })
      .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
    // Force the Gregorian calendar: ar-SA would otherwise give an Islamic month name.
    const month = new Intl.DateTimeFormat(`${locale}-u-ca-gregory`, { timeZone, month: 'long' }).format(new Date());
    return { month, language, locale, timeZone, birthdays };
  }
};

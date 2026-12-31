'use strict';

const dates = require('../../lib/dates');

const LOCALES = { en: 'en-GB', nl: 'nl-NL', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', sv: 'sv-SE', no: 'nb-NO', es: 'es-ES', da: 'da-DK', ru: 'ru-RU', pl: 'pl-PL', ko: 'ko-KR', ar: 'ar-SA' };
const DEFAULT_CARD = 'https://raw.githubusercontent.com/LRvdLinden/Homey_Brands/main/Birthdays/birthday_card.png';

function context(homey) {
  const l = homey.i18n.getLanguage();
  return { language: LOCALES[l] ? l : 'en', locale: LOCALES[l] || LOCALES.en, timeZone: homey.clock.getTimezone() || 'UTC' };
}

module.exports = {
  async getBirthdaysToday({ homey }) {
    const { language, locale, timeZone } = context(homey);
    // Gregorian date parts in the Homey time zone (independent of the UI locale).
    const now = dates.zonedParts(new Date(), timeZone);
    const leapDayMode = homey.settings.get('leapDayMode') === 'mar1' ? 'mar1' : 'feb28';
    const persons = homey.settings.get('persons');
    // Paused persons are still shown: pausing only stops triggers and notifications.
    const birthdays = (Array.isArray(persons) ? persons : [])
      .filter(p => p && dates.occursOn(p, now, leapDayMode))
      .map(p => ({
        name: p.name || '',
        category: p.category || '',
        message: p.message || '',
        // Default card image for display only; the stored setting stays empty.
        imageUrl: p.imageUrl || DEFAULT_CARD,
        age: dates.yearsOn(p, now, leapDayMode),
        isBaby: !!p.isBaby,
        eventType: dates.eventTypeOf(p),
        paused: dates.isPaused(p)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { date: `${dates.pad(now.month)}-${dates.pad(now.day)}`, language, locale, timeZone, birthdays };
  }
};

'use strict';

/**
 * Runtime texts created by the app itself (tokens, notifications, errors) in all 13 Homey languages.
 * Settings pages use locales/*.json; Flow cards use .homeycompose.
 */

const LANGUAGES = ['en', 'nl', 'de', 'fr', 'it', 'sv', 'no', 'es', 'da', 'ru', 'pl', 'ko', 'ar'];

const LOCALES = {
  en: 'en-GB', nl: 'nl-NL', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', sv: 'sv-SE', no: 'nb-NO',
  es: 'es-ES', da: 'da-DK', ru: 'ru-RU', pl: 'pl-PL', ko: 'ko-KR', ar: 'ar-SA'
};

const TEXTS = {
  'event.birthday': { en: 'Birthday', nl: 'Verjaardag', de: 'Geburtstag', fr: 'Anniversaire', it: 'Compleanno', sv: 'Födelsedag', no: 'Bursdag', es: 'Cumpleaños', da: 'Fødselsdag', ru: 'День рождения', pl: 'Urodziny', ko: '생일', ar: 'عيد ميلاد' },
  'event.anniversary': { en: 'Wedding anniversary', nl: 'Trouwdag', de: 'Hochzeitstag', fr: 'Anniversaire de mariage', it: 'Anniversario di matrimonio', sv: 'Bröllopsdag', no: 'Bryllupsdag', es: 'Aniversario de boda', da: 'Bryllupsdag', ru: 'Годовщина свадьбы', pl: 'Rocznica ślubu', ko: '결혼기념일', ar: 'ذكرى الزواج' },
  'event.memorial': { en: 'Memorial day', nl: 'Herdenking', de: 'Gedenktag', fr: 'Commémoration', it: 'Commemorazione', sv: 'Minnesdag', no: 'Minnedag', es: 'Conmemoración', da: 'Mindedag', ru: 'День памяти', pl: 'Rocznica pamięci', ko: '기일', ar: 'ذكرى' },
  'event.other': { en: 'Other', nl: 'Overig', de: 'Sonstiges', fr: 'Autre', it: 'Altro', sv: 'Övrigt', no: 'Annet', es: 'Otro', da: 'Andet', ru: 'Другое', pl: 'Inne', ko: '기타', ar: 'أخرى' },
  'when.today': { en: 'Today', nl: 'Vandaag', de: 'Heute', fr: 'Aujourd’hui', it: 'Oggi', sv: 'Idag', no: 'I dag', es: 'Hoy', da: 'I dag', ru: 'Сегодня', pl: 'Dziś', ko: '오늘', ar: 'اليوم' },
  'when.tomorrow': { en: 'Tomorrow', nl: 'Morgen', de: 'Morgen', fr: 'Demain', it: 'Domani', sv: 'I morgon', no: 'I morgen', es: 'Mañana', da: 'I morgen', ru: 'Завтра', pl: 'Jutro', ko: '내일', ar: 'غدًا' },
  'when.inDays': { en: 'In {n} days', nl: 'Over {n} dagen', de: 'In {n} Tagen', fr: 'Dans {n} jours', it: 'Tra {n} giorni', sv: 'Om {n} dagar', no: 'Om {n} dager', es: 'Dentro de {n} días', da: 'Om {n} dage', ru: 'Через {n} дн.', pl: 'Za {n} dni', ko: '{n}일 후', ar: 'بعد {n} أيام' },
  'error.noUpcoming': { en: 'No upcoming events found', nl: 'Geen komende gebeurtenissen gevonden', de: 'Keine anstehenden Ereignisse gefunden', fr: 'Aucun événement à venir trouvé', it: 'Nessun evento imminente trovato', sv: 'Inga kommande händelser hittades', no: 'Ingen kommende hendelser funnet', es: 'No se encontraron próximos eventos', da: 'Ingen kommende begivenheder fundet', ru: 'Предстоящие события не найдены', pl: 'Nie znaleziono nadchodzących wydarzeń', ko: '예정된 이벤트가 없습니다', ar: 'لم يتم العثور على مناسبات قادمة' },
  'error.noImageUrl': { en: 'No image URL entered', nl: 'Geen afbeeldings-URL ingevuld', de: 'Keine Bild-URL eingetragen', fr: 'Aucune URL d’image saisie', it: 'Nessun URL immagine inserito', sv: 'Ingen bild-URL angiven', no: 'Ingen bilde-URL angitt', es: 'No se ha indicado ninguna URL de imagen', da: 'Ingen billed-URL angivet', ru: 'URL изображения не указан', pl: 'Nie podano URL obrazu', ko: '이미지 URL이 입력되지 않았습니다', ar: 'لم يتم إدخال رابط الصورة' },
  'error.image': { en: 'The image could not be loaded', nl: 'De afbeelding kon niet worden geladen', de: 'Das Bild konnte nicht geladen werden', fr: 'L’image n’a pas pu être chargée', it: 'Impossibile caricare l’immagine', sv: 'Bilden kunde inte laddas', no: 'Bildet kunne ikke lastes inn', es: 'No se pudo cargar la imagen', da: 'Billedet kunne ikke indlæses', ru: 'Не удалось загрузить изображение', pl: 'Nie można załadować obrazu', ko: '이미지를 불러올 수 없습니다', ar: 'تعذر تحميل الصورة' },
  'years': { en: '{n} years', nl: '{n} jaar', de: '{n} Jahre', fr: '{n} ans', it: '{n} anni', sv: '{n} år', no: '{n} år', es: '{n} años', da: '{n} år', ru: '{n} лет', pl: '{n} lat', ko: '{n}년', ar: '{n} سنة' }
};

const EVENT_EMOJI = { birthday: '🎂', anniversary: '💍', memorial: '🕯️', other: '📅' };

function languageOf(homey) {
  const language = homey && homey.i18n && homey.i18n.getLanguage ? homey.i18n.getLanguage() : 'en';
  return LANGUAGES.includes(language) ? language : 'en';
}

function t(language, key, vars = {}) {
  const entry = TEXTS[key];
  if (!entry) return key;
  const text = entry[language] || entry.en;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

module.exports = { LANGUAGES, LOCALES, TEXTS, EVENT_EMOJI, languageOf, t };

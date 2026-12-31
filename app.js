'use strict';

const Homey = require('homey');
const crypto = require('crypto');
const axios = require('axios');
const { parseIcal, mergeSource } = require('./lib/ical');
const dates = require('./lib/dates');
const i18n = require('./lib/i18n');

const USER_AGENT = 'Birthdays-for-Homey/2.1.7';
const MAX_DAYS_AHEAD = 60;

const GLOBAL_TOKEN_TITLES = {
  name: { en: 'Name', nl: 'Naam', de: 'Name', fr: 'Nom', it: 'Nome', sv: 'Namn', no: 'Navn', es: 'Nombre', da: 'Navn', ru: 'Имя', pl: 'Imię', ko: '이름', ar: 'الاسم' },
  mobile: { en: 'Mobile', nl: 'Mobiel', de: 'Mobilnummer', fr: 'Mobile', it: 'Cellulare', sv: 'Mobil', no: 'Mobil', es: 'Móvil', da: 'Mobil', ru: 'Телефон', pl: 'Telefon', ko: '휴대폰', ar: 'الهاتف المحمول' },
  mobile2: { en: 'Mobile 2', nl: 'Mobiel 2', de: 'Mobilnummer 2', fr: 'Mobile 2', it: 'Cellulare 2', sv: 'Mobil 2', no: 'Mobil 2', es: 'Móvil 2', da: 'Mobil 2', ru: 'Телефон 2', pl: 'Telefon 2', ko: '휴대폰 2', ar: 'الهاتف المحمول 2' },
  message: { en: 'Message', nl: 'Bericht', de: 'Nachricht', fr: 'Message', it: 'Messaggio', sv: 'Meddelande', no: 'Melding', es: 'Mensaje', da: 'Besked', ru: 'Сообщение', pl: 'Wiadomość', ko: '메시지', ar: 'الرسالة' },
  age: { en: 'Age', nl: 'Leeftijd', de: 'Alter', fr: 'Âge', it: 'Età', sv: 'Ålder', no: 'Alder', es: 'Edad', da: 'Alder', ru: 'Возраст', pl: 'Wiek', ko: '나이', ar: 'العمر' },
  imageUrl: { en: 'Image URL', nl: 'Afbeeldings-URL', de: 'Bild-URL', fr: 'URL de l’image', it: 'URL immagine', sv: 'Bild-URL', no: 'Bilde-URL', es: 'URL de imagen', da: 'Billed-URL', ru: 'URL изображения', pl: 'URL obrazu', ko: '이미지 URL', ar: 'رابط الصورة' },
  category: { en: 'Category', nl: 'Categorie', de: 'Kategorie', fr: 'Catégorie', it: 'Categoria', sv: 'Kategori', no: 'Kategori', es: 'Categoría', da: 'Kategori', ru: 'Категория', pl: 'Kategoria', ko: '카테고리', ar: 'الفئة' }
};

class Birthdays extends Homey.App {

  async onInit() {
    this.debug = false;
    this.persons = [];
    this.tokens = null;
    this.birthdaySchedulerStarted = false;
    this.birthdaySlotQueue = [];
    this.birthdaySlotsQueued = new Set();
    this.birthdayQueueRunning = false;
    this.lastBirthdayLogDate = undefined;
    this.lastNotificationDate = this.homey.settings.get('notifyLastDate') || null;

    this.log('Birthdays has been initialized');

    // The settings pages cannot read the Homey time zone themselves (used to sort by next birthday)
    const timeZone = this.homey.clock.getTimezone() || 'UTC';
    if (this.homey.settings.get('timeZone') !== timeZone) this.homey.settings.set('timeZone', timeZone);

    await this.initializeBirthdays();
    this.registerFlowCards();
    await this.createGlobalTokens();

    // Check the current minute, then every minute aligned to the minute boundary
    await this.checkBirthdayTriggers();
    this.startBirthdayScheduler();

    await this.syncIcalSources(false);
    this.homey.setInterval(() => this.syncIcalSources(false).catch(error => this.error('iCal sync failed', error)), 6 * 60 * 60 * 1000);
  }

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------

  async initializeBirthdays() {
    await this.migrateBirthdaysToPersonsSetting();
    this.fetchBirthdays();
    this.homey.settings.on('set', async (key) => {
      try {
        if (key === 'persons') this.fetchBirthdays();
        if (key === 'icalSources') await this.syncIcalSources(true);
      } catch (error) {
        this.error(`Settings change for ${key} failed`, error);
      }
    });
  }

  async migrateBirthdaysToPersonsSetting() {
    if (this.homey.settings.get('persons') !== null) return;
    try {
      const birthdays = this.homey.settings.get('birthdays') || [];
      const persons = birthdays.map(birthday => ({
        id: this.getUniqueId(birthday),
        name: birthday.name,
        dateOfBirth: birthday.date || birthday.dateOfBirth,
        year: birthday.year,
        mobile: birthday.mobile,
        mobile2: birthday.mobile2,
        message: birthday.message,
        imageUrl: birthday.imageUrl,
        category: birthday.category
      }));
      this.homey.settings.set('persons', persons);
      this.log(`Migrated ${persons.length} birthdays to persons`);
    } catch (error) {
      this.error('Error migrating birthdays:', error);
    }
  }

  fetchBirthdays() {
    const persons = this.homey.settings.get('persons');
    this.persons = Array.isArray(persons) ? persons.filter(Boolean) : [];
    // Only counts in the normal log: names and phone numbers stay out of diagnostic reports
    const paused = this.persons.filter(dates.isPaused).length;
    this.log(`Persons in list: ${this.persons.length}${paused ? ` (${paused} paused)` : ''}`);
    if (this.debug) this.log('Persons', this.persons);
  }

  get leapDayMode() {
    const mode = this.homey.settings.get('leapDayMode');
    return dates.LEAP_DAY_MODES.includes(mode) ? mode : 'feb28';
  }

  get language() {
    return i18n.languageOf(this.homey);
  }

  /** Persons whose event falls on the given date. Optionally only one event type and/or active persons. */
  getEventsOn(dateParts, { type = 'any', activeOnly = true } = {}) {
    return this.persons.filter(person => {
      if (activeOnly && dates.isPaused(person)) return false;
      if (type !== 'any' && dates.eventTypeOf(person) !== type) return false;
      return dates.occursOn(person, dateParts, this.leapDayMode);
    });
  }

  getPersonsWithBirthdaysToday({ activeOnly = false } = {}) {
    return this.getEventsOn(this.getHomeySlot(), { type: 'birthday', activeOnly });
  }

  getAvailableCategories() {
    const categories = new Set();
    this.persons.forEach(person => {
      if (person.category && String(person.category).trim() !== '') categories.add(String(person.category).trim());
    });
    return Array.from(categories);
  }

  // ---------------------------------------------------------------------------
  // iCal
  // ---------------------------------------------------------------------------

  async syncIcalSources(manual = false) {
    const configuredSources = this.homey.settings.get('icalSources') || [];
    const sources = configuredSources.filter(source => source && source.enabled !== false && source.url);
    const syncedAt = new Date().toISOString();
    const status = { syncedAt, sources: {} };
    if (!sources.length) {
      await this.homey.settings.set('icalSyncStatus', status);
      return status;
    }
    let persons = this.homey.settings.get('persons') || [];
    for (const source of sources) {
      try {
        const requestUrl = String(source.url).replace(/^webcal:\/\//i, 'https://');
        const response = await axios.get(requestUrl, {
          responseType: 'text',
          timeout: 30000,
          maxContentLength: 5 * 1024 * 1024,
          maxRedirects: 5,
          headers: {
            Accept: 'text/calendar,text/plain;q=0.9,*/*;q=0.5',
            'User-Agent': USER_AGENT
          },
          transformResponse: [data => data]
        });
        const calendarText = typeof response.data === 'string' ? response.data : String(response.data || '');
        if (!/BEGIN:(?:VCALENDAR|VEVENT)/i.test(calendarText)) {
          throw new Error('The URL did not return an iCal calendar');
        }
        const imported = parseIcal(calendarText, source.id, source.name || 'iCal');
        persons = mergeSource(persons, imported, source.id);
        status.sources[source.id] = { ok: true, count: imported.length, syncedAt };
      } catch (error) {
        status.sources[source.id] = {
          ok: false,
          count: 0,
          syncedAt,
          error: error && error.message ? error.message : String(error)
        };
      }
    }
    await this.homey.settings.set('persons', persons);
    await this.homey.settings.set('icalSyncStatus', status);
    this.persons = persons;
    if (manual) this.log('Manual iCal sync finished', status);
    return status;
  }

  async importIcalUpload(body) {
    const content = String(body.content || '');
    if (!content || content.length > 5 * 1024 * 1024) throw new Error('Invalid or oversized iCal file');
    if (!/BEGIN:(?:VCALENDAR|VEVENT)/i.test(content)) throw new Error('The file is not a valid iCal calendar');
    const sourceId = String(body.sourceId || `upload-${Date.now()}`);
    const sourceName = String(body.name || 'iCal upload');
    const imported = parseIcal(content, sourceId, sourceName);
    const persons = mergeSource(this.homey.settings.get('persons') || [], imported, sourceId);
    await this.homey.settings.set('persons', persons);
    this.persons = persons;
    return { ok: true, count: imported.length, sourceId };
  }

  // ---------------------------------------------------------------------------
  // Scheduler
  // ---------------------------------------------------------------------------

  /** Fires exactly once per minute, one second after the minute boundary. */
  startBirthdayScheduler() {
    if (this.birthdaySchedulerStarted) return;
    this.birthdaySchedulerStarted = true;
    this.scheduleNextBirthdayCheck();
  }

  scheduleNextBirthdayCheck() {
    const delay = 60 * 1000 - (Date.now() % (60 * 1000)) + 1000;
    this.homey.setTimeout(() => {
      this.scheduleNextBirthdayCheck();
      this.checkBirthdayTriggers().catch(error => this.error('Birthday check failed', error));
    }, delay);
  }

  /**
   * Captures the current Homey minute ("slot") and queues it. Slots are processed one after another,
   * so a slow run (many birthdays, slow flows) never causes a minute or a person to be skipped.
   */
  async checkBirthdayTriggers() {
    const slot = this.getHomeySlot();
    if (this.birthdaySlotsQueued.has(slot.key)) return;
    for (const key of Array.from(this.birthdaySlotsQueued)) {
      if (!key.startsWith(slot.date)) this.birthdaySlotsQueued.delete(key);
    }
    this.birthdaySlotsQueued.add(slot.key);
    this.birthdaySlotQueue.push(slot);

    if (this.birthdayQueueRunning) return;
    this.birthdayQueueRunning = true;
    try {
      while (this.birthdaySlotQueue.length > 0) {
        const nextSlot = this.birthdaySlotQueue.shift();
        try {
          await this.processBirthdaySlot(nextSlot);
        } catch (error) {
          this.error(`Birthday check for ${nextSlot.key} failed`, error);
        }
      }
    } finally {
      this.birthdayQueueRunning = false;
    }
  }

  async processBirthdaySlot(slot) {
    const eventsToday = this.getEventsOn(slot, { type: 'any', activeOnly: true });

    if (eventsToday.length > 0 && this.lastBirthdayLogDate !== slot.date) {
      this.lastBirthdayLogDate = slot.date;
      this.log(`Events today (${slot.date}): ${eventsToday.length}`);
    }

    await this.sendBuiltInNotification(slot).catch(error => this.error('Notification failed', error));

    // Today: birthday cards for birthdays, the event card for every event type
    for (let i = 0; i < eventsToday.length; i++) {
      const person = eventsToday[i];
      const isBirthday = dates.eventTypeOf(person) === 'birthday';
      const tokens = this.buildTokens(person, slot, 0);
      const state = { person, runAt: slot.time, date: slot.date, eventType: dates.eventTypeOf(person), daysUntil: 0 };
      if (this.debug) this.log('Trigger today', { tokens, state });

      // Global tokens hold the data of the person being celebrated, set before triggering
      await this.updateGlobalTokens(person, tokens);

      const cards = isBirthday
        ? [this.birthdayTriggerCard, this.specificBirthdayTriggerCard, this.categoryBirthdayTriggerCard, this.eventTodayTriggerCard]
        : [this.eventTodayTriggerCard];
      await this.fireTriggers(cards, tokens, state, person);

      // Short pause between persons (as before) so flows using global tokens can finish
      if (i < eventsToday.length - 1) await this.sleep(5 * 1000);
    }

    await this.processUpcomingTriggers(slot);
  }

  /** "Birthday in X days": only triggers the persons for which a Flow with this minute and day count exists. */
  async processUpcomingTriggers(slot) {
    if (!this.upcomingTriggerCard) return;
    let wanted = null;
    try {
      const argumentValues = await this.upcomingTriggerCard.getArgumentValues();
      wanted = new Set((argumentValues || [])
        .filter(args => args && typeof args.run_at === 'string' && this.timeMatches(args.run_at, slot.time))
        .map(args => Number(args.days)));
      if (!wanted.size) return;
    } catch (error) {
      wanted = null; // Unknown: fall back to every day count
    }

    const entries = dates.upcoming(this.persons, slot, this.leapDayMode, { includePaused: false })
      .filter(entry => entry.next.daysUntil >= 1 && entry.next.daysUntil <= MAX_DAYS_AHEAD)
      .filter(entry => !wanted || wanted.has(entry.next.daysUntil));

    for (const { person, next } of entries) {
      const tokens = { ...this.buildTokens(person, slot, next.daysUntil, next), days: next.daysUntil, date: this.formatDate(next) };
      const state = { person, runAt: slot.time, date: slot.date, eventType: dates.eventTypeOf(person), daysUntil: next.daysUntil };
      await this.fireTriggers([this.upcomingTriggerCard], tokens, state, person);
    }
  }

  async fireTriggers(cards, tokens, state, person) {
    const triggers = Promise.allSettled(cards.filter(Boolean).map(card => Promise.resolve().then(() => card.trigger(tokens, state))))
      .then(results => results.forEach((result, index) => {
        if (result.status === 'rejected') this.error(`Trigger ${index + 1} failed for person ${person.id}`, result.reason);
      }));
    // Never let one slow flow block the next person: wait at most 10 seconds
    await Promise.race([triggers, this.sleep(10 * 1000)]);
  }

  /** Built-in Homey notification without Flows (options page). Sent once per day at the chosen time. */
  async sendBuiltInNotification(slot) {
    if (this.homey.settings.get('notifyEnabled') !== true) return;
    const notifyTime = this.homey.settings.get('notifyTime') || '08:00';
    if (!this.timeMatches(notifyTime, slot.time)) return;
    if (this.lastNotificationDate === slot.date) return;

    const language = this.language;
    const daysBefore = Math.max(0, Math.min(30, Number(this.homey.settings.get('notifyDaysBefore')) || 0));
    const lines = [];

    const today = this.getEventsOn(slot, { type: 'any', activeOnly: true });
    if (today.length) {
      lines.push(`${i18n.t(language, 'when.today')}: ${today.map(person => this.describePerson(person, slot)).join(', ')}`);
    }
    if (daysBefore > 0) {
      const ahead = dates.upcoming(this.persons, slot, this.leapDayMode, { includePaused: false })
        .filter(entry => entry.next.daysUntil === daysBefore);
      if (ahead.length) {
        const when = daysBefore === 1 ? i18n.t(language, 'when.tomorrow') : i18n.t(language, 'when.inDays', { n: daysBefore });
        lines.push(`${when}: ${ahead.map(entry => this.describePerson(entry.person, slot, entry.next)).join(', ')}`);
      }
    }

    this.lastNotificationDate = slot.date;
    await this.homey.settings.set('notifyLastDate', slot.date);
    if (!lines.length) return;
    await this.homey.notifications.createNotification({ excerpt: lines.join(' · ') });
  }

  describePerson(person, slot, next = null) {
    const type = dates.eventTypeOf(person);
    const years = next ? next.turning : dates.yearsOn(person, slot, this.leapDayMode);
    const emoji = i18n.EVENT_EMOJI[type] || '';
    let text = `${emoji} ${person.name || ''}`.trim();
    if (years !== null && years !== undefined && years > 0) {
      text += type === 'birthday' ? ` (${years})` : ` (${i18n.t(this.language, 'years', { n: years })})`;
    }
    return text;
  }

  // ---------------------------------------------------------------------------
  // Tokens
  // ---------------------------------------------------------------------------

  /** Card tokens for a person. daysUntil > 0 = an upcoming event, the age is the age they turn. */
  buildTokens(person, slot, daysUntil = 0, next = null) {
    const type = dates.eventTypeOf(person);
    const age = daysUntil > 0 && next ? next.turning : dates.yearsOn(person, slot, this.leapDayMode);
    const imageUrl = String(person.imageUrl || '').trim();
    const name = String(person.name || '');
    const firstName = dates.firstName(name);
    const message = dates.formatMessage(person.message || '', {
      name,
      firstName,
      age: age === null ? '' : age,
      category: person.category || '',
      days: daysUntil
    });
    return {
      name,
      first_name: firstName,
      category: String(person.category || ''),
      mobile: String(person.mobile || ''),
      mobile2: String(person.mobile2 || ''),
      message,
      imageUrl,
      age: Number(age || 0),
      event_type: i18n.t(this.language, `event.${type}`),
      is_milestone: dates.isMilestone(age),
      has_image: this.isImageUrl(imageUrl)
    };
  }

  isImageUrl(value) {
    return /^https?:\/\/[^\s/]+\.[^\s]+/i.test(String(value || '').trim());
  }

  async createGlobalTokens() {
    const language = this.language;
    const title = key => GLOBAL_TOKEN_TITLES[key][language] || GLOBAL_TOKEN_TITLES[key].en;
    const create = async (id, type, value) => {
      try {
        return await this.homey.flow.createToken(id, { type, title: title(id), value });
      } catch (error) {
        this.error(`Global token ${id} could not be created`, error);
        return null;
      }
    };
    this.tokens = {
      name: await create('name', 'string', ''),
      mobile: await create('mobile', 'string', ''),
      mobile2: await create('mobile2', 'string', ''),
      message: await create('message', 'string', ''),
      age: await create('age', 'number', 0),
      imageUrl: await create('imageUrl', 'string', ''),
      category: await create('category', 'string', '')
    };
  }

  async updateGlobalTokens(person, tokens) {
    if (!this.tokens) return;
    const values = {
      name: tokens.name,
      mobile: tokens.mobile,
      mobile2: tokens.mobile2,
      message: tokens.message,
      age: tokens.age,
      imageUrl: tokens.imageUrl,
      category: tokens.category
    };
    for (const [key, value] of Object.entries(values)) {
      try {
        if (this.tokens[key]) await this.tokens[key].setValue(value);
      } catch (error) {
        this.error(`Global token ${key} could not be updated`, error);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Flow cards
  // ---------------------------------------------------------------------------

  registerFlowCards() {
    const flow = this.homey.flow;

    // When: birthdays (only event type birthday, paused persons are not triggered)
    this.birthdayTriggerCard = flow.getTriggerCard('birthday-today');
    this.birthdayTriggerCard.registerRunListener(async (args, state) => this.verifyRunAtByArgs(args, state));

    this.specificBirthdayTriggerCard = flow.getTriggerCard('specific-birthday-today');
    this.specificBirthdayTriggerCard.registerRunListener(async (args, state) => {
      return !!state && this.isSamePerson(args.person, state.person) && this.verifyRunAtByArgs(args, state);
    });
    this.specificBirthdayTriggerCard.registerArgumentAutocompleteListener('person', this.autocompletePersons.bind(this));

    this.categoryBirthdayTriggerCard = flow.getTriggerCard('category-birthday-today');
    this.categoryBirthdayTriggerCard.registerRunListener(async (args, state) => {
      return !!args?.category && !!state?.person
        && String(args.category.id).toLowerCase() === String(state.person.category || '').toLowerCase()
        && this.verifyRunAtByArgs(args, state);
    });
    this.categoryBirthdayTriggerCard.registerArgumentAutocompleteListener('category', this.autocompleteCategories.bind(this));

    // When: any event type today
    this.eventTodayTriggerCard = flow.getTriggerCard('event-today');
    this.eventTodayTriggerCard.registerRunListener(async (args, state) => {
      return this.eventTypeMatches(args.event_type, state?.eventType) && this.verifyRunAtByArgs(args, state);
    });

    // When: an event in X days
    this.upcomingTriggerCard = flow.getTriggerCard('birthday-upcoming');
    this.upcomingTriggerCard.registerRunListener(async (args, state) => {
      return !!state && Number(args.days) === Number(state.daysUntil)
        && this.eventTypeMatches(args.event_type, state.eventType)
        && this.verifyRunAtByArgs(args, state);
    });

    // And
    flow.getConditionCard('is-birthday-today').registerRunListener(async () => this.getPersonsWithBirthdaysToday().length > 0);

    const specificCondition = flow.getConditionCard('is-specific-birthday-today');
    specificCondition.registerRunListener(async (args) => {
      if (!args?.person?.id) return false;
      const person = this.findPersonById(args.person.id);
      return !!person && this.getPersonsWithBirthdaysToday().some(birthdayPerson => this.isSamePerson(birthdayPerson, person));
    });
    specificCondition.registerArgumentAutocompleteListener('person', this.autocompletePersons.bind(this));

    flow.getConditionCard('birthday-within-days').registerRunListener(async (args) => {
      const days = Math.max(0, Number(args.days) || 0);
      return dates.upcoming(this.persons, this.getHomeySlot(), this.leapDayMode, { includePaused: false })
        .some(entry => dates.eventTypeOf(entry.person) === 'birthday' && entry.next.daysUntil <= days);
    });

    flow.getConditionCard('is-milestone-age').registerRunListener(async (args) => dates.isMilestone(args.age));

    flow.getConditionCard('has-card-image').registerRunListener(async (args) => this.isImageUrl(args.imageUrl));

    // Then
    flow.getActionCard('temporary-image').registerRunListener(this.temporaryImageRunListener.bind(this));

    flow.getActionCard('sync-ical-calendars').registerRunListener(async () => {
      const result = await this.syncIcalSources(true);
      const sources = Object.values(result.sources || {});
      return {
        birthdays: sources.reduce((total, source) => total + Number(source.count || 0), 0),
        successful_calendars: sources.filter(source => source.ok === true).length,
        failed_calendars: sources.filter(source => source.ok === false).length
      };
    });

    flow.getActionCard('get-next-birthday').registerRunListener(async (args) => {
      const slot = this.getHomeySlot();
      const entry = dates.upcoming(this.persons, slot, this.leapDayMode, { includePaused: false })
        .find(item => this.eventTypeMatches(args.event_type, dates.eventTypeOf(item.person)));
      if (!entry) throw new Error(i18n.t(this.language, 'error.noUpcoming'));
      const tokens = this.buildTokens(entry.person, slot, entry.next.daysUntil, entry.next);
      // The age is the age they turn on that day, also when it is today
      tokens.age = Number(entry.next.turning || 0);
      tokens.is_milestone = dates.isMilestone(entry.next.turning);
      delete tokens.has_image;
      return { ...tokens, days: entry.next.daysUntil, date: this.formatDate(entry.next) };
    });
  }

  eventTypeMatches(argument, eventType) {
    const wanted = argument && typeof argument === 'object' ? argument.id : argument;
    return !wanted || wanted === 'any' || wanted === eventType;
  }

  async temporaryImageRunListener(args) {
    const imageUrl = String(args.imageUrl || '').trim();
    if (!this.isImageUrl(imageUrl)) throw new Error(i18n.t(this.language, 'error.noImageUrl'));
    try {
      const image = await this.homey.images.createImage();
      await image.setStream(async (stream) => {
        const response = await axios.get(imageUrl, { responseType: 'stream', timeout: 30000 });
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        response.data.pipe(stream);
      });
      return { image };
    } catch (error) {
      this.error('Error setting image:', error);
      throw new Error(i18n.t(this.language, 'error.image'));
    }
  }

  async autocompletePersons(query) {
    const search = String(query || '').toLowerCase();
    return this.persons
      .map(person => ({ id: person.id, name: person.name }))
      .filter(result => String(result.name || '').toLowerCase().includes(search));
  }

  async autocompleteCategories(query) {
    const search = String(query || '').toLowerCase();
    return this.getAvailableCategories()
      .map(category => ({ id: category, name: category }))
      .filter(result => result.name.toLowerCase().includes(search));
  }

  verifyRunAtByArgs(args, state) {
    if (!args || typeof args.run_at !== 'string') return false;
    // Prefer the minute captured when the check started; fall back to the current Homey time
    const reference = state && typeof state.runAt === 'string' ? state.runAt : this.getHomeySlot().time;
    return this.timeMatches(args.run_at, reference);
  }

  timeMatches(a, b) {
    const [ah, am] = String(a).split(':').map(Number);
    const [bh, bm] = String(b).split(':').map(Number);
    return Number.isFinite(ah) && Number.isFinite(am) && ah === bh && am === bm;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  findPersonById(id) {
    return this.persons.find(person => person.id === id);
  }

  isSamePerson(personA, personB) {
    return !!personA && !!personB && personA.id === personB.id;
  }

  getUniqueId(object) {
    return crypto.createHash('sha1').update(JSON.stringify(object)).digest('hex');
  }

  getPersonAge(person, reference) {
    return dates.yearsOn(person, reference || this.getHomeySlot(), this.leapDayMode) || 0;
  }

  formatDate(parts) {
    const locale = i18n.LOCALES[this.language] || 'en-GB';
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' })
      .format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
  }

  /** Current Homey minute: { year, month, day (numbers), date 'YYYY-MM-DD', monthDay, time 'HH:mm', key }. */
  getHomeySlot() {
    const parts = dates.zonedParts(new Date(), this.homey.clock.getTimezone() || 'UTC');
    const date = `${parts.year}-${dates.pad(parts.month)}-${dates.pad(parts.day)}`;
    const time = `${dates.pad(parts.hour)}:${dates.pad(parts.minute)}`;
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      date,
      monthDay: `${dates.pad(parts.month)}-${dates.pad(parts.day)}`,
      time,
      key: `${date} ${time}`
    };
  }

  sleep(ms) {
    return new Promise(resolve => this.homey.setTimeout(resolve, ms));
  }
}

module.exports = Birthdays;

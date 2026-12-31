'use strict';

// Minimal Homey SDK 3 mock for the app tests. Flows are simulated per trigger card:
// card.flows = [args, ...]; trigger() runs the registered run listener per flow and records matches.
const Module = require('module');

function createHomey({ settings = {}, language = 'nl', timeZone = 'Europe/Amsterdam' } = {}) {
  const store = { ...settings };
  const settingsListeners = [];
  const notifications = [];
  const runs = [];
  const cards = { trigger: {}, condition: {}, action: {} };

  const makeCard = (kind, id) => {
    if (cards[kind][id]) return cards[kind][id];
    const card = {
      id, kind, flows: [], runListener: null, autocomplete: {},
      registerRunListener(fn) { this.runListener = fn; return this; },
      registerArgumentAutocompleteListener(name, fn) { this.autocomplete[name] = fn; return this; },
      async getArgumentValues() { return this.flows.map(args => ({ ...args })); },
      async trigger(tokens, state) {
        for (const args of this.flows) {
          if (await this.runListener(args, state)) runs.push({ card: id, args, tokens, state, at: new Date().toISOString() });
        }
      }
    };
    cards[kind][id] = card;
    return card;
  };

  const homey = {
    settings: {
      get: key => (key in store ? store[key] : null),
      set: async (key, value) => { store[key] = value; for (const fn of settingsListeners) await fn(key); },
      on: (event, fn) => { if (event === 'set') settingsListeners.push(fn); }
    },
    flow: {
      getTriggerCard: id => makeCard('trigger', id),
      getConditionCard: id => makeCard('condition', id),
      getActionCard: id => makeCard('action', id),
      createToken: async (id, options) => ({ id, value: options.value, async setValue(v) { this.value = v; } })
    },
    notifications: { createNotification: async n => { notifications.push(n.excerpt); } },
    clock: { getTimezone: () => timeZone },
    i18n: { getLanguage: () => language },
    images: { createImage: async () => ({ setStream: async () => {} }) },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    setInterval: (fn, ms) => setInterval(fn, ms)
  };
  return { homey, store, notifications, runs, cards };
}

class App {
  constructor(homey) { this.homey = homey; }
  log() {}
  error(...args) { if (process.env.DEBUG_TESTS) console.error(...args); }
}

// Resolve require('homey') to this mock
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'homey') return require.resolve('./homey-module');
  return originalResolve.call(this, request, ...rest);
};

module.exports = { createHomey, App };

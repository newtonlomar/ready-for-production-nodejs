import type { Locale } from '../contracts.js';
import { en, type Messages } from './locales/en.js';
import { ptBR } from './locales/pt-BR.js';
import { readStorage, writeStorage } from './storage.js';

/** Dotted paths to every string leaf of the messages (`hud.sound`, `stationNames.main-gate`...). */
type Paths<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : T[K] extends readonly unknown[]
      ? never
      : `${K}.${Paths<T[K]>}`;
}[keyof T & string];

export type MessageKey = Paths<Messages>;
export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const CATALOGS: Record<Locale, Messages> = { en, 'pt-BR': ptBR };
const LOCALE_KEY = 'locale';

export function detectLocale(): Locale {
  const stored = readStorage(LOCALE_KEY);
  if (stored === 'en' || stored === 'pt-BR') return stored;
  return navigator.language.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

export interface I18n {
  readonly locale: Locale;
  messages(): Messages;
  t: Translate;
  setLocale(locale: Locale): void;
  onChange(listener: (locale: Locale) => void): () => void;
}

export function createI18n(): I18n {
  let locale = detectLocale();
  const listeners = new Set<(locale: Locale) => void>();
  document.documentElement.lang = locale;

  const t: Translate = (key, vars) => {
    let node: unknown = CATALOGS[locale];
    for (const part of key.split('.')) {
      node = (node as Record<string, unknown> | undefined)?.[part];
    }
    let text = typeof node === 'string' ? node : key;
    for (const [name, value] of Object.entries(vars ?? {})) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  };

  return {
    get locale() {
      return locale;
    },
    messages: () => CATALOGS[locale],
    t,
    setLocale(next) {
      if (next === locale) return;
      locale = next;
      writeStorage(LOCALE_KEY, next);
      document.documentElement.lang = next;
      for (const listener of listeners) listener(next);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

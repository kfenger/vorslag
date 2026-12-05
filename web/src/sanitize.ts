/** Input hygiene shared by local storage and the online protocol. */

// controls, zero-width space and bidi marks/overrides; U+200C/U+200D stay so emoji like 👨‍👩‍👧 and 🏳️‍🌈 keep working
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Trim, strip control / bidi-override characters, collapse whitespace, cap length. */
export function cleanText(input: unknown, max: number): string {
  if (typeof input !== 'string') return '';
  return Array.from(input.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()).slice(0, max).join('');
}

export const MAX_NAME = 20;
export const MAX_CARD = 160;
export const MAX_PLAYERS = 24;
export const MAX_CUSTOM = 200;

export const cleanName = (s: unknown) => cleanText(s, MAX_NAME);
export const cleanCard = (s: unknown) => cleanText(s, MAX_CARD);

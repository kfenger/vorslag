import type { ContentPack, Level, Tiered } from '../content/types';
import type { JulPack } from '../content/jul';
import type { Card, Deck, ModeId, Player, Session } from './types';
import { type Rng, cryptoRng, pick, randInt, shuffle } from './random';

export interface DrawCtx {
  pack: ContentPack;
  level: Level;
  players: Player[];
  custom: string[];
  /** formats a penalty size, e.g. 2 → "2 sips" */
  penalty: (n: number) => string;
  /** used when there are no named players */
  someone: string;
  /** Christmas Party content */
  jul?: JulPack;
  rng?: Rng;
}

/** The two players sitting back to back; a new pair every 4 questions. */
export function b2bPair(players: Player[], questionNo: number): [Player | null, Player | null] {
  const n = players.length;
  if (n < 2) return [players[0] ?? null, null];
  const round = Math.floor(questionNo / 4);
  const a = (round * 2) % n;
  let b = (round * 2 + 1) % n;
  if (b === a) b = (a + 1) % n;
  return [players[a], players[b]];
}

export function tier(t: Tiered, level: Level): string[] {
  const out = [...t[1]];
  if (level >= 2) out.push(...t[2]);
  if (level >= 3) out.push(...t[3]);
  return out;
}

/** Penalty size setting: mild halves (at least 1), double doubles. */
export const MAX_SCALED_SIPS = 10;
export function scaleSips(n: number, scale: number): number {
  // 1x, 2x or 3x the sips on the card; doubling never pushes a penalty past 10 sips
  return scale === 2 || scale === 3 ? Math.max(n, Math.min(n * scale, MAX_SCALED_SIPS)) : n;
}

export function newDeck(): Deck {
  return { bags: {}, turn: 0 };
}

export function newSession(mode: ModeId, players: Player[]): Session {
  const scores: Record<string, number> = {};
  for (const p of players) scores[p.id] = 0;
  const first = players.length ? randInt(cryptoRng, players.length) : 0;
  return {
    // Snusboksen: a random player starts with the box
    holder: mode === 'snus' && players.length ? players[first].id : null,
    v: 1,
    mode,
    history: [],
    pos: -1,
    // a random player starts — not always the first one added
    deck: { bags: {}, turn: first },
    scores,
    rules: [],
    sinceWater: 0,
    startedAt: Date.now(),
  };
}

/** Draw from a pool without repeats until the pool is exhausted. */
function fromBag(deck: Deck, key: string, pool: string[], rng: Rng): string {
  if (pool.length === 0) return '';
  let bag = deck.bags[key];
  // Pool size changes (intensity switched) invalidate the bag.
  if (!bag || bag.length === 0 || bag.some((i) => i >= pool.length)) {
    bag = shuffle(rng, pool.map((_, i) => i));
  }
  const idx = bag.pop()!;
  deck.bags[key] = bag;
  return pool[idx];
}

function nextPlayer(deck: Deck, players: Player[]): Player | null {
  if (players.length === 0) return null;
  const p = players[deck.turn % players.length];
  deck.turn = (deck.turn + 1) % players.length;
  return p;
}

function otherPlayer(players: Player[], not: Player | null, rng: Rng): Player | null {
  const pool = players.filter((p) => p.id !== not?.id);
  return pool.length ? pick(rng, pool) : null;
}

/** Fill {p}, {p2}, {n1..n3} placeholders. */
export function fill(
  text: string,
  ctx: Pick<DrawCtx, 'penalty' | 'someone'>,
  p: Player | null,
  p2: Player | null,
): string {
  return text
    .replace(/\{p\}/g, p?.name ?? ctx.someone)
    .replace(/\{p2\}/g, p2?.name ?? ctx.someone)
    .replace(/\{n([1-5])\}/g, (_, n: string) => ctx.penalty(Number(n)));
}

type Gen = (deck: Deck, ctx: DrawCtx, rng: Rng) => Card;

const gens: Record<string, Gen> = {
  'drink-if': (d, c, r) => ({ kind: 'drink-if', text: fromBag(d, 'drinkIf', tier(c.pack.drinkIf, c.level), r) }),
  never: (d, c, r) => ({ kind: 'never', text: fromBag(d, 'never', tier(c.pack.neverHaveI, c.level), r) }),
  'most-likely': (d, c, r) => ({ kind: 'most-likely', text: fromBag(d, 'mostLikely', tier(c.pack.mostLikely, c.level), r) }),
  wyr: (d, c, r) => {
    const [a, b] = fromBag(d, 'wyr', tier(c.pack.wouldYouRather, c.level), r).split(' | ');
    return { kind: 'wyr', a, b };
  },
  challenge: (d, c, r) => {
    const p = nextPlayer(d, c.players);
    const p2 = otherPlayer(c.players, p, r);
    return { kind: 'challenge', text: fill(fromBag(d, 'challenge', tier(c.pack.challenges, c.level), r), c, p, p2) };
  },
  rule: (d, c, r) => {
    const p = otherPlayer(c.players, null, r);
    return { kind: 'rule', text: fill(fromBag(d, 'rule', c.pack.rules, r), c, p, null) };
  },
  category: (d, c, r) => {
    const p = nextPlayer(d, c.players);
    return { kind: 'category', player: p?.name ?? c.someone, text: fromBag(d, 'category', c.pack.categories, r) };
  },
  'td-turn': (d, c) => ({ kind: 'td-turn', player: nextPlayer(d, c.players)?.name ?? c.someone }),
  spin: (d, c, r) => {
    const p = c.players.length ? pick(r, c.players) : null;
    const p2 = otherPlayer(c.players, p, r);
    const useDare = r() < 0.5;
    const text = useDare
      ? fromBag(d, 'dare', tier(c.pack.dare, c.level), r)
      : fromBag(d, 'challengeSpin', tier(c.pack.challenges, c.level), r);
    // Spin cards address the chosen player directly, so {p} is that player.
    return { kind: 'spin', player: p?.name ?? c.someone, text: fill(text, c, p, p2) };
  },
  custom: (d, c, r) => {
    const p = nextPlayer(d, c.players);
    const p2 = otherPlayer(c.players, p, r);
    return { kind: 'custom', text: fill(fromBag(d, 'custom', c.custom, r), c, p, p2) };
  },
};

/** Weighted card types for Party Mix. */
const MIX_WEIGHTS: [string, number][] = [
  ['drink-if', 15],
  ['never', 12],
  ['most-likely', 8],
  ['wyr', 9],
  ['challenge', 24],
  ['td-turn', 10],
  ['category', 6],
  ['rule', 4],
  ['custom', 4],
];

function pickMixGen(ctx: DrawCtx, rng: Rng, lastKind?: string): string {
  const options = MIX_WEIGHTS.filter(([k]) => {
    if (k === 'custom' && ctx.custom.length === 0) return false;
    if (k === 'td-turn' && ctx.players.length < 1) return false;
    return k !== lastKind; // avoid two of the same type in a row
  });
  const total = options.reduce((s, [, w]) => s + w, 0);
  let roll = rng() * total;
  for (const [k, w] of options) {
    roll -= w;
    if (roll < 0) return k;
  }
  return options[options.length - 1][0];
}

export function drawCard(mode: ModeId, deck: Deck, ctx: DrawCtx, lastKind?: string, questionNo = 0): Card {
  const rng = ctx.rng ?? cryptoRng;
  switch (mode) {
    case 'snus':
      return { kind: 'snus', n: questionNo + 1, text: fromBag(deck, 'who', tier(ctx.pack.who, ctx.level), rng) };
    case 'b2b': {
      const [a, b] = b2bPair(ctx.players, questionNo);
      return { kind: 'b2b', a: a?.name ?? ctx.someone, b: b?.name ?? ctx.someone, text: fromBag(deck, 'who', tier(ctx.pack.who, ctx.level), rng) };
    }
    case 'mix':
      return gens[pickMixGen(ctx, rng, lastKind)](deck, ctx, rng);
    case 'truth-dare':
      return gens['td-turn'](deck, ctx, rng);
    case 'custom':
      return ctx.custom.length ? gens.custom(deck, ctx, rng) : gens['drink-if'](deck, ctx, rng);
    default:
      if (gens[mode]) return gens[mode](deck, ctx, rng);
      throw new Error(`Mode ${mode} has no card generator`);
  }
}

/** Resolve a Truth-or-Dare turn into the chosen card. */
export function resolveTruthOrDare(
  choice: 'truth' | 'dare',
  playerName: string,
  deck: Deck,
  ctx: DrawCtx,
): Card {
  const rng = ctx.rng ?? cryptoRng;
  const me = ctx.players.find((p) => p.name === playerName) ?? null;
  const p2 = otherPlayer(ctx.players, me, rng);
  if (choice === 'truth') {
    return { kind: 'truth', player: playerName, text: fill(fromBag(deck, 'truth', tier(ctx.pack.truth, ctx.level), rng), ctx, me, p2) };
  }
  return { kind: 'dare', player: playerName, text: fill(fromBag(deck, 'dare', tier(ctx.pack.dare, ctx.level), rng), ctx, me, p2) };
}

/** Christmas Party cards. Chaos comes every 7th card; Santa lasts 10 cards. */
function drawJul(s: Session, ctx: DrawCtx, rng: Rng): Card {
  const jul = ctx.jul!;
  const deck = s.deck;
  const mode = s.mode;
  if (mode === 'jul-quiz') {
    const p = nextPlayer(deck, ctx.players);
    const i = fromBagIndex(deck, 'julQuiz', jul.quiz.length, rng);
    return { kind: 'quiz', player: p?.name ?? ctx.someone, q: jul.quiz[i][0], a: jul.quiz[i][1] };
  }
  if (mode === 'jul-never') return { kind: 'never', text: fromBag(deck, 'julNever', jul.never, rng) };
  if (mode === 'jul-likely') return { kind: 'most-likely', text: fromBag(deck, 'julLikely', jul.likely, rng) };
  // Christmas Mix
  const drawn = s.history.length + 1;
  if (drawn % 7 === 0) return { kind: 'chaos', text: fill(fromBag(deck, 'julChaos', jul.chaos, rng), ctx, null, null) };
  const santa = ctx.players.find((p) => p.id === s.santa) ?? null;
  const options: [string, number][] = [
    ['xmas', 32],
    ['quiz', 14],
    ['never', 12],
    ['likely', 10],
    [santa ? 'santa-pen' : 'santa', santa ? 9 : ctx.players.length >= 2 ? 7 : 0],
  ];
  const last = s.history[s.history.length - 1]?.kind;
  const pool = options.filter(([k, w]) => w > 0 && k !== last && !(k === 'santa-pen' && last === 'santa'));
  let roll = rng() * pool.reduce((a, [, w]) => a + w, 0);
  let pickK = pool[pool.length - 1][0];
  for (const [k, w] of pool) {
    roll -= w;
    if (roll < 0) {
      pickK = k;
      break;
    }
  }
  switch (pickK) {
    case 'quiz': {
      const p = nextPlayer(deck, ctx.players);
      const i = fromBagIndex(deck, 'julQuiz', jul.quiz.length, rng);
      return { kind: 'quiz', player: p?.name ?? ctx.someone, q: jul.quiz[i][0], a: jul.quiz[i][1] };
    }
    case 'never':
      return { kind: 'never', text: fromBag(deck, 'julNever', jul.never, rng) };
    case 'likely':
      return { kind: 'most-likely', text: fromBag(deck, 'julLikely', jul.likely, rng) };
    case 'santa': {
      const p = otherPlayer(ctx.players, null, rng);
      return { kind: 'santa', player: p?.name ?? ctx.someone, text: fill(jul.santaNew, ctx, p, null) };
    }
    case 'santa-pen':
      return { kind: 'santa-pen', player: santa?.name ?? ctx.someone, text: fill(jul.santaPenalty.replace('{santa}', santa?.name ?? ctx.someone), ctx, null, null) };
    default: {
      const p = nextPlayer(deck, ctx.players);
      const p2 = otherPlayer(ctx.players, p, rng);
      return { kind: 'xmas', player: p?.name ?? ctx.someone, text: fill(fromBag(deck, 'julChallenge', jul.challenges, rng), ctx, p, p2) };
    }
  }
}

function fromBagIndex(deck: Deck, key: string, size: number, rng: Rng): number {
  const pool = Array.from({ length: size }, (_, i) => String(i));
  return Number(fromBag(deck, key, pool, rng));
}

/** Move forward: re-show a card the group went back from, or draw a new one. */
export function advance(s: Session, ctx: DrawCtx, waterEvery: number): Session {
  const next: Session = {
    ...s,
    deck: { bags: { ...s.deck.bags }, turn: s.deck.turn },
    history: s.history.slice(),
    rules: s.rules.slice(),
  };
  if (next.pos < next.history.length - 1) {
    next.pos += 1;
    return next;
  }
  let card: Card;
  const last = next.history[next.history.length - 1];
  const asked = questionCount(next);
  if (next.mode === 'snus' && asked > 0 && asked % 10 === 0 && last?.kind === 'snus') {
    // Snusboksen: everyone toasts after every 10th question
    card = { kind: 'toast', n: asked / 10 };
  } else if (next.mode.startsWith('jul-') && ctx.jul) {
    card = drawJul(next, ctx, ctx.rng ?? cryptoRng);
    next.sinceWater += 1;
  } else if (next.mode !== 'snus' && waterEvery > 0 && next.sinceWater >= waterEvery) {
    card = { kind: 'water' };
    next.sinceWater = 0;
  } else {
    card = drawCard(next.mode, next.deck, ctx, last?.kind, asked);
    next.sinceWater += 1;
  }
  if (card.kind === 'rule') next.rules = [...next.rules, card.text].slice(-3);
  if (card.kind === 'snus' || card.kind === 'b2b') next.asked = asked + 1;
  // Christmas: Santa lasts 10 cards
  if (card.kind === 'santa') {
    next.santa = ctx.players.find((p) => p.name === card.player)?.id ?? null;
    next.santaLeft = 10;
  } else if (next.santa) {
    next.santaLeft = (next.santaLeft ?? 0) - 1;
    if (next.santaLeft <= 0) next.santa = null;
  }
  next.history.push(card);
  // Keep the saved session small: only the last 60 cards are kept for "back".
  if (next.history.length > 60) next.history.splice(0, next.history.length - 60);
  next.pos = next.history.length - 1;
  return next;
}

/** Questions asked so far in Snusboksen / back-to-back (kept outside the trimmed history). */
export function questionCount(s: Session): number {
  return s.asked ?? 0;
}

export function goBack(s: Session): Session {
  return s.pos > 0 ? { ...s, pos: s.pos - 1 } : s;
}

export function replaceCurrent(s: Session, card: Card): Session {
  const history = s.history.slice();
  history[s.pos] = card;
  return { ...s, history };
}

export function addScore(s: Session, playerId: string, delta: number): Session {
  const cur = s.scores[playerId] ?? 0;
  return { ...s, scores: { ...s.scores, [playerId]: Math.max(0, cur + delta) } };
}

/* ---------- Playing cards (Ring of Fire, Higher or Lower) ---------- */

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const SUITS = ['♠', '♥', '♦', '♣'] as const;
export type PlayingCard = { rank: (typeof RANKS)[number]; suit: (typeof SUITS)[number] };

export function fullDeck(rng: Rng = cryptoRng): PlayingCard[] {
  const cards: PlayingCard[] = [];
  for (const suit of SUITS) for (const rank of RANKS) cards.push({ rank, suit });
  return shuffle(rng, cards);
}

export function rankValue(c: PlayingCard): number {
  return RANKS.indexOf(c.rank) + 1;
}

/** Ace-high card value: 2 is lowest (0), Ace is highest (12). */
const ACE_HIGH = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const udValue = (c: PlayingCard) => ACE_HIGH.indexOf(c.rank);

export function isRed(c: PlayingCard): boolean {
  return c.suit === '♥' || c.suit === '♦';
}

/** Bomb round fuse length in seconds (hidden from players). */
export function fuseSeconds(rng: Rng = cryptoRng): number {
  return 15 + randInt(rng, 31); // 15–45 s
}

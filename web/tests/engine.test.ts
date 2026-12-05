import { describe, expect, it } from 'vitest';
import { advance, drawCard, fill, goBack, newDeck, newSession, resolveTruthOrDare, scaleSips, tier, type DrawCtx } from '../src/game/engine';
import { seeded, roomCode, ROOM_CODE_RE } from '../src/game/random';
import { PACKS } from '../src/i18n';
import type { ContentPack } from '../src/content/types';

const players = [
  { id: 'a', name: 'Kari', color: 0 },
  { id: 'b', name: 'Ola', color: 1 },
  { id: 'c', name: 'Mia', color: 2 },
];

const ctx = (over: Partial<DrawCtx> = {}): DrawCtx => ({
  pack: en,
  level: 3,
  players,
  custom: [],
  penalty: (n) => `${n} sips`,
  someone: 'someone',
  rng: seeded(42),
  ...over,
});

const en = PACKS.en;
const no = PACKS.no;

describe('content packs', () => {
  const shape = (p: ContentPack) => ({
    drinkIf: [p.drinkIf[1].length, p.drinkIf[2].length, p.drinkIf[3].length],
    who: [p.who[1].length, p.who[2].length, p.who[3].length],
    neverHaveI: [p.neverHaveI[1].length, p.neverHaveI[2].length, p.neverHaveI[3].length],
    mostLikely: [p.mostLikely[1].length, p.mostLikely[2].length, p.mostLikely[3].length],
    wouldYouRather: [p.wouldYouRather[1].length, p.wouldYouRather[2].length, p.wouldYouRather[3].length],
    truth: [p.truth[1].length, p.truth[2].length, p.truth[3].length],
    dare: [p.dare[1].length, p.dare[2].length, p.dare[3].length],
    challenges: [p.challenges[1].length, p.challenges[2].length, p.challenges[3].length],
    categories: p.categories.length,
    rules: p.rules.length,
    kings: Object.keys(p.kings).length,
  });

  it('Norwegian has the same amount of content as English', () => {
    expect(shape(no)).toEqual(shape(en));
  });

  it('every Would You Rather card has exactly two options', () => {
    for (const pack of [en, no]) for (const s of tier(pack.wouldYouRather, 3)) expect(s.split(' | ')).toHaveLength(2);
  });

  it('only uses known placeholders', () => {
    for (const pack of [en, no]) {
      const all = [...tier(pack.challenges, 3), ...tier(pack.dare, 3), ...pack.rules, ...tier(pack.truth, 3)];
      for (const s of all) for (const m of s.match(/\{[^}]*\}/g) ?? []) expect(['{p}', '{p2}', '{n1}', '{n2}', '{n3}']).toContain(m);
    }
  });
});

describe('engine', () => {
  it('respects the intensity level', () => {
    const chill = new Set(en.drinkIf[1]);
    const deck = newDeck();
    for (let i = 0; i < 40; i++) {
      const c = drawCard('drink-if', deck, ctx({ level: 1 }));
      expect(c.kind === 'drink-if' && chill.has(c.text)).toBe(true);
    }
  });

  it('does not repeat a card until the pool is used up', () => {
    const deck = newDeck();
    const pool = tier(en.neverHaveI, 2);
    const seen = new Set<string>();
    const c = ctx({ level: 2 });
    for (let i = 0; i < pool.length; i++) {
      const card = drawCard('never', deck, c);
      if (card.kind !== 'never') throw new Error();
      expect(seen.has(card.text)).toBe(false);
      seen.add(card.text);
    }
    expect(seen.size).toBe(pool.length);
  });

  it('fills placeholders and never leaves {…} in party mix cards', () => {
    const deck = newDeck();
    const c = ctx();
    for (let i = 0; i < 300; i++) {
      const card = drawCard('mix', deck, c);
      expect(JSON.stringify(card)).not.toMatch(/\{(p|p2|n\d)\}/);
    }
  });

  it('uses a fallback name when there are no players', () => {
    expect(fill('{p} gives {p2} {n2}', { penalty: (n) => `${n} sips`, someone: 'someone' }, null, null)).toBe('someone gives someone 2 sips');
  });

  it('rotates turns through players for truth or dare', () => {
    const deck = newDeck();
    const names = Array.from({ length: 6 }, () => {
      const c = drawCard('truth-dare', deck, ctx());
      return c.kind === 'td-turn' ? c.player : '';
    });
    expect(names).toEqual(['Kari', 'Ola', 'Mia', 'Kari', 'Ola', 'Mia']);
  });

  it('resolves a truth-or-dare turn', () => {
    const card = resolveTruthOrDare('dare', 'Kari', newDeck(), ctx());
    expect(card.kind).toBe('dare');
    if (card.kind === 'dare') expect(card.text).not.toContain('{p2}');
  });

  it('inserts water breaks and supports going back', () => {
    let s = newSession('drink-if', players);
    const c = ctx();
    for (let i = 0; i < 6; i++) s = advance(s, c, 3);
    expect(s.history.map((h) => h.kind)).toEqual(['drink-if', 'drink-if', 'drink-if', 'water', 'drink-if', 'drink-if']);
    const back = goBack(goBack(s));
    expect(back.pos).toBe(3);
    const fwd = advance(back, c, 3);
    expect(fwd.pos).toBe(4);
    expect(fwd.history).toHaveLength(6); // re-shows, does not draw
  });

  it('keeps the saved history bounded', () => {
    let s = newSession('never', players);
    const c = ctx();
    for (let i = 0; i < 100; i++) s = advance(s, c, 0);
    expect(s.history.length).toBeLessThanOrEqual(60);
    expect(s.pos).toBe(s.history.length - 1);
  });

  it('room codes are 6 chars from an unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) expect(roomCode()).toMatch(ROOM_CODE_RE);
  });
});

describe('new games', () => {
  it('Snusboksen numbers questions and inserts a toast every 10th', () => {
    let s = newSession('snus', players);
    const c = ctx();
    for (let i = 0; i < 23; i++) s = advance(s, c, 15);
    const kinds = s.history.map((h) => (h.kind === 'snus' ? `q${h.n}` : h.kind === 'toast' ? `t${h.n}` : h.kind));
    expect(kinds.slice(8, 13)).toEqual(['q9', 'q10', 't1', 'q11', 'q12']);
    expect(kinds).toContain('t2');
    expect(kinds).not.toContain('water');
  });

  it('back to back rotates pairs every 4 questions', () => {
    let s = newSession('b2b', players);
    const c = ctx();
    for (let i = 0; i < 8; i++) s = advance(s, c, 0);
    const pairs = s.history.map((h) => (h.kind === 'b2b' ? `${h.a}+${h.b}` : ''));
    expect(new Set(pairs.slice(0, 4)).size).toBe(1);
    expect(pairs[4]).not.toBe(pairs[0]);
    for (const p of pairs) expect(p.split('+')[0]).not.toBe(p.split('+')[1]);
  });

  it('every mode has rules in both languages', async () => {
    const { RULES } = await import('../src/content/rules');
    const { MODES } = await import('../src/game/modes');
    for (const lang of ['en', 'no'] as const) for (const m of MODES) expect(RULES[lang][m.id].steps.length).toBeGreaterThan(0);
  });
});

describe('table games', async () => {
  const { applyMini, initMini, HOST, validMiniPub, validAction, turnPlayer } = await import('../src/game/minigames');
  const rng = seeded(7);
  const o = { rng };

  it('a random player starts, and nobody else can act (not even the host) without override', () => {
    const starts = new Set<number>();
    for (let i = 0; i < 40; i++) starts.add((initMini('dice', players, seeded(i)).pub as { roller: number }).roller);
    expect(starts.size).toBeGreaterThan(1);
    const st = initMini('dice', players, rng);
    const turn = turnPlayer(st.pub, players)!;
    const other = players.find((p) => p.id !== turn.id)!;
    expect(applyMini(st, { a: 'roll' }, other.id, players, { rng, host: true })).toBeNull();
    expect(applyMini(st, { a: 'roll' }, turn.id, players, o)).not.toBeNull();
    expect(applyMini(st, { a: 'roll' }, HOST, players, o)).not.toBeNull(); // host override
  });

  it('Three Man: a 7 makes the left player drink', () => {
    let st = initMini('dice', players, rng);
    for (let i = 0; i < 200; i++) {
      const res = applyMini(st, { a: 'roll' }, HOST, players, o)!;
      const pub = res.st.pub as { d: number[]; roller: number };
      if (pub.d[0] + pub.d[1] === 7) expect(res.drinks).toContainEqual({ id: players[(pub.roller + 1) % 3].id, n: 1, why: 'seven' });
      st = res.st;
    }
  });

  it('Ride the Bus: everyone draws, the lowest card rides; face cards bust', () => {
    let st = initMini('bus', players, rng);
    expect((st.pub as { phase: string }).phase).toBe('pick');
    expect(applyMini(st, { a: 'pick' }, 'a', players, o)!.st.pub).toHaveProperty('picks.a');
    expect(applyMini(st, { a: 'flip', r: 0, i: 0 }, HOST, players, o)).toBeNull(); // no flipping before someone rides
    for (let guard = 0; guard < 20 && (st.pub as { phase: string }).phase === 'pick'; guard++) {
      const pub = st.pub as { contenders: string[]; picks: Record<string, unknown> };
      const next = pub.contenders.find((c) => !pub.picks[c])!;
      st = applyMini(st, { a: 'pick' }, next, players, o)!.st;
    }
    const pub = st.pub as { phase: string; rider: number; picks: Record<string, { rank: string }> };
    expect(pub.phase).toBe('ride');
    expect(JSON.stringify(st.pub.kind === 'bus' ? st.pub.up : [])).not.toMatch(/rank/); // pyramid still hidden
    const rider = players[pub.rider];
    const other = players.find((p) => p.id !== rider.id)!;
    expect(applyMini(st, { a: 'flip', r: 0, i: 0 }, other.id, players, o)).toBeNull();
    let busts = 0;
    for (let i = 0; i < 60; i++) {
      const p = st.pub as { status: string; row: number; phase: string };
      if (p.phase !== 'ride') break;
      const res = p.status === 'bust' ? applyMini(st, { a: 'retry' }, rider.id, players, o) : p.status === 'off' ? applyMini(st, { a: 'newRound' }, rider.id, players, o) : applyMini(st, { a: 'flip', r: p.row, i: 0 }, rider.id, players, o);
      if (!res) break;
      if (res.drinks.length) busts++;
      st = res.st;
    }
    expect(busts).toBeGreaterThan(0);
  });

  it('Up or Down: play moves on every turn; a miss costs one sip per card in the pile', () => {
    let st = initMini('hl', players, rng);
    let checked = 0;
    for (let i = 0; i < 80 && checked < 5; i++) {
      const turn = turnPlayer(st.pub, players)!;
      const before = st.pub as { pile: unknown[] };
      const res = applyMini(st, { a: 'guess', dir: 'up' }, turn.id, players, o)!;
      st = res.st;
      const pub = st.pub as { result: string; pen: number; pile: unknown[]; lastPile: unknown[] };
      expect(turnPlayer(st.pub, players)!.id).not.toBe(turn.id); // next player either way
      if (pub.result === 'wrong' || pub.result === 'same') {
        expect(pub.pen).toBe(before.pile.length + 1);
        expect(pub.lastPile).toHaveLength(before.pile.length + 1);
        expect(pub.pile).toHaveLength(1); // a new starting card
        expect(res.drinks).toEqual([{ id: turn.id, n: pub.pen, why: pub.result }]);
        checked++;
      } else expect(pub.pile).toHaveLength(before.pile.length + 1);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('Up or Down: optional double penalty for the same value', () => {
    const st = initMini('hl', players, rng, { sameDouble: true });
    expect((st.pub as { sameDouble: boolean }).sameDouble).toBe(true);
  });

  it('Opus: roll until a 6, pass left; first-roll 6 lets you choose; holders at the drop lose', () => {
    let st = initMini('opus', players, rng, { opusDice: 1, opusDrop: 60, opusPenalty: 4, opusMusic: 'app' });
    expect(applyMini(st, { a: 'opusRoll', die: 0 }, HOST, players, o)).toBeNull(); // not started
    st = applyMini(st, { a: 'opusStart' }, HOST, players, { rng, now: 0 })!.st;
    let passes = 0;
    let chooses = 0;
    for (let i = 0; i < 400; i++) {
      const pub = st.pub as { dice: { holder: number; choosing: boolean }[] };
      const d = pub.dice[0];
      const holder = players[d.holder];
      const other = players.find((p) => p.id !== holder.id)!;
      const now = 3000 + i * 3000;
      expect(applyMini(st, { a: 'opusRoll', die: 0 }, other.id, players, { rng, now })).toBeNull(); // not your die
      if (d.choosing) {
        chooses++;
        st = applyMini(st, { a: 'opusGive', die: 0, id: other.id }, holder.id, players, { rng, now })!.st;
        expect((st.pub as typeof pub).dice[0].holder).toBe(players.indexOf(other));
        continue;
      }
      const res = applyMini(st, { a: 'opusRoll', die: 0 }, holder.id, players, { rng, now })!;
      // no spamming: the die is still tumbling a moment later
      const again = res.st.pub as typeof pub;
      if (!again.dice[0].choosing) expect(applyMini(res.st, { a: 'opusRoll', die: 0 }, players[again.dice[0].holder].id, players, { rng, now: now + 300 })).toBeNull();
      if ((res.st.pub as typeof pub).dice[0].holder !== d.holder) {
        passes++;
        expect((res.st.pub as typeof pub).dice[0].holder).toBe((d.holder + 1) % players.length);
      }
      st = res.st;
    }
    expect(passes).toBeGreaterThan(5);
    expect(chooses).toBeGreaterThan(0);
    expect(applyMini(st, { a: 'opusTick' }, HOST, players, { rng, now: 30_000 })).toBeNull(); // not yet
    const drop = applyMini(st, { a: 'opusTick' }, HOST, players, { rng, now: 60_000 })!;
    // with YouTube the video's clock decides, never the wall clock
    const ytSt = { ...st, pub: { ...st.pub, music: 'yt' } } as typeof st;
    expect(applyMini(ytSt, { a: 'opusTick' }, HOST, players, { rng, now: 600_000 })).toBeNull();
    const holder = players[(st.pub as { dice: { holder: number }[] }).dice[0].holder];
    expect(drop.drinks).toEqual([{ id: holder.id, n: 4, why: 'opus' }]);
    expect(validMiniPub(JSON.parse(JSON.stringify(drop.st.pub)))).not.toBeNull();
  });

  it('Opus: two dice on one player = penalty, and the die moves on', () => {
    let st = initMini('opus', players, rng, { opusDice: 2 });
    st = applyMini(st, { a: 'opusStart' }, HOST, players, { rng, now: 0 })!.st;
    const pub = st.pub as { dice: { holder: number; fresh: boolean; choosing: boolean; value: number; rolls: number }[] };
    // force die 0 to choose, then give it to the holder of die 1
    pub.dice[0] = { ...pub.dice[0], choosing: true };
    const target = players[pub.dice[1].holder];
    const res = applyMini(st, { a: 'opusGive', die: 0, id: target.id }, HOST, players, { rng, now: 1 })!;
    expect(res.drinks).toEqual([{ id: target.id, n: 1, why: 'collision' }]);
    const after = res.st.pub as typeof pub;
    expect(after.dice[0].holder).not.toBe(after.dice[1].holder);
  });

  it('Horse Race (casino): bet chips on a suit; a winning horse pays 4x', () => {
    let st = initMini('horse', players, rng);
    st = applyMini(st, { a: 'bet', suit: 3, amount: 100 }, 'b', players, o)!.st;
    st = applyMini(st, { a: 'bet', suit: 1, amount: 50 }, 'c', players, o)!.st;
    expect(applyMini(st, { a: 'bet', suit: 1, amount: 5000 }, 'a', players, o)).toBeNull(); // more than you have
    expect(applyMini(st, { a: 'start' }, 'b', players, o)).toBeNull(); // only the host starts
    st = applyMini(st, { a: 'start' }, 'a', players, { rng, host: true })!.st;
    const chipsAtStart = (st.pub as { chips: Record<string, number> }).chips;
    expect(chipsAtStart.b).toBe(900);
    for (let i = 0; i < 60 && (st.pub as { phase: string }).phase === 'race'; i++) st = applyMini(st, { a: 'tick' }, HOST, players, o)!.st;
    const pub = st.pub as { phase: string; winner: number; chips: Record<string, number>; payouts: Record<string, number> };
    expect(pub.phase).toBe('done');
    const bWon = pub.winner === 3;
    expect(pub.chips.b).toBe(bWon ? 900 + 400 : 900);
    expect(validMiniPub(JSON.parse(JSON.stringify(st.pub)))).not.toBeNull();
  });

  it('Ring of Fire: you draw the card you tap, it lands on the pile; breaking the ring = drink the cup', () => {
    let st = initMini('kings', players, rng);
    const turn = turnPlayer(st.pub, players)!;
    st = applyMini(st, { a: 'draw', slot: 10 }, turn.id, players, o)!.st;
    const pub = st.pub as { ring: string; pile: { s: number }[] };
    expect(pub.ring[10]).toBe('0');
    expect(pub.pile[0].s).toBe(10);
    expect(applyMini(st, { a: 'draw', slot: 10 }, HOST, players, o)).toBeNull(); // already taken
    const res = applyMini(st, { a: 'broke' }, 'c', players, o)!;
    expect(res.drinks).toEqual([{ id: 'c', n: 2, why: 'ring' }]); // 2 sips by default (1–3)
    expect(validMiniPub(JSON.parse(JSON.stringify(st.pub)))).not.toBeNull();
  });

  it("King's Cup: card rules, mates, roles and the 4th King ends the game", () => {
    let st = initMini('kings', players, rng, { ringPen: 3 });
    let slot = 0;
    let sawMate = false;
    for (let guard = 0; guard < 200; guard++) {
      const pub = st.pub as { need: string | null; drawer: string | null; over: boolean; mates: string[][]; thumb: string | null; qm: string | null; kings: number };
      if (pub.over) break;
      const drawer = pub.drawer!;
      if (pub.need === 'give') {
        // the next card can't be drawn before the 2 is given out
        expect(applyMini(st, { a: 'draw', slot }, turnPlayer(st.pub, players)!.id, players, o)).toBeNull();
        st = applyMini(st, { a: 'give', id: players[0].id }, drawer, players, o)!.st;
        continue;
      }
      if (pub.need === 'mate') {
        const mate = players.find((p) => p.id !== drawer)!.id;
        st = applyMini(st, { a: 'mate', id: mate }, drawer, players, o)!.st;
        // when one mate drinks, the other drinks the same
        const r = applyMini(st, { a: 'broke' }, drawer, players, o)!;
        expect(r.drinks).toEqual([{ id: drawer, n: 3, why: 'ring' }, { id: mate, n: 3, why: 'mate' }]);
        sawMate = true;
        continue;
      }
      if (pub.need === 'rule') {
        st = applyMini(st, { a: 'rule', text: '  no   saying yes ' }, drawer, players, o)!.st;
        expect((st.pub as { rules: string[] }).rules.at(-1)).toBe('no saying yes');
        continue;
      }
      if (pub.need === 'loser') {
        st = applyMini(st, { a: 'skip' }, drawer, players, o)!.st;
        continue;
      }
      const turn = turnPlayer(st.pub, players)!;
      const res = applyMini(st, { a: 'draw', slot: slot++ }, turn.id, players, o)!;
      st = res.st;
      const top = (st.pub as { pile: { c: { rank: string } }[] }).pile.at(-1)!.c.rank;
      if (top === '5') expect((st.pub as { thumb: string }).thumb).toBe(turn.id);
      if (top === 'Q') expect((st.pub as { qm: string }).qm).toBe(turn.id);
      expect(validMiniPub(JSON.parse(JSON.stringify(st.pub)))).not.toBeNull();
    }
    const end = st.pub as { over: boolean; kings: number; event: string };
    expect(end.over).toBe(true);
    expect(end.kings).toBe(4);
    expect(end.event).toBe('king4');
    expect(sawMate).toBe(true);
    expect(validAction({ a: 'rule', text: 'x'.repeat(500) })).toBeNull();
  });

  it('rejects host-only or malformed actions from guests', () => {
    expect(validAction({ a: 'start' })).toBeNull();
    expect(validAction({ a: 'tick' })).toBeNull();
    expect(validAction({ a: 'flip', r: 9, i: 0 })).toBeNull();
    expect(validAction({ a: 'draw', slot: 99 })).toBeNull();
    expect(validAction({ a: 'bet', suit: 2 })).toEqual({ a: 'bet', suit: 2 });
    expect(validMiniPub({ kind: 'bus', up: [] })).toBeNull();
  });
});

describe('casino', async () => {
  const { initCasino, casinoAct, START_CHIPS } = await import('../src/game/casino');
  const rng = seeded(11);

  it('bets, wins or loses chips, and Double or Nothing only after a win', () => {
    let st = initCasino('redblack', players, rng);
    expect(Object.values(st.chips)).toEqual([START_CHIPS, START_CHIPS, START_CHIPS]);
    for (let i = 0; i < 60; i++) {
      const me = players[st.turn];
      const before = st.chips[me.id];
      st = casinoAct(st, { a: 'bet', amount: 50 }, players, rng)!;
      if (st.phase === 'guess') {
        expect(casinoAct(st, { a: 'double' }, players, rng)).toBeNull();
        st = casinoAct(st, { a: 'guess', choice: 'red' }, players, rng)!;
      }
      if (st.phase === 'won') st = casinoAct(st, { a: 'collect' }, players, rng)!;
      expect(st.chips[me.id]).not.toBe(Number.NaN);
      void before;
      st = casinoAct(st, { a: 'next' }, players, rng)!;
    }
    const total = Object.values(st.chips).reduce((a, b) => a + b, 0);
    expect(total).not.toBe(3 * START_CHIPS); // chips moved around
  });

  it('High Card: everyone pays the ante and the highest card takes the pot', () => {
    const st = casinoAct(initCasino('highcard', players, rng), { a: 'deal' }, players, rng)!;
    expect(st.pot).toBe(150);
    expect(st.winners.length).toBeGreaterThan(0);
    const total = Object.values(st.chips).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(3 * START_CHIPS - 2); // nothing lost except rounding on a split
  });
});

describe('christmas', async () => {
  const { JUL } = await import('../src/content/jul');
  it('mixes challenges, quiz, Santa and chaos every 7th card', () => {
    let s = newSession('jul-mix', players);
    const c = { ...ctx(), jul: JUL.en };
    for (let i = 0; i < 30; i++) s = advance(s, c, 0);
    const kinds = new Set(s.history.map((h) => h.kind));
    expect(kinds.has('xmas')).toBe(true);
    expect(kinds.has('quiz')).toBe(true);
    expect(s.history[6].kind).toBe('chaos');
    expect(JSON.stringify(s.history)).not.toMatch(/\{(p|p2|n\d|santa)\}/);
  });

  it('has the same amount of Christmas content in both languages', () => {
    const shape = (j: typeof JUL.en) => [j.challenges.length, j.quiz.length, j.never.length, j.likely.length, j.chaos.length];
    expect(shape(JUL.no)).toEqual(shape(JUL.en));
  });
});

describe('casino tables', async () => {
  const C = await import('../src/game/casinoGames');
  const M = await import('../src/game/minigames');
  const rng = seeded(21);
  const card = (r: string, su = '♠') => ({ rank: r, suit: su }) as never;

  it('poker hand ranking', () => {
    const rank = (cs: string[]) => C.bestHand(cs.map((c) => card(c.slice(0, -1), c.slice(-1))));
    expect(rank(['A♠', 'K♠', 'Q♠', 'J♠', '10♠', '2♥', '3♦'])[0]).toBe(8); // royal / straight flush
    expect(rank(['9♠', '9♥', '9♦', '9♣', '2♠', '3♥', '4♦'])[0]).toBe(7);
    expect(rank(['9♠', '9♥', '9♦', '4♣', '4♠', '3♥', '2♦'])[0]).toBe(6);
    expect(rank(['A♥', '2♠', '3♦', '4♣', '5♠', 'K♥', 'Q♦'])).toEqual([4, 5]); // wheel straight
    expect(C.compareRank(rank(['A♠', 'A♥', 'K♦', 'Q♣', 'J♠', '2♥', '3♦']), rank(['A♦', 'A♣', 'K♠', 'Q♥', '10♠', '2♣', '3♣']))).toBeGreaterThan(0); // kicker
  });

  it('side pots: an all-in player only wins what they could match', () => {
    // a all-in for 100, b and c put in 300 each; a has the best hand, b beats c
    const strength: Record<string, number[]> = { a: [9], b: [5], c: [1] };
    const won = C.settlePots(['a', 'b', 'c'], { a: 100, b: 300, c: 300 }, new Set(), (id) => strength[id]);
    expect(won).toEqual({ a: 300, b: 400 });
    // a folded player's chips go to the winner
    expect(C.settlePots(['a', 'b'], { a: 50, b: 50 }, new Set(['a']), () => [1])).toEqual({ b: 100 });
  });

  it('roulette pays the right odds and zero loses outside bets', () => {
    expect(C.rouletteReturn({ t: 'num', n: 17, amt: 10 }, 17)).toBe(360);
    expect(C.rouletteReturn({ t: 'red', amt: 10 }, 1)).toBe(20);
    expect(C.rouletteReturn({ t: 'red', amt: 10 }, 0)).toBe(0);
    expect(C.rouletteReturn({ t: 'd2', amt: 10 }, 20)).toBe(30);
    let st = M.initMini('roulette', players, rng);
    st = M.applyMini(st, { a: 'rbet', t: 'red', amt: 100 }, 'a', players, { rng })!.st;
    expect(M.applyMini(st, { a: 'rspin' }, 'b', players, { rng })).toBeNull(); // only the host spins
    st = M.applyMini(st, { a: 'rspin' }, 'a', players, { rng, host: true })!.st;
    const pub = st.pub as { result: number; chips: Record<string, number> };
    expect(pub.chips.a).toBe(pub.result !== 0 && C.RED_NUMBERS.has(pub.result) ? 1100 : 900);
  });

  it('roulette spins by itself when everyone is ready', () => {
    let st = M.initMini('roulette', players, rng);
    st = M.applyMini(st, { a: 'rbet', t: 'black', amt: 50 }, 'a', players, { rng })!.st;
    for (const p of players.slice(0, -1)) st = M.applyMini(st, { a: 'rready' }, p.id, players, { rng })!.st;
    expect((st.pub as { phase: string }).phase).toBe('bet');
    // betting again takes you off the ready list
    st = M.applyMini(st, { a: 'rbet', t: 'odd', amt: 10 }, 'a', players, { rng })!.st;
    expect((st.pub as { ready: string[] }).ready).not.toContain('a');
    st = M.applyMini(st, { a: 'rready' }, 'a', players, { rng })!.st;
    st = M.applyMini(st, { a: 'rready' }, players[players.length - 1].id, players, { rng })!.st;
    expect((st.pub as { phase: string; spins: number }).phase).toBe('result');
    // any player can start the next round, and it comes from a phone
    expect(M.validAction({ a: 'rready' })).toEqual({ a: 'rready' });
    expect(M.validAction({ a: 'rnext' })).toEqual({ a: 'rnext' });
    st = M.applyMini(st, { a: 'rnext' }, 'b', players, { rng })!.st;
    expect((st.pub as { phase: string; ready: string[] }).phase).toBe('bet');
  });

  it('blackjack: ready to deal, everyone plays at once, autonomous dealer, chips add up', () => {
    type Pub = {
      phase: string; order: string[]; dealer: { rank: string }[]; holeDown: boolean; chips: Record<string, number>;
      hands: Record<string, { status: string; result: string | null; payout: number; bet: number; cards: unknown[] }[]>;
      active: Record<string, number>; insurance: Record<string, number>; ready: string[];
    };
    for (let round = 0; round < 40; round++) {
      let st = M.initMini('blackjack', players, rng);
      st = M.applyMini(st, { a: 'bjbet', amt: 100 }, 'a', players, { rng })!.st;
      st = M.applyMini(st, { a: 'bjbet', amt: 50 }, 'b', players, { rng })!.st;
      // nobody can deal: the cards come when everyone (c sits out) is ready
      expect(M.validAction({ a: 'bjdealer' })).toBeNull();
      st = M.applyMini(st, { a: 'bjready' }, 'a', players, { rng })!.st;
      st = M.applyMini(st, { a: 'bjready' }, 'b', players, { rng })!.st;
      expect((st.pub as unknown as Pub).phase).toBe('bet');
      st = M.applyMini(st, { a: 'bjready' }, 'c', players, { rng })!.st;
      let pub = st.pub as unknown as Pub;
      expect(pub.phase).not.toBe('bet');
      expect(pub.order).toEqual(['a', 'b']);
      // the hole card is never sent to the phones
      expect(JSON.stringify(st.pub)).not.toMatch(/hole"?:\s*\{/);
      for (let i = 0; i < 40 && pub.phase !== 'done'; i++) {
        if (pub.phase === 'insurance') {
          for (const id of pub.order) if (!(id in pub.insurance)) st = M.applyMini(st, { a: 'bjins', take: id === 'a' }, id, players, { rng })!.st;
        } else if (pub.phase === 'play') {
          // both players may act in the same moment
          for (const id of pub.order) {
            const h = pub.hands[id][pub.active[id] ?? 0];
            if (h?.status !== 'playing') continue;
            const canSplit = h.cards.length === 2 && C.bjCanSplit(h as never, pub.hands[id].length);
            const move = canSplit ? 'split' : C.bjValue(h.cards as never).total < 15 ? 'hit' : 'stand';
            st = M.applyMini(st, { a: move } as never, id, players, { rng })!.st;
            pub = st.pub as unknown as Pub;
          }
          expect(M.applyMini(st, { a: 'hit' }, 'c', players, { rng })).toBeNull(); // c sat out
        } else if (pub.phase === 'dealer') {
          expect(M.applyMini(st, { a: 'bjdealer' }, 'a', players, { rng })).toBeNull(); // only the host runs the dealer
          st = M.applyMini(st, { a: 'bjdealer' }, 'a', players, { rng, host: true })!.st;
        }
        pub = st.pub as unknown as Pub;
      }
      expect(pub.phase).toBe('done');
      expect(pub.holeDown).toBe(false);
      const anyStand = pub.order.some((id) => pub.hands[id].some((h) => h.status === 'stand'));
      const dealerBJ = pub.dealer.length === 2 && C.bjValue(pub.dealer as never).total === 21;
      if (anyStand && !dealerBJ) expect(C.bjValue(pub.dealer as never).total).toBeGreaterThanOrEqual(17);
      // chips: start − stakes + payouts (+ insurance 3× when the dealer has blackjack)
      for (const id of ['a', 'b']) {
        const staked = pub.hands[id].reduce((s, h) => s + h.bet, 0) + (pub.insurance[id] ?? 0);
        const back = pub.hands[id].reduce((s, h) => s + h.payout, 0) + (dealerBJ ? (pub.insurance[id] ?? 0) * 3 : 0);
        expect(pub.chips[id]).toBe(1000 - staked + back);
      }
      expect(pub.chips.c).toBe(1000);
      expect(M.validMiniPub(JSON.parse(JSON.stringify(st.pub)))).not.toBeNull();
      st = M.applyMini(st, { a: 'bjnext' }, 'b', players, { rng })!.st;
      expect((st.pub as unknown as Pub).phase).toBe('bet');
    }
  });

  it('poker: a full hand keeps chips constant and only the actor may act', () => {
    let st = M.initMini('poker', players, rng);
    st = M.applyMini(st, { a: 'pdeal' }, 'a', players, { rng, host: true })!.st;
    expect(JSON.stringify(st.pub)).not.toMatch(/holes/);
    for (let i = 0; i < 60; i++) {
      const pub = st.pub as { phase: string; order: string[]; toAct: number; currentBet: number; seats: Record<string, { bet: number }> };
      if (pub.phase === 'showdown') break;
      const id = pub.order[pub.toAct];
      const other = pub.order.find((x) => x !== id)!;
      expect(M.applyMini(st, { a: 'check' }, other, players, { rng })).toBeNull();
      const toCall = pub.currentBet - pub.seats[id].bet;
      st = M.applyMini(st, toCall > 0 ? { a: 'call' } : { a: 'check' }, id, players, { rng })!.st;
    }
    const pub = st.pub as { phase: string; board: unknown[]; chips: Record<string, number>; winners: unknown[] };
    expect(pub.phase).toBe('showdown');
    expect(pub.board).toHaveLength(5);
    expect(Object.values(pub.chips).reduce((a, b) => a + b, 0)).toBe(3000);
    expect(pub.winners.length).toBeGreaterThan(0);
    expect(M.validMiniPub(JSON.parse(JSON.stringify(st.pub)))).not.toBeNull();
  });

  it('poker: everyone folds to a raise → raiser wins the blinds', () => {
    let st = M.initMini('poker', players, rng);
    st = M.applyMini(st, { a: 'pdeal' }, 'a', players, { rng, host: true })!.st;
    const first = (st.pub as { order: string[]; toAct: number }).order[(st.pub as { toAct: number }).toAct];
    st = M.applyMini(st, { a: 'raise', to: 60 }, first, players, { rng })!.st;
    for (let i = 0; i < 3; i++) {
      const pub = st.pub as { phase: string; order: string[]; toAct: number };
      if (pub.phase === 'showdown') break;
      st = M.applyMini(st, { a: 'fold' }, pub.order[pub.toAct], players, { rng })!.st;
    }
    const pub = st.pub as { winners: { id: string; amount: number; cat: number }[]; chips: Record<string, number> };
    expect(pub.winners).toEqual([{ id: first, amount: 90, cat: -1 }]);
    expect(Object.values(pub.chips).reduce((a, b) => a + b, 0)).toBe(3000);
  });

  it('turn games online: only the player whose turn it is can bet', () => {
    let st = M.initMini('ccard', players, rng, { casinoGame: 'redblack' });
    const turn = M.turnPlayer(st.pub, players)!;
    const other = players.find((p) => p.id !== turn.id)!;
    expect(M.applyMini(st, { a: 'cc', move: { a: 'bet', amount: 50 } }, other.id, players, { rng })).toBeNull();
    st = M.applyMini(st, { a: 'cc', move: { a: 'bet', amount: 50 } }, turn.id, players, { rng })!.st;
    expect((st.pub as { bet: number }).bet).toBeGreaterThan(0);
    expect(M.validAction({ a: 'rspin' })).toBeNull(); // host-only moves can't come from phones
    expect(M.validAction({ a: 'pdeal' })).toBeNull();
    expect(M.validAction({ a: 'raise', to: 40 })).toEqual({ a: 'raise', to: 40 });
  });
});

describe('penalty size', () => {
  it('scales sips but never past 10 (unless the card itself says more)', () => {
    expect(scaleSips(3, 1)).toBe(3);
    expect(scaleSips(3, 2)).toBe(6);
    expect(scaleSips(3, 3)).toBe(9);
    expect(scaleSips(5, 3)).toBe(10);
    expect(scaleSips(12, 2)).toBe(12);
  });
});

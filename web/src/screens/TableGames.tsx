import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app-context';
import { addScore, isRed, type PlayingCard } from '../game/engine';
import {
  HORSE_FINISH, HOST, OPUS_ROLL_MS, RING_SIZE, SUIT_LIST, applyMini, casinoGameOf, initMini, miniOptions, ringLeft, turnPlayer,
  type Drink, type MiniAction, type MiniKind, type MiniPub, type MiniState,
} from '../game/minigames';
import { PACKS } from '../i18n';
import type { Player } from '../game/types';
import { loadTable, saveTable } from '../store';
import { Avatar } from '../ui/kit';
import { boardAnimMs } from '../game/board';
import { BoardView } from './BoardGame';
import { Die3D } from '../ui/Die3D';
import { DrinkOverlay, TurnBanner, type DrinkItem } from '../ui/fx';
import { sfx, vibrate } from '../feedback';
import { opusAudio, playOpus, stopOpus } from '../opusSong';
import { GameShell, PickPlayer } from './SpecialGames';
import { BlackjackView, CTurnView, PokerView, RouletteView } from './CasinoTables';

export interface TableProps {
  pub: MiniPub;
  players: Player[];
  /** my player id (online); null when playing on one phone */
  me: string | null;
  isHost: boolean;
  online: boolean;
  /** host is acting for a player who left their phone */
  override?: boolean;
  act: (a: MiniAction) => void;
  /** Poker: my hole cards (online) / everyone's on one phone */
  holes?: PlayingCard[] | null;
  localHoles?: Record<string, PlayingCard[]>;
}

/** Group drinks per player into overlay rows. */
export function drinkItems(drinks: Drink[], players: Player[]): DrinkItem[] {
  const map = new Map<string, DrinkItem>();
  for (const d of drinks) {
    const p = players.find((x) => x.id === d.id);
    if (!p) continue;
    const cur = map.get(d.id) ?? { name: p.name, n: 0, chug: false };
    cur.n += d.n;
    cur.chug ||= !!d.chug;
    map.set(d.id, cur);
  }
  return [...map.values()];
}

/** Strict turns: online only the player whose turn it is may act (the host too), unless the host overrides. */
function useCanAct(props: TableProps) {
  return (p: Player | null) => !props.online || !!props.override || (!!p && p.id === props.me);
}

/* ---------------- shared bits ---------------- */

export function BigCard({ card, animKey, className = '' }: { card: PlayingCard | null; animKey?: string | number; className?: string }) {
  if (!card) return <div className={`pcard back ${className}`} aria-hidden="true">🍻</div>;
  return (
    <div key={animKey} className={`pcard flip-in${isRed(card) ? ' red' : ''} ${className}`} role="img" aria-label={`${card.rank} ${card.suit}`}>
      <div className="corner">
        {card.rank}
        <br />
        {card.suit}
      </div>
      <div className="center">{card.suit}</div>
      <div className="corner end">
        {card.rank}
        <br />
        {card.suit}
      </div>
    </div>
  );
}

/** Reveal something a moment after a state change (lets the animation play first). */
function useDelayed<T>(value: T, key: unknown, ms: number): T | null {
  const [shown, setShown] = useState<T | null>(value);
  useEffect(() => {
    setShown(null);
    const id = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shown;
}

/* ---------------- Three Man ---------------- */

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export function Die({ value, animKey }: { value: number; animKey: string }) {
  return (
    <div key={animKey} className={`die tumble${value === 3 ? ' three' : ''}`} role="img" aria-label={String(value)}>
      {Array.from({ length: 9 }, (_, i) => (PIPS[value].includes(i) ? <i key={i} /> : <span key={i} />))}
    </div>
  );
}

export function DiceView(props: TableProps) {
  const { t } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'dice' }>;
  const canAct = useCanAct(props);
  const turn = turnPlayer(pub, props.players);
  const events = useDelayed(pub.events, pub.rolls, 650);
  const tm = props.players.find((p) => p.id === pub.threeMan);

  useEffect(() => {
    if (pub.rolls) sfx.spin();
  }, [pub.rolls]);

  const text = (e: (typeof pub.events)[number]) => {
    switch (e.k) {
      case 'newThree':
        return t.dice.newThree(e.p ?? '');
      case 'three':
        return t.dice.three(e.p ?? '', e.n ?? 1);
      case 'seven':
        return t.dice.seven(e.p ?? '');
      case 'eleven':
        return t.dice.eleven(e.p ?? '');
      case 'nine':
        return t.dice.nine;
      case 'double':
        return t.dice.double(e.n ?? 1);
      case 'nothing':
        return t.dice.nothing(e.p ?? '');
      case 'again':
        return t.dice.again;
    }
  };

  return (
    <>
      <div className="card-area" style={{ flexDirection: 'column', gap: 16, textAlign: 'center' }}>
        {props.online && turn && <TurnBanner mine={turn.id === props.me} name={turn.name} />}
        <div className="badge-line">
          {!props.online && turn && <span className="chip-btn">🎲 {t.game.yourTurn(turn.name)}</span>}
          <span className="chip-btn">3️⃣ {tm ? `${t.dice.threeMan}: ${tm.name}` : t.dice.none}</span>
        </div>
        <div className="dice-row">
          <Die value={pub.d[0]} animKey={`a${pub.rolls}`} />
          <Die value={pub.d[1]} animKey={`b${pub.rolls}`} />
        </div>
        <div className="stack" style={{ gap: 6, minHeight: 96 }} aria-live="polite">
          {(events ?? []).map((e, i, all) => (
            <div key={`${pub.rolls}-${i}`} className="drink-row" style={{ animationDelay: `${i * 0.1}s`, fontWeight: i === all.length - 1 ? 600 : 800, fontSize: 18, color: i === all.length - 1 ? 'var(--text-2)' : 'var(--text)' }}>
              {text(e)}
            </div>
          ))}
        </div>
      </div>
      <div className="game-bottom">
        <button className="btn btn-primary" onClick={() => props.act({ a: 'roll' })} disabled={!canAct(turn)}>
          🎲 {canAct(turn) ? t.dice.roll : t.fx.waitingFor(turn?.name ?? '')}
        </button>
      </div>
    </>
  );
}

/* ---------------- Ride the Bus ---------------- */

export function BusView(props: TableProps) {
  const { t, settings } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'bus' }>;
  const canAct = useCanAct(props);
  const rider = turnPlayer(pub, props.players);
  const mine = canAct(rider);
  const meIsRider = !props.online || rider?.id === props.me;
  const flipped = pub.up.flat().filter(Boolean).length;
  const name = (id: string) => props.players.find((p) => p.id === id)?.name ?? '';

  useEffect(() => {
    if (pub.phase !== 'ride') return;
    if (pub.status === 'bust') sfx.fail();
    else if (pub.status === 'off') sfx.success();
    else if (flipped) sfx.card();
  }, [pub.status, flipped, pub.phase]);
  // after everyone has drawn: keep all the cards on screen a few seconds before going on
  const [reveal, setReveal] = useState(false);
  const revealN = useRef(pub.revealed?.n ?? 0);
  useEffect(() => {
    const n = pub.revealed?.n ?? 0;
    if (n === revealN.current) return;
    revealN.current = n;
    setReveal(true);
    const id = setTimeout(() => setReveal(false), 3800);
    return () => clearTimeout(id);
  }, [pub.revealed?.n]);
  const picked = Object.keys(pub.picks).length;
  useEffect(() => {
    if (picked) sfx.card();
  }, [picked]);

  /* ---- the draw just finished: show everyone's card for a moment ---- */
  if (reveal && pub.revealed) {
    const rv = pub.revealed;
    return (
      <div className="card-area" style={{ flexDirection: 'column', gap: 14, justifyContent: 'flex-start' }}>
        <div className="round-head">
          <div className="round-title">{rv.tie ? `🤝 ${t.bus.tieTitle}` : `🚌 ${t.bus.rides(rv.low.map(name).join(' & '))}`}</div>
          <div className="round-sub">{rv.tie ? t.bus.tie(rv.low.map(name).join(' & ')) : t.bus.lowest}</div>
        </div>
        <div className="pick-cards">
          {props.players.map((p) => {
            const c = rv.picks[p.id];
            if (!c) return null;
            const low = rv.low.includes(p.id);
            return (
              <div key={p.id} className={`pick-card reveal${low ? ' lowest' : ''}`}>
                <span className={`mini-card up${isRed(c) ? ' red' : ''}`}>
                  <span>
                    {c.rank}
                    <br />
                    {c.suit}
                  </span>
                </span>
                <span className="pick-name">{p.id === props.me ? t.common.you : p.name}</span>
              </div>
            );
          })}
        </div>
        <div className="reveal-bar" aria-hidden="true">
          <i />
        </div>
      </div>
    );
  }

  /* ---- who takes the bus: everyone draws, lowest card rides ---- */
  if (pub.phase === 'pick') {
    const tie = pub.contenders.length < props.players.length && pub.pickRound > 1;
    const iCanPick = props.online && props.me && pub.contenders.includes(props.me) && !pub.picks[props.me];
    return (
      <>
        <div className="card-area" style={{ flexDirection: 'column', gap: 14, justifyContent: 'flex-start' }}>
          <div className="round-head">
            <div className="round-title">🚌 {t.bus.whoRides}</div>
            <div className="round-sub">{tie ? t.bus.tie(pub.contenders.map(name).join(' & ')) : t.bus.pickHint}</div>
          </div>
          <div className="pick-cards">
            {props.players.map((p, i) => {
              const c = pub.picks[p.id];
              const inDraw = pub.contenders.includes(p.id);
              const can = inDraw && !c && (props.online ? props.override || p.id === props.me : true);
              return (
                <button
                  key={`${p.id}-${pub.pickRound}`}
                  className={`pick-card deal-in${!inDraw ? ' out' : ''}`}
                  style={{ ['--i' as string]: i }}
                  disabled={!can}
                  onClick={() => props.act(props.online && !props.override ? { a: 'pick' } : { a: 'pick', id: p.id })}
                >
                  <span className={`mini-card ${c ? 'up flip-in' : ''}${c && isRed(c) ? ' red' : ''}`}>
                    {c ? (
                      <span>
                        {c.rank}
                        <br />
                        {c.suit}
                      </span>
                    ) : (
                      '🍻'
                    )}
                  </span>
                  <span className="pick-name">{p.id === props.me ? t.common.you : p.name}</span>
                </button>
              );
            })}
          </div>
          <p className="footnote" style={{ textAlign: 'center' }}>{t.bus.lowestRides}</p>
        </div>
        <div className="game-bottom">
          {props.online ? (
            <button className="btn btn-primary" onClick={() => props.act({ a: 'pick' })} disabled={!iCanPick}>
              🃏 {iCanPick ? t.bus.drawYours : t.bus.waitDraw}
            </button>
          ) : (
            <p className="hint" style={{ flex: 1 }}>{t.bus.tapEach}</p>
          )}
        </div>
      </>
    );
  }

  const riderCard = rider ? pub.picks[rider.id] : undefined;
  return (
    <>
      {pub.status === 'off' && (
        <>
          <div className="drive-off" aria-hidden="true">
            {/* the bus emoji faces left: mirror it so it drives forwards (to the right), exhaust behind */}
            <span className="exhaust">💨</span>
            <span className="bus-forward">🚌</span>
          </div>
        </>
      )}
      <div className="card-area" style={{ flexDirection: 'column', gap: 10 }}>
        {props.online && rider ? <TurnBanner mine={rider.id === props.me} name={rider.name} /> : null}
        {rider && (
          <div className="round-sub" style={{ textAlign: 'center' }}>
            🚌 {t.bus.chosen(rider.name, riderCard ? `${riderCard.rank}${riderCard.suit}` : '')}
          </div>
        )}
        <div className={`pyramid${pub.status === 'bust' ? ' shake' : ''}`} key={`p${pub.deals}`}>
          {pub.up.map((row, r) => (
            <div key={r} className={`pyr-row${r === pub.row && pub.status === 'play' && mine ? ' active' : ''}`}>
              <span className="row-label">{r + 1}🍺</span>
              {row.map((c, i) => {
                const bad = pub.bust && pub.bust[0] === r && pub.bust[1] === i;
                const idx = [0, 5, 9, 12, 14][r] + i; // deal bottom row first
                return (
                  <button
                    key={`${pub.deals}-${r}-${i}-${c ? 'u' : 'd'}`}
                    className={`mini-card ${c ? 'up flip-in' : 'deal-in'}${c && isRed(c) ? ' red' : ''}${bad ? ' bad glow-bad' : ''}${r > pub.row && !c ? ' dim' : ''}`}
                    style={{ ['--i' as string]: idx }}
                    onClick={() => props.act({ a: 'flip', r, i })}
                    disabled={!mine || r !== pub.row || !!c || pub.status !== 'play'}
                    aria-label={c ? `${c.rank}${c.suit}` : t.bus.row(r + 1)}
                  >
                    {c ? (
                      <span>
                        {c.rank}
                        <br />
                        {c.suit}
                      </span>
                    ) : (
                      '🍻'
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="event-line" aria-live="polite">
          {pub.status === 'bust' &&
            (meIsRider ? (
              <span className="result-big bad">{t.bus.face(t.penalty(settings.drink, (pub.bust?.[0] ?? 0) + 1))}</span>
            ) : (
              <span className="small-note">{t.bus.otherBust(rider?.name ?? '', t.penalty(settings.drink, (pub.bust?.[0] ?? 0) + 1))}</span>
            ))}
          {pub.status === 'off' && <span className="result-big good">{t.bus.off(rider?.name ?? t.common.you)}</span>}
          {pub.status === 'play' && (pub.row > 0 ? `${t.bus.safe} · ${t.bus.row(pub.row + 1)}` : `${t.bus.tap} · ${t.bus.row(1)}`)}
        </p>
      </div>
      <div className="game-bottom">
        {pub.status === 'bust' && (
          <button className="btn btn-primary" onClick={() => props.act({ a: 'retry' })} disabled={!mine}>
            🔁 {mine ? t.bus.retry : t.fx.waitingFor(rider?.name ?? '')}
          </button>
        )}
        {pub.status === 'off' && (
          <button className="btn btn-primary" onClick={() => props.act({ a: 'newRound' })} disabled={!mine}>
            🃏 {t.bus.newRound}
          </button>
        )}
        {pub.status === 'play' && <p className="hint" style={{ flex: 1 }}>{mine ? t.bus.tap : t.fx.waitingFor(rider?.name ?? '')}</p>}
      </div>
    </>
  );
}

/* ---------------- Horse Race ---------------- */


export function HorseView(props: TableProps) {
  const { t } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'horse' }>;
  const host = !props.online || props.isHost;
  const [acting, setActing] = useState<string | null>(props.players[0]?.id ?? null);
  const who = props.online ? props.me : acting;
  const mySuit = who ? (pub.bets[who] ?? 0) : 0;
  const myStake = who ? (pub.stakes[who] ?? 0) : 0;
  const myChips = who ? (pub.chips[who] ?? 0) : 0;

  useEffect(() => {
    if (pub.phase === 'race' && pub.last) sfx.tick();
    if (pub.phase === 'done') sfx.boom();
  }, [pub.pos.join(','), pub.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = (id: string) => props.players.find((p) => p.id === id)?.name ?? '';
  const bet = (suit: number, amount?: number) => {
    if (!who) return;
    sfx.tap();
    props.act({ a: 'bet', suit, ...(amount !== undefined ? { amount } : {}), ...(props.online ? {} : { id: who }) });
  };

  return (
    <>
      <div className="chip-strip">
        {props.players.map((p) => (
          <button key={p.id} className={`chip-player${p.id === who ? ' on' : ''}`} onClick={() => !props.online && setActing(p.id)} disabled={props.online} style={{ opacity: 1 }}>
            <Avatar name={p.name} color={p.color} />
            <span className="cp-name">{props.online && p.id === props.me ? t.table.you : p.name}</span>
            <span key={pub.chips[p.id]} className="cp-chips">🪙 {pub.chips[p.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="card-area" style={{ flexDirection: 'column', gap: 12, justifyContent: 'flex-start', overflowY: 'auto' }}>
        <div className={`track${pub.phase === 'race' ? ' racing' : ''}`} aria-live="polite">
          {SUIT_LIST.map((suit, i) => (
            <div key={suit} className={`lane deal-in${pub.winner === i ? ' win' : ''}`} style={{ ['--i' as string]: i }}>
              <i className="finish" />
              <span className="horse" style={{ left: `calc(${pub.pos[i] / HORSE_FINISH} * (100% - 76px) + 6px)` }}>
                <span className="runner" aria-hidden="true">🐎</span>
                <span className={`suit${i === 1 || i === 2 ? ' red' : ''}`}>{suit}</span>
              </span>
              <span className="lane-bets">
                {Object.entries(pub.stakes)
                  .filter(([id]) => (pub.bets[id] ?? 0) === i)
                  .map(([id, amt]) => `${name(id)} ${amt}`)
                  .join(' · ')}
              </span>
            </div>
          ))}
        </div>

        {pub.phase === 'race' && pub.last && (
          <div key={pub.pos.join(',')} className="chip-btn last-card" style={{ fontSize: 20 }}>
            🃏 <span style={{ color: isRed(pub.last) ? '#e0245e' : undefined }}>{pub.last.rank}{pub.last.suit}</span>
          </div>
        )}

        {pub.phase === 'done' && pub.winner !== null && (
          <div className="stack" style={{ gap: 4, textAlign: 'center', width: '100%' }}>
            <div className="result-big good">{t.horse.winner(SUIT_LIST[pub.winner])}</div>
            {pub.backers.map((id) => (
              <div key={id} className="drink-row" style={{ fontWeight: id === props.me ? 900 : 700, color: '#2ecc71' }}>
                {name(id)}: {t.table.horse.won(pub.payouts[id] ?? 0)}
              </div>
            ))}
            {pub.losers.map((l) => (
              <div key={l.id} className="drink-row" style={{ color: l.id === props.me ? 'var(--danger)' : 'var(--text-2)', fontWeight: l.id === props.me ? 800 : 500 }}>
                {name(l.id)}: {t.table.horse.lost(l.n)}
              </div>
            ))}
          </div>
        )}

        {pub.phase === 'bets' && who && (
          <div className="pick-panel" style={{ width: '100%' }}>
            <div className="pick-title">
              🐎 {props.online ? t.horse.yourHorse : `${name(who)} — ${t.horse.yourHorse}`}
            </div>
            <div className="segmented large" style={{ marginTop: 8 }}>
              {SUIT_LIST.map((s2, i) => (
                <button key={s2} aria-pressed={mySuit === i} onClick={() => bet(i)} style={{ fontSize: 24, color: i === 1 || i === 2 ? '#e0245e' : undefined }}>
                  {s2}
                </button>
              ))}
            </div>
            <div className="pick-title" style={{ marginTop: 12 }}>
              🪙 {t.table.horse.stake}: {myStake} <small className="small-note">· {t.table.horse.pays}</small>
            </div>
            <div className="bet-row" style={{ marginTop: 6 }}>
              {[0, 10, 25, 50, 100, 250].map((amt) => (
                <button key={amt} className={`casino-chip${myStake === amt ? ' picked' : ''}`} disabled={amt > myChips} onClick={() => bet(mySuit, amt)}>
                  {amt || '0'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="game-bottom">
        {host ? (
          pub.phase === 'done' ? (
            <button className="btn btn-primary" onClick={() => props.act({ a: 'newRace' })}>
              🐎 {t.horse.again}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => props.act({ a: 'start' })} disabled={pub.phase === 'race' || !Object.keys(pub.stakes).length}>
              🏁 {pub.phase === 'race' ? t.horse.racing : t.horse.start}
            </button>
          )
        ) : (
          <p className="hint" style={{ flex: 1 }}>{pub.phase === 'race' ? t.horse.racing : t.table.waitHost}</p>
        )}
      </div>
    </>
  );
}

/* ---------------- Up or Down ---------------- */

function MiniCard({ c, i, latest }: { c: PlayingCard; i: number; latest?: boolean }) {
  return (
    <span className={`mini-card up${isRed(c) ? ' red' : ''}${latest ? ' flip-in latest' : ''}`} style={{ ['--i' as string]: i }}>
      <span>
        {c.rank}
        <br />
        {c.suit}
      </span>
    </span>
  );
}

export function HlView(props: TableProps) {
  const { t, settings } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'hl' }>;
  const canAct = useCanAct(props);
  const turn = turnPlayer(pub, props.players);
  const mine = canAct(turn);
  const lastPlayer = props.players.find((p) => p.id === pub.last);
  const iAmLast = !props.online || pub.last === props.me;
  const result = useDelayed(pub.result, pub.flips, 420);
  const missed = pub.result === 'wrong' || pub.result === 'same';
  // after a miss, briefly show the full pile that was cleared, then the new starting card
  const showCleared = useDelayed(true, pub.flips, 1900) === null && missed && pub.flips > 0;
  const shownPile = showCleared ? pub.lastPile : pub.pile;
  const top = shownPile[shownPile.length - 1];
  const stripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    stripRef.current?.scrollTo({ left: stripRef.current.scrollWidth, behavior: 'smooth' });
  }, [shownPile.length]);
  useEffect(() => {
    if (!pub.flips) return;
    sfx.card();
    const id = setTimeout(() => (pub.result === 'correct' ? sfx.success() : sfx.fail()), 420);
    return () => clearTimeout(id);
  }, [pub.flips]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="card-area" style={{ flexDirection: 'column', gap: 12, textAlign: 'center' }}>
        {props.online && turn ? (
          <TurnBanner mine={turn.id === props.me} name={turn.name} />
        ) : (
          turn && (
            // one phone: make it obvious whose turn it is
            <div className="turn-big" key={turn.id}>
              <Avatar name={turn.name} color={turn.color} />
              <span>
                <small>{t.ud.turnLabel}</small>
                <b>{turn.name}</b>
              </span>
            </div>
          )
        )}

        <div className="pile-stack">
          {shownPile.slice(-4).map((c, i, arr) => (
            <div key={`${pub.flips}-${shownPile.length - arr.length + i}-${showCleared}`} className="pile-under" style={{ transform: `translate(${(i - arr.length + 1) * 6}px, ${(i - arr.length + 1) * -4}px) rotate(${(i - arr.length + 1) * 3}deg)`, zIndex: i }}>
              {i === arr.length - 1 ? (
                <BigCard card={c} animKey={`${pub.flips}-${showCleared}`} className={result === 'wrong' || result === 'same' ? (showCleared ? 'shake glow-bad' : '') : result === 'correct' ? 'glow-good' : ''} />
              ) : (
                <BigCard card={c} />
              )}
            </div>
          ))}
        </div>

        <div className="round-strip-wrap">
          <div className="round-label">
            {showCleared ? `🧹 ${t.ud.cleared}` : t.ud.pileCount(shownPile.length)}
            {top && !showCleared ? ` · ${t.ud.beat(`${top.rank}${top.suit}`)}` : ''}
          </div>
          <div className="round-strip" ref={stripRef}>
            {shownPile.map((c, i) => (
              <MiniCard key={`${pub.flips}-${i}-${showCleared}`} c={c} i={i} latest={i === shownPile.length - 1} />
            ))}
          </div>
        </div>

        <div style={{ minHeight: 30 }} aria-live="polite">
          {result === 'correct' && lastPlayer && <span className="result-big good">✓ {t.ud.safe(lastPlayer.name)}</span>}
          {(result === 'wrong' || result === 'same') &&
            (iAmLast ? (
              <span className="result-big bad">
                {result === 'same' ? t.ud.same : t.ud.miss}
                {' '}
                {t.game.wrong(t.penalty(settings.drink, pub.pen)).replace(/^[^!]*! /, '')}
              </span>
            ) : (
              <span className="small-note">{t.hl.otherWrong(lastPlayer?.name ?? '', t.penalty(settings.drink, pub.pen))}</span>
            ))}
        </div>
      </div>

      <div className="game-bottom">
        <button className="btn btn-secondary" onClick={() => props.act({ a: 'guess', dir: 'down' })} disabled={!mine}>
          ⬇️ {t.ud.down}
        </button>
        <button className="btn btn-primary" onClick={() => props.act({ a: 'guess', dir: 'up' })} disabled={!mine}>
          ⬆️ {t.ud.up}
        </button>
      </div>
      {!mine && turn && <p className="hint">{t.fx.waitingFor(turn.name)}</p>}
    </>
  );
}

/* ---------------- Opus ---------------- */

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** The 3D die (same as the board game): it lands a moment before the roll lock ends. */
const OPUS_DIE_MS = OPUS_ROLL_MS - 450;
function RollingDie({ value, rollKey, highlight }: { value: number; rollKey: number; highlight?: boolean }) {
  const [six, setSix] = useState(false);
  useEffect(() => setSix(false), [rollKey]);
  return (
    <Die3D
      value={value}
      rollKey={rollKey}
      duration={OPUS_DIE_MS}
      size={84}
      className={`opus-die3d${six && highlight ? ' six' : ''}`}
      onLand={(v) => {
        if (v === 6) {
          setSix(true);
          sfx.success();
        }
      }}
    />
  );
}

export function OpusView(props: TableProps) {
  const { t, settings, toast } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'opus' }>;
  const host = !props.online || props.isHost;
  const [now, setNow] = useState(Date.now());
  const name = (id?: string) => props.players.find((p) => p.id === id)?.name ?? '';
  const holderOf = (i: number) => props.players[pub.dice[i].holder % Math.max(1, props.players.length)];
  // the real song plays on the host's phone (or the one shared phone)
  const playsSong = !props.online || props.isHost;
  const [songFailed, setSongFailed] = useState(false);
  useEffect(() => {
    if (!playsSong) return;
    const a = opusAudio();
    const onTime = () => {
      if (pubRef.current.phase === 'playing' && a.currentTime >= pubRef.current.dropAt) actRef.current({ a: 'opusDrop' });
    };
    a.addEventListener('timeupdate', onTime);
    return () => a.removeEventListener('timeupdate', onTime);
  }, [playsSong]);
  useEffect(() => {
    if (playsSong && pub.phase === 'ready') stopOpus();
  }, [playsSong, pub.phase]);
  useEffect(() => () => stopOpus(), []);
  const pubRef = useRef(pub);
  pubRef.current = pub;
  const actRef = useRef(props.act);
  actRef.current = props.act;
  // the song could not play: the timer decides the drop instead
  useEffect(() => {
    if (!songFailed || !playsSong || pub.phase !== 'playing' || pub.startedAt === null) return;
    if (now - pub.startedAt >= pub.dropAt * 1000) props.act({ a: 'opusDrop' });
  }, [songFailed, playsSong, pub.phase, pub.startedAt, pub.dropAt, now]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (pub.phase !== 'playing') return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [pub.phase]);

  useEffect(() => {
    const e = pub.events[pub.events.length - 1];
    if (!e) return;
    if (e.k === 'drop') {
      if (!playsSong || songFailed) sfx.boom();
    } else if ((e.k === 'pass' || e.k === 'gave') && props.online && e.to === props.me) {
      // it's my die now: a buzz once the 6 has landed
      const timer = setTimeout(() => vibrate([60, 40, 120]), e.k === 'pass' ? OPUS_ROLL_MS : 0);
      return () => clearTimeout(timer);
    } else if (e.k === 'collision') sfx.fail();
  }, [pub.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const elapsed = pub.startedAt ? Math.max(0, (now - pub.startedAt) / 1000) : 0;
  const eventText = (e: (typeof pub.events)[number]) => {
    switch (e.k) {
      case 'pass':
        return t.opus.passed(name(e.id), name(e.to));
      case 'choose':
        return t.opus.chooseEv(name(e.id));
      case 'gave':
        return t.opus.gave(name(e.id), name(e.to));
      case 'collision':
        return t.opus.collision(name(e.id));
      case 'dropped':
        return t.opus.droppedEv(name(e.id));
      case 'drop':
        return '💥 DROP!';
    }
  };
  return (
    <>
      <div className="card-area" style={{ flexDirection: 'column', gap: 14, textAlign: 'center', position: 'relative' }}>
        <div className={`opus-clock${pub.phase === 'playing' ? ' live' : ''}`}>
          <span className="eq" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          🎵 {pub.phase === 'playing' ? fmtTime(elapsed) : pub.phase === 'drop' ? '💥' : t.opus.ready}
        </div>
        {pub.phase === 'playing' && (
          <div className="opus-build" aria-label={t.opus.buildUp}>
            <i style={{ width: `${Math.min(100, (elapsed / pub.dropAt) * 100)}%` }} />
          </div>
        )}
        {!playsSong && pub.phase !== 'drop' && <p className="hint">🎵 {t.opus.hostMusic}</p>}

        {pub.phase === 'drop' ? (
          <div className="stack opus-dropped" style={{ gap: 8 }}>
            <div className="result-big bad" style={{ fontSize: 44 }}>💥 DROP!</div>
            <div style={{ fontWeight: 700 }}>{t.opus.losers(pub.losers.map(name).join(' & '), t.penalty(settings.drink, pub.penalty))}</div>
          </div>
        ) : (
          <div className="opus-dice">
            {pub.dice.map((d, i) => {
              const holder = holderOf(i);
              const mineDie = !props.online || props.override || holder?.id === props.me;
              const busy = d.at !== undefined && now - d.at < OPUS_ROLL_MS;
              // the latest hand-over of this die, shown as a calm line of text (once the 6 has landed)
              const last = [...pub.events].reverse().find((e) => (e.k === 'pass' || e.k === 'gave') && e.to === holder?.id);
              const handed = last && d.rolls === 0 && !(last.k === 'pass' && busy);
              return (
                <div key={i} className={`opus-die-card${mineDie && pub.phase === 'playing' ? ' mine' : ''}`}>
                  <div className="opus-holder" key={d.holder}>
                    {holder && <Avatar name={holder.name} color={holder.color} />}
                    <b>{props.online && holder?.id === props.me ? t.opus.youHave : t.opus.has(holder?.name ?? '')}</b>
                  </div>
                  <RollingDie value={d.value} rollKey={d.rollNo ?? 0} highlight />
                  <div className={`opus-pass${handed ? ' on' : ''}${handed && props.online && holder?.id === props.me ? ' me' : ''}`} key={`${d.holder}-${handed ? 1 : 0}`}>
                    {handed && last ? (props.online && holder?.id === props.me ? t.opus.yourDie : t.opus.sixFrom(name(last.id), name(last.to))) : '\u00a0'}
                  </div>
                  {d.choosing && mineDie ? (
                    <div className="stack" style={{ gap: 6 }}>
                      <div style={{ fontWeight: 800 }}>{t.opus.choose}</div>
                      <div className="pick-grid">
                        {props.players
                          .filter((p) => p.id !== holder?.id)
                          .map((p) => (
                            <button key={p.id} className="pick-btn" onClick={() => props.act({ a: 'opusGive', die: i, id: p.id })}>
                              <Avatar name={p.name} color={p.color} />
                              <span>{p.name}</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  ) : (
                    <div className="stack" style={{ gap: 6 }}>
                      <RollButton
                        disabled={!mineDie || pub.phase !== 'playing'}
                        busyUntil={d.at !== undefined ? d.at + OPUS_ROLL_MS : 0}
                        label={mineDie ? (busy ? t.opus.rolling : t.opus.roll) : t.fx.waitingFor(holder?.name ?? '')}
                        onRoll={() => props.act({ a: 'opusRoll', die: i })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="stack" style={{ gap: 4, minHeight: 50 }} aria-live="polite">
          {pub.events.slice(-2).map((e, i) => (
            <div key={`${pub.seq}-${i}`} className="small-note drink-row">{eventText(e)}</div>
          ))}
        </div>
      </div>

      <div className="game-bottom">
        {host ? (
          pub.phase === 'ready' ? (
            <button
              className="btn btn-primary"
              onClick={() => {
                // start the song from the tap (needed for sound on phones), the game starts with it
                void playOpus().then((ok) => {
                  setSongFailed(!ok);
                  props.act({ a: 'opusStart', offset: ok ? opusAudio().currentTime : 0 });
                  if (!ok) toast(t.opus.songFailed);
                });
              }}
            >
              ▶️ {t.opus.startMusic}
            </button>
          ) : pub.phase === 'playing' ? (
            <p className="hint" style={{ flex: 1 }}>🎶 {t.opus.buildUp}… {t.opus.dropIn(fmtTime(Math.max(0, pub.dropAt - elapsed)))}</p>
          ) : (
            <button className="btn btn-primary" onClick={() => props.act({ a: 'opusReset' })}>
              🔄 {t.game.playAgain}
            </button>
          )
        ) : (
          <p className="hint" style={{ flex: 1 }}>{pub.phase === 'ready' ? t.opus.waitHost : ''}</p>
        )}
      </div>
      {pub.phase === 'ready' && host && <p className="hint">{t.opus.startHintMusic(fmtTime(pub.dropAt))}</p>}
    </>
  );
}

/** Roll button that stays locked while the die is still tumbling (no spamming). */
function RollButton({ disabled, busyUntil, label, onRoll }: { disabled: boolean; busyUntil: number; label: string; onRoll: () => void }) {
  const [, force] = useState(0);
  const [pressed, setPressed] = useState(0);
  const lockedUntil = Math.max(busyUntil, pressed + OPUS_ROLL_MS);
  const locked = Date.now() < lockedUntil;
  useEffect(() => {
    if (!locked) return;
    const id = setTimeout(() => force((n) => n + 1), lockedUntil - Date.now() + 20);
    return () => clearTimeout(id);
  }, [locked, lockedUntil]);
  return (
    <button
      className={`btn btn-primary btn-large${locked ? ' rolling-btn' : ''}`}
      disabled={disabled || locked}
      onClick={() => {
        setPressed(Date.now());
        onRoll();
      }}
    >
      🎲 {label}
    </button>
  );
}

/* ---------------- Ring of Fire ---------------- */

/** Ring slot positions in % of the ring box. */
const SLOTS = Array.from({ length: RING_SIZE }, (_, i) => {
  const a = (i / RING_SIZE) * Math.PI * 2 - Math.PI / 2;
  // cards point outwards like a real ring of cards around a glass
  return { left: 50 + 44 * Math.cos(a), top: 50 + 44 * Math.sin(a), rot: (i / RING_SIZE) * 360 };
});

/** Tiny animated scene for each card rule. */
const ROF_FX: Record<string, string> = {
  A: '🌊', '2': '👉', '3': '🫵', '4': '✋', '4g': '👩', '5': '👍', '6': '👨', '7': '☝️', '8': '🤝', '9': '🎤', '10': '🗂️', J: '📜', Q: '❓', K: '👑',
};

function PlayerPick({ players, exclude, onPick, title }: { players: Player[]; exclude?: string | null; onPick: (id: string) => void; title: string }) {
  return (
    <div className="pick-panel rof-pick">
      <div className="pick-title">{title}</div>
      <div className="pick-grid" style={{ marginTop: 8 }}>
        {players
          .filter((p) => p.id !== exclude)
          .map((p) => (
            <button key={p.id} className="pick-btn" onClick={() => onPick(p.id)}>
              <Avatar name={p.name} color={p.color} />
              <span>{p.name}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

export function KingsView(props: TableProps) {
  const { t, settings } = useApp();
  const pub = props.pub as Extract<MiniPub, { kind: 'kings' }>;
  const canAct = useCanAct(props);
  const [pickBreaker, setPickBreaker] = useState(false);
  const [catching, setCatching] = useState(false);
  const [rule, setRule] = useState('');
  const [showRules, setShowRules] = useState(false);
  const turn = turnPlayer(pub, props.players);
  const mine = canAct(turn);
  const name = (id: string | null | undefined) => props.players.find((p) => p.id === id)?.name ?? '';
  const drawer = props.players.find((p) => p.id === pub.drawer) ?? null;
  const drawerMine = canAct(drawer);
  const rules = PACKS[settings.lang].kings;
  const top = pub.pile[pub.pile.length - 1];
  const key = top ? (top.c.rank === '4' && pub.four === 'girls' ? '4g' : top.c.rank) : null;
  const ruleText = key ? rules[key] : null;
  const over = pub.over || ringLeft(pub) === 0;
  const blocked = pub.need === 'give' || pub.need === 'mate';
  const breaker = props.players.find((p) => p.id === pub.breaker);
  const meBroke = !props.online || pub.breaker === props.me;
  // Thumb Master / Question Master can report who they caught
  const catcher = props.online ? (props.me && (props.me === pub.thumb || props.me === pub.qm) ? props.me : null) : pub.thumb || pub.qm;

  useEffect(() => {
    if (!pub.count) return;
    if (pub.event === 'king4') sfx.boom();
    else if (top?.c.rank === 'K') sfx.success();
    else sfx.card();
    setRule('');
  }, [pub.count]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pub.event === 'ring') sfx.fail();
  }, [pub.event, pub.breaker]);

  const drawRandom = () => {
    const free = pub.ring.split('').flatMap((c, i) => (c === '1' ? [i] : []));
    if (free.length) props.act({ a: 'draw', slot: free[Math.floor(Math.random() * free.length)] });
  };

  return (
    <>
      <div className="rof-status">
        <span className="rof-chip cup">🍺 {t.kings.cupLevel(pub.kings)}</span>
        {pub.thumb && <span className="rof-chip">👍 {t.kings.thumb}: <b>{name(pub.thumb)}</b></span>}
        {pub.qm && <span className="rof-chip">❓ {t.kings.qm}: <b>{name(pub.qm)}</b></span>}
        {pub.mates.map((m) => (
          <span key={m.join()} className="rof-chip">🤝 {t.kings.mateOf(name(m[0]), name(m[1]))}</span>
        ))}
        {pub.rules.length > 0 && (
          <button className="rof-chip" onClick={() => setShowRules(!showRules)} aria-expanded={showRules}>
            📜 {t.kings.rules} · {pub.rules.length}
          </button>
        )}
      </div>
      {showRules && (
        <ol className="rof-rules">
          {pub.rules.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ol>
      )}
      <div className="card-area" style={{ flexDirection: 'column', gap: 10, textAlign: 'center' }}>
        {props.online && turn && !over && !blocked ? <TurnBanner mine={turn.id === props.me} name={turn.name} /> : turn && !over && !blocked && <div className="chip-btn">{t.game.yourTurn(turn.name)}</div>}
        <div className={`ring${pub.event === 'ring' ? ' ring-broken' : ''}${mine && !over && !blocked ? ' can-draw' : ''}`} key={pub.round}>
          {SLOTS.map((sl, i) => (
            <button
              key={i}
              className={`ring-card deal-in${pub.ring[i] === '0' ? ' gone' : ''}`}
              style={{ left: `${sl.left}%`, top: `${sl.top}%`, ['--rot' as string]: `${sl.rot}deg`, ['--i' as string]: i * 0.35 }}
              disabled={!mine || over || blocked || pub.ring[i] === '0'}
              onClick={() => props.act({ a: 'draw', slot: i })}
              aria-label={t.game.draw}
            />
          ))}
          <div className="ring-center">
            <div className={`cup${pub.event === 'king4' ? ' chug' : ''}`} aria-hidden="true">
              <span className="cup-glass">
                <span className="cup-level" style={{ height: `${pub.event === 'king4' ? 0 : pub.kings * 25}%` }} />
              </span>
              {top?.c.rank === 'K' && pub.event !== 'king4' && <span key={pub.count} className="cup-pour" />}
            </div>
            {pub.pile.map((p, i) => {
              const sl = SLOTS[p.s];
              const latest = i === pub.pile.length - 1;
              return (
                <div
                  key={`${pub.round}-${p.s}`}
                  className={`pile-card${latest ? ' fly-in' : ''}${isRed(p.c) ? ' red' : ''}`}
                  style={{
                    transform: `translate(-50%, -50%) translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`,
                    ['--fx' as string]: `${((sl.left - 50) / 56) * 100}%`,
                    ['--fy' as string]: `${((sl.top - 50) / 56) * 100}%`,
                    ['--fr' as string]: `${sl.rot}deg`,
                    zIndex: i + 1,
                  }}
                  aria-label={`${p.c.rank}${p.c.suit}`}
                >
                  <span className="pc-corner">
                    {p.c.rank}
                    <br />
                    {p.c.suit}
                  </span>
                  <span className="pc-suit">{p.c.suit}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ minHeight: 84 }} aria-live="polite">
          {pub.event === 'ring' && breaker ? (
            <div className={meBroke ? 'result-big bad' : 'small-note'}>{t.kings.brokeSips(breaker.name, pub.ringPen)}</div>
          ) : ruleText && top && key ? (
            <div key={pub.count} className="rof-rule">
              <span className={`rof-fx fx-${key}`} aria-hidden="true">
                {pub.event === 'king4' ? '🍻' : ROF_FX[key]}
              </span>
              <div>
                <div className="card-text" style={{ fontSize: 21 }}>
                  {top.c.rank}
                  {top.c.suit} · {ruleText.title}
                  {drawer ? ` · ${drawer.name}` : ''}
                </div>
                <div className="rof-text">
                  {pub.event === 'king4' ? t.kings.drinkCup(drawer?.name ?? '') : top.c.rank === 'K' ? `${t.kings.pour(drawer?.name ?? '')} ${t.kings.cupLevel(pub.kings)}` : ruleText.text}
                </div>
              </div>
            </div>
          ) : (
            <div className="small-note">{mine ? t.kings.tapRing : turn ? t.fx.waitingFor(turn.name) : ''}</div>
          )}
        </div>
        {pub.need && drawer && !drawerMine && <div className="small-note">{t.kings.waitDrawer(drawer.name)}</div>}
      </div>

      {pub.need === 'give' && drawerMine && <PlayerPick players={props.players} onPick={(id) => props.act({ a: 'give', id })} title={`👉 ${t.kings.pickGive}`} />}
      {pub.need === 'mate' && drawerMine && <PlayerPick players={props.players} exclude={drawer?.id} onPick={(id) => props.act({ a: 'mate', id })} title={`🤝 ${t.kings.pickMate}`} />}
      {pub.need === 'loser' && drawerMine && (
        <>
          <PlayerPick players={props.players} onPick={(id) => props.act({ a: 'loser', id })} title={`🍺 ${t.kings.pickLoser}`} />
          <button className="btn btn-secondary btn-small" style={{ alignSelf: 'center', marginTop: 6 }} onClick={() => props.act({ a: 'skip' })}>
            {t.kings.nobody}
          </button>
        </>
      )}
      {pub.need === 'rule' && drawerMine && (
        <form
          className="pick-panel rof-pick"
          onSubmit={(e) => {
            e.preventDefault();
            if (rule.trim()) props.act({ a: 'rule', text: rule });
          }}
        >
          <div className="pick-title">📜 {t.kings.writeRule}</div>
          <input className="text-field" value={rule} maxLength={80} placeholder={t.kings.rulePh} onChange={(e) => setRule(e.target.value)} aria-label={t.kings.writeRule} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => props.act({ a: 'skip' })}>
              {t.kings.skip}
            </button>
            <button type="submit" className="btn btn-primary btn-small" disabled={!rule.trim()}>
              {t.kings.save}
            </button>
          </div>
        </form>
      )}
      {catching && catcher && (
        <PlayerPick
          players={props.players}
          exclude={props.online ? catcher : null}
          title={`🫵 ${t.kings.whoCaught}`}
          onPick={(id) => {
            props.act({ a: 'caught', id });
            setCatching(false);
          }}
        />
      )}
      {pickBreaker && !props.online && (
        <PickPlayer
          title={`⭕ ${t.kings.whoBroke}`}
          onPick={(p) => {
            props.act({ a: 'broke', id: p.id });
            setPickBreaker(false);
          }}
        />
      )}
      {over && <div className="result-big good" style={{ textAlign: 'center' }}>👑 {t.kings.gameOver}</div>}
      <div className="game-bottom" style={{ marginTop: 8, flexWrap: 'wrap' }}>
        <button
          className="btn btn-danger"
          style={{ flex: '0 0 auto', width: 'auto' }}
          disabled={over}
          onClick={() => (props.online ? props.act({ a: 'broke' }) : setPickBreaker(!pickBreaker))}
        >
          ⭕ {props.online ? t.kings.iBroke : t.kings.broke}
        </button>
        {catcher && !over && (
          <button className="btn btn-secondary" style={{ flex: '0 0 auto', width: 'auto' }} onClick={() => setCatching(!catching)}>
            🫵 {t.kings.caught}
          </button>
        )}
        {over ? (
          <button className="btn btn-primary" onClick={() => props.act({ a: 'newDeck' })} disabled={!mine && !(props.online && props.isHost)}>
            🔄 {t.game.playAgain}
          </button>
        ) : (
          <button className="btn btn-primary" onClick={drawRandom} disabled={!mine || blocked}>
            🃏 {blocked && drawer ? t.kings.waitDrawer(drawer.name) : mine ? t.kings.drawAny : t.fx.waitingFor(turn?.name ?? '')}
          </button>
        )}
      </div>
    </>
  );
}

/** Table games never squash their content: if it doesn't fit, the screen scrolls. */
export function TableView(props: TableProps) {
  return <div className={`table-view tv-${props.pub.kind}`}>{tableBody(props)}</div>;
}

function tableBody(props: TableProps) {
  switch (props.pub.kind) {
    case 'dice':
      return <DiceView {...props} />;
    case 'bus':
      return <BusView {...props} />;
    case 'horse':
      return <HorseView {...props} />;
    case 'hl':
      return <HlView {...props} />;
    case 'kings':
      return <KingsView {...props} />;
    case 'opus':
      return <OpusView {...props} />;
    case 'roulette':
      return <RouletteView {...props} pub={props.pub} />;
    case 'blackjack':
      return <BlackjackView {...props} pub={props.pub} />;
    case 'poker':
      return <PokerView {...props} pub={props.pub} />;
    case 'ccard':
      return <CTurnView {...props} pub={props.pub} />;
    case 'board':
      return <BoardView {...props} />;
  }
}

/* ---------------- one-phone wrapper ---------------- */

const ALERT_DELAY: Record<MiniKind, number> = { dice: 1000, bus: 700, horse: 900, hl: 600, kings: 700, opus: 900, roulette: 0, blackjack: 0, poker: 0, ccard: 0, board: 0 };

export function LocalTable({ kind }: { kind: MiniKind }) {
  const { t, players: real, session, setSession, settings, chips, setChips } = useApp();
  const casinoGame = session ? casinoGameOf(session.mode) : undefined;
  const players = useMemo(() => (real.length ? real : [{ id: 'you', name: t.common.you, color: 0 }]), [real, t.common.you]);
  // a refresh (or the phone killing the tab) picks up the same table where it was
  const startedAt = session?.startedAt;
  const [st, setSt] = useState<MiniState>(
    () => (startedAt !== undefined && loadTable(startedAt, kind)) || initMini(kind, players, undefined, { ...miniOptions(settings), chips, casinoGame }),
  );
  const ref = useRef(st);
  useEffect(() => {
    // not mid-song in Opus: the music can't pick up where it was, so keep the last save before it started
    if (startedAt === undefined || (st.pub.kind === 'opus' && st.pub.phase === 'playing')) return;
    saveTable(startedAt, kind, st);
  }, [st, startedAt, kind]);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [alert, setAlert] = useState<DrinkItem[] | null>(null);
  const alertTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(alertTimer.current), []);

  const act = useCallback(
    (a: MiniAction) => {
      const res = applyMini(ref.current, a, HOST, players, { host: true });
      if (!res) return;
      ref.current = res.st;
      setSt(res.st);
      // casino: keep the chip bank and the results leaderboard up to date
      if ('chips' in res.st.pub && res.st.pub.chips) {
        const c = res.st.pub.chips;
        setChips({ ...c });
        if (sessionRef.current) setSession({ ...sessionRef.current, scores: { ...c } });
      }
      if (res.drinks.length) {
        let s = sessionRef.current;
        for (const d of res.drinks) if (s && real.some((p) => p.id === d.id)) s = addScore(s, d.id, d.chug ? 5 : d.n);
        if (s) setSession(s);
        // the board game on one phone: the board itself says who drinks, no popups
        if (kind === 'board') return;
        const items = drinkItems(res.drinks, players);
        clearTimeout(alertTimer.current);
        alertTimer.current = setTimeout(() => setAlert(items), res.st.pub.kind === 'board' ? boardAnimMs(res.st.pub) : ALERT_DELAY[kind]);
      }
    },
    [players, real, setSession, kind],
  );

  // the horse race runs itself; the Opus timer watches for the drop
  const racing = st.pub.kind === 'horse' && st.pub.phase === 'race';
  const opusLive = st.pub.kind === 'opus' && st.pub.phase === 'playing';
  useEffect(() => {
    if (!racing && !opusLive) return;
    const id = setInterval(() => act(racing ? { a: 'tick' } : { a: 'opusTick' }), racing ? 600 : 400);
    return () => clearInterval(id);
  }, [racing, opusLive, act]);

  return (
    <GameShell>
      <TableView pub={st.pub} players={players} me={null} isHost online={false} act={act} localHoles={st.priv.holes} />
      {alert && <DrinkOverlay items={alert} onDone={() => setAlert(null)} />}
    </GameShell>
  );
}

import { Fragment, useState } from 'react';
import { ModeIcon } from '../ui/ModeIcon';
import { useApp } from '../app-context';
import { APP_MODES, modeMeta, modesFor } from '../game/modes';
import { onlineAvailable } from '../online/transport';
import { Gear, RoomIcon, Users } from '../ui/icons';
import { RulesSheet } from '../ui/RulesSheet';
import type { ModeId } from '../game/types';
import { sfx } from '../feedback';
import { MINI_OF } from '../game/minigames';

export function Home() {
  const { t, push, players, session, room, setRoom, back, appMode, confirm } = useApp();
  const appMeta = APP_MODES.find((m) => m.id === appMode)!;
  // Casino is a group game: every table is played in a room, each on their own phone
  const casino = appMode === 'casino';
  const groupOnly = casino;
  const inRoom = !!room && !room.current?.error;

  // order: Party Mix, Snusboksen, the rest — games that aren't ready yet last
  const all = modesFor(appMode);
  const first = ['mix', 'snus'].map((id) => all.find((m) => m.id === id)).filter((m): m is (typeof all)[number] => !!m);
  const ordered = [...first, ...all.filter((m) => !first.includes(m) && !m.soon)];
  // playable right now first, then (behind a thin divider) the ones that need the other setup, then "coming soon"
  const fits = (m: (typeof all)[number]) => (inRoom ? m.online : !m.onlineOnly);
  const games = [...ordered.filter(fits), ...ordered.filter((m) => !fits(m)), ...all.filter((m) => m.soon)];
  const dividerAt = (i: number) => {
    const m = games[i];
    const prev = games[i - 1];
    if (!prev) return null;
    if (m.soon && !prev.soon) return `⏳ ${t.home.soon}`;
    if (!m.soon && fits(prev) && !fits(m)) return inRoom ? `📱 ${t.home.onePhoneSection}` : `👥 ${t.home.groupSection}`;
    return null;
  };
  const [rulesFor, setRulesFor] = useState<ModeId | null>(null);

  // card games need a card drawn; table games (Bus, Dice …) save their own table state
  const tableGame = !!session && !!MINI_OF[session.mode];
  const resumable = session && (session.history.length > 0 || tableGame) && modeMeta(session.mode).app === appMode;

  return (
    <main className="screen home-screen">
      <div className="row" style={{ justifyContent: 'flex-end', minHeight: 44 }}>
        <button className="nav-btn" style={{ marginRight: 'auto', marginLeft: -8 }} onClick={back}>
          ‹ {t.start.modes}
        </button>
        {inRoom && (
          <button className="chip-btn room-chip" onClick={() => push({ name: 'room' })} aria-label={t.online.lobby}>
            📡 {room.code}
          </button>
        )}
        {/* one-phone players don't matter while you are in a group */}
        {!inRoom && (
          <button className="chip-btn" onClick={() => push({ name: 'players' })}>
            <Users width={18} height={18} />
            {t.home.playersChip(players.length)}
          </button>
        )}
        <button className="icon-btn" onClick={() => push({ name: 'settings' })} aria-label={t.common.settings}>
          <Gear />
        </button>
      </div>

      <div className={`hero hero-${appMode}`}>
        <span className="hero-logo mode-logo" style={{ ['--tile' as string]: appMeta.color }} aria-hidden="true">
          {appMeta.emoji}
        </span>
        <div>
          <h1 className="brand">{t.start[appMode].name}</h1>
          <div className="brand-sub">{t.start[appMode].sub}</div>
        </div>
      </div>


      {resumable && (
        <button className="resume" onClick={() => push({ name: 'play' })}>
          <span style={{ fontSize: 30 }} aria-hidden="true">
            <ModeIcon id={session.mode} />
          </span>
          <span style={{ flex: 1 }}>
            <b>{t.home.resume}</b>
            <span>{tableGame ? t.modes[session.mode].name : t.home.resumeSub(t.modes[session.mode].name, session.pos + 1)}</span>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      )}

      {appMode === 'jul' && <Garland />}

      {appMode === 'casino' && (
        <>
          <div className="marquee" aria-hidden="true">
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ['--i' as string]: i % 3 }} />)}
          </div>
          <div className="banner casino-banner">🪙 {t.casino.intro}</div>
        </>
      )}

      {appMode === 'board' && !inRoom && <div className="banner board-banner">🎲 {t.home.boardIntro}</div>}

      {onlineAvailable() && !inRoom && (appMode === 'fest' || appMode === 'board' || groupOnly) && (
        <>
          <h2 className="section-title">{t.home.online}</h2>
          <div className="big-choice">
            <button className="choice-card" onClick={() => push({ name: 'online', tab: 'create' })}>
              <RoomIcon kind="create" />
              <b>{t.home.createRoom}</b>
              <span>{t.home.onlineSub}</span>
            </button>
            <button className="choice-card" onClick={() => push({ name: 'online', tab: 'join' })}>
              <RoomIcon kind="join" />
              <b>{t.home.joinRoom}</b>
              <span>{t.online.codeHint}</span>
            </button>
          </div>
        </>
      )}

      {games.length > 0 && (groupOnly || inRoom) && (
        <h2 className="section-title">{casino ? t.home.casinoTables : t.home.gamesInGroup}</h2>
      )}
      {/* outside a group: say plainly that these are played on one phone passed around */}
      {games.length > 0 && !groupOnly && !inRoom && (
        <div className="one-phone-head">
          <span className="one-phone-icon" aria-hidden="true">📱</span>
          <span>
            <b>{t.home.onePhoneSection}</b>
            <small>{t.home.onePhoneHint}</small>
          </span>
        </div>
      )}
      <div className="mode-grid">
        {appMode === 'fest' && (
          <button className="mode-tile wide classics-tile" style={{ ['--tile' as string]: '#48484A' }} onClick={() => push({ name: 'classics' })}>
            <span className="mode-emoji" aria-hidden="true">📖</span>
            <span>
              <div className="mode-name">{t.rules.classics}</div>
              <div className="mode-blurb">{t.rules.classicsSub}</div>
            </span>
          </button>
        )}
        {games.map((m, i) => {
          // in a group: one-phone games are dimmed; not in a group: group-only games are dimmed
          const needsGroup = !!m.onlineOnly && !inRoom;
          const onePhone = inRoom && !m.online && !m.soon;
          // Casino is all group tables: no point greying them all out
          const dim = (needsGroup && !groupOnly) || onePhone;
          const wide = appMode === 'fest' ? m.id === 'mix' : i === 0;
          const divider = dividerAt(i);
          return (
          <Fragment key={m.id}>
          {divider && (
            <div className="grid-divider" role="separator">
              <span>{divider}</span>
            </div>
          )}
          <div className={`tile-wrap${wide ? ' wide' : ''}${m.soon ? ' soon' : ''}${dim ? ' dim' : ''}`}>
            <button
              className="mode-tile"
              style={{ ['--tile' as string]: m.color }}
              onClick={() => {
                sfx.tap();
                // not playable yet: show how to play it with real cards
                if (m.soon) {
                  setRulesFor(m.id);
                  return;
                }
                if (inRoom && m.online) {
                  // in a group: the host picks this game, everyone goes to the lobby
                  if (room.isHost) room.setOptions({ mode: m.id });
                  push({ name: 'room' });
                } else if (inRoom && !m.online) {
                  // one-phone game while in a group: explain, offer to leave the group
                  void confirm({ title: t.modes[m.id].name, body: t.online.onePhoneWhy, ok: `🚪 ${t.online.leaveGroup}`, destructive: true }).then((ok) => {
                    if (!ok) return;
                    room.leave();
                    setRoom(null);
                    push({ name: 'setup', mode: m.id });
                  });
                } else if (m.onlineOnly) push({ name: 'online', tab: 'create', mode: m.id }); // needs a group: make one
                else push({ name: 'setup', mode: m.id });
              }}
            >
              <span className="mode-emoji" aria-hidden="true"><ModeIcon id={m.id} /></span>
              <span>
                <div className="mode-name">{t.modes[m.id].name}</div>
                <div className="mode-blurb">{t.modes[m.id].blurb}</div>
                {m.soon ? (
                  <div className="soon-badge">⏳ {t.home.soon}</div>
                ) : needsGroup ? (
                  <div className="soon-badge">👥 {t.home.needsGroup}</div>
                ) : onePhone ? (
                  <div className="soon-badge">📱 {t.home.onePhoneOnly}</div>
                ) : (
                  m.min > 0 && <div className="mode-meta">👥 {m.min}+</div>
                )}
              </span>
            </button>
            <button className="tile-info" onClick={() => setRulesFor(m.id)} aria-label={t.rules.open(t.modes[m.id].name)}>
              i
            </button>
          </div>
          </Fragment>
          );
        })}
      </div>

      <p className="footnote" style={{ textAlign: 'center', marginTop: 28 }}>
        {t.settings.responsible}
      </p>

      {rulesFor && <RulesSheet mode={rulesFor} onClose={() => setRulesFor(null)} />}

    </main>
  );
}

/* ------------------------------ Start: choose a mode ------------------------------ */

export function StartScreen() {
  const { t, push, setAppMode } = useApp();
  return (
    <main className="screen start">
      <div className="row" style={{ justifyContent: 'flex-end', minHeight: 44 }}>
        <button className="icon-btn" onClick={() => push({ name: 'settings' })} aria-label={t.common.settings}>
          <Gear />
        </button>
      </div>
      <div className="start-hero">
        <img className="start-logo" src="./icons/icon-192.png" alt="" width={112} height={112} />
        <h1 className="brand wordmark" style={{ fontSize: 40 }}>{t.appName}</h1>
        <div className="brand-tagline">{t.tagline}</div>
        <div className="brand-sub">{t.start.title}</div>
      </div>
      <div className="stack start-modes" style={{ gap: 14 }}>
        {APP_MODES.map((m, i) => (
          <button
            key={m.id}
            className={`app-mode deal-in mode-${m.id}`}
            style={{ ['--tile' as string]: m.color, ['--i' as string]: i * 2 }}
            onClick={() => {
              sfx.success();
              setAppMode(m.id);
              push({ name: 'home' });
            }}
          >
            <span className="app-mode-emoji" aria-hidden="true">{m.emoji}</span>
            <span style={{ flex: 1 }}>
              <span className="app-mode-name">{t.start[m.id].name}</span>
              <span className="app-mode-sub">{t.start[m.id].sub}</span>
            </span>
            <span className="app-mode-go" aria-hidden="true">›</span>
          </button>
        ))}
        <p className="footnote start-more" style={{ textAlign: 'center' }}>{t.start.more}</p>
      </div>
      <div className="spacer" />
      <p className="footnote" style={{ textAlign: 'center', marginTop: 24 }}>{t.settings.responsible}</p>
    </main>
  );
}

/** A draped string of fairy lights (two swoops) that twinkle in a slow chase. */
function Garland() {
  const colors = ['#ff4d4d', '#ffd24d', '#3ddc84', '#4db8ff'];
  const n = 17;
  return (
    <div className="garland" aria-hidden="true">
      <svg viewBox="0 0 100 20" preserveAspectRatio="none">
        <path d="M0 2 Q25 22 50 2 Q75 22 100 2" />
      </svg>
      {Array.from({ length: n }, (_, i) => {
        const x = i / (n - 1);
        // follow the two swoops of the wire (quadratic curve ≈ parabola)
        const u = (x % 0.5) * 2;
        const y = 2 + 40 * u * (1 - u);
        return (
          <i
            key={i}
            style={{
              left: `${x * 100}%`,
              top: `${(y / 20) * 100}%`,
              ['--c' as string]: colors[i % colors.length],
              ['--d' as string]: `${(i % 6) * 0.35}s`,
            }}
          />
        );
      })}
    </div>
  );
}

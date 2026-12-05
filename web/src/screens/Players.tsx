import { useEffect, useRef, useState } from 'react';
import type { Player } from '../game/types';
import { useApp } from '../app-context';
import { PLAYER_COLORS } from '../game/modes';
import { cryptoRng, shuffle, uid } from '../game/random';
import { MAX_NAME, MAX_PLAYERS, cleanName } from '../sanitize';
import { Avatar, NavBar } from '../ui/kit';
import { Plus, Shuffle, Trash } from '../ui/icons';
import { sfx } from '../feedback';

export function Players() {
  const { t, players, setPlayers, route, replace, confirm } = useApp();
  const [name, setName] = useState('');
  const then = route.name === 'players' ? route.then : undefined;
  // the last player removed, for a few seconds: one tap puts them back where they were
  const [removed, setRemoved] = useState<{ p: Player; at: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const remove = (p: Player) => {
    setPlayers(players.filter((x) => x.id !== p.id));
    setRemoved({ p, at: players.indexOf(p) });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setRemoved(null), 5000);
  };
  const undo = () => {
    if (!removed || players.length >= MAX_PLAYERS || players.some((x) => x.id === removed.p.id)) return setRemoved(null);
    const next = players.slice();
    next.splice(Math.min(removed.at, next.length), 0, removed.p);
    setPlayers(next);
    setRemoved(null);
    clearTimeout(undoTimer.current);
  };

  const add = () => {
    let n = cleanName(name);
    if (!n || players.length >= MAX_PLAYERS) return;
    // two people with the same name: number the new one (Ola, Ola 2) so turns and drinks are clear
    const taken = new Set(players.map((p) => p.name.toLocaleLowerCase()));
    if (taken.has(n.toLocaleLowerCase())) {
      const base = n;
      for (let i = 2; taken.has(n.toLocaleLowerCase()); i++) {
        const tag = ` ${i}`;
        n = cleanName(Array.from(base).slice(0, MAX_NAME - tag.length).join('') + tag);
      }
    }
    const used = new Set(players.map((p) => p.color));
    const color = PLAYER_COLORS.findIndex((_, i) => !used.has(i));
    setPlayers([...players, { id: uid(), name: n, color: color === -1 ? players.length % PLAYER_COLORS.length : color }]);
    setName('');
    sfx.tap();
  };

  return (
    <main className="screen players-screen">
      <NavBar
        right={
          players.length > 1 && (
            <button className="icon-btn" onClick={() => setPlayers(shuffle(cryptoRng, players))} aria-label={t.players.shuffle}>
              <Shuffle />
            </button>
          )
        }
      />
      <h1 className="large-title">{t.players.title}</h1>
      <p className="subtitle">{t.players.hint}</p>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="text-field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.players.placeholder}
          maxLength={MAX_NAME}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          aria-label={t.players.placeholder}
        />
        <button className="btn btn-primary" style={{ width: 54, padding: 0 }} type="submit" disabled={!cleanName(name) || players.length >= MAX_PLAYERS} aria-label={t.common.add}>
          <Plus width={24} height={24} />
        </button>
      </form>

      <div style={{ marginTop: 16 }}>
        {players.length === 0 ? (
          <div className="empty">👥 {t.players.empty}</div>
        ) : (
          <div className="group">
            {players.map((p) => (
              <div className="cell" key={p.id}>
                <Avatar name={p.name} color={p.color} />
                <span className="cell-main cell-title">{p.name}</span>
                <button className="delete-btn" onClick={() => remove(p)} aria-label={`${t.common.remove} ${p.name}`}>
                  <Trash width={20} height={20} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="footnote">
        {players.length}/{MAX_PLAYERS}
      </p>
      {removed && (
        <div className="toast undo-toast" role="status">
          <span>{t.players.removed(removed.p.name)}</span>
          <button className="undo-btn" onClick={undo}>
            {t.players.undo}
          </button>
        </div>
      )}

      <div className="spacer" />
      <div className="stack" style={{ marginTop: 24 }}>
        {then ? (
          <button className="btn btn-primary" onClick={() => replace({ name: 'setup', mode: then })}>
            {t.common.continue}
          </button>
        ) : null}
        {players.length > 0 && (
          <button
            className="btn btn-danger"
            onClick={async () => {
              if (await confirm({ title: t.players.clear, ok: t.common.remove, destructive: true })) setPlayers([]);
            }}
          >
            {t.players.clear}
          </button>
        )}
      </div>
    </main>
  );
}

import { Suspense, lazy, useEffect, useRef } from 'react';
import { useApp } from './app-context';
import { Home, StartScreen } from './screens/Home';
import { Players } from './screens/Players';
import { Setup } from './screens/Setup';
import { CardGame } from './screens/CardGame';
import { BombGame, SpinGame } from './screens/SpecialGames';
import { AgeGate, CustomCards, SettingsScreen } from './screens/Misc';
// table games and the group screens load on first use (the service worker still stores them for offline)
const OnlineStart = lazy(() => import('./screens/Online').then((m) => ({ default: m.OnlineStart })));
const RoomScreen = lazy(() => import('./screens/Online').then((m) => ({ default: m.RoomScreen })));
const LocalTable = lazy(() => import('./screens/TableGames').then((m) => ({ default: m.LocalTable })));
import { MINI_OF } from './game/minigames';
import { Classics } from './screens/Misc';

function Play() {
  const { session, goHome } = useApp();
  useEffect(() => {
    if (!session) goHome();
  }, [session, goHome]);
  if (!session) return null;
  const mini = MINI_OF[session.mode];
  if (mini) return <LocalTable key={session.startedAt} kind={mini} />;
  switch (session.mode) {
    case 'bomb':
      return <BombGame />;
    case 'spin':
      return <SpinGame />;
    default:
      return <CardGame />;
  }
}

export function App() {
  const { route, ageOk, appMode, inMode } = useApp();
  if (!ageOk) return <div className="app"><AgeGate /></div>;
  const theme = route.name !== 'start' && inMode ? appMode : 'fest';
  let screen;
  switch (route.name) {
    case 'start':
      screen = <StartScreen />;
      break;
    case 'home':
      screen = <Home />;
      break;
    case 'players':
      screen = <Players />;
      break;
    case 'setup':
      screen = <Setup key={route.mode} />;
      break;
    case 'play':
      screen = <Play />;
      break;
    case 'settings':
      screen = <SettingsScreen />;
      break;
    case 'custom':
      screen = <CustomCards />;
      break;
    case 'classics':
      screen = <Classics />;
      break;
    case 'online':
      screen = <OnlineStart key={route.tab + (route.code ?? '')} />;
      break;
    case 'room':
      screen = <RoomScreen />;
      break;
  }
  return (
    // the mode chooser (and settings opened from it) is neutral; inside a mode — its games,
    // settings, create/join and the group lobby — every screen wears that mode's background
    <div className={`app theme-${theme}`}>
      {/* full-window background on computers (CSS shows it only there) */}
      <div className="app-bg" aria-hidden="true" />
      <RoomFollower />
      {theme === 'jul' && <Snow />}
      {theme === 'casino' && <div className="casino-suits" aria-hidden="true" />}
      <Suspense fallback={<main className="screen" />}>{screen}</Suspense>
    </div>
  );
}

/** Gentle snowfall for the Christmas mode (pure CSS, two layers). */
function Snow() {
  return (
    <div className="snow" aria-hidden="true">
      <i className="snow-near" />
    </div>
  );
}

/** In a group but looking around the app? When the host starts a game, go to it. */
function RoomFollower() {
  const { room, route, push, goRoom } = useApp();
  const phase = useRef<string | null>(null);
  useEffect(() => {
    if (!room) return;
    phase.current = room.current?.state?.phase ?? null;
    return room.subscribe((snap) => {
      const now = snap.state?.phase ?? null;
      // settings opened from the lobby: close it; anywhere else: open the game
      if (now === 'playing' && phase.current !== 'playing' && routeRef.current !== 'room') {
        if (!goRoom()) push({ name: 'room' });
      }
      phase.current = now;
    });
  }, [room, push, goRoom]);
  const routeRef = useRef(route.name);
  routeRef.current = route.name;
  return null;
}

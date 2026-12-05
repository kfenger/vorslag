import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppMode, ModeId, Player, Session, Settings } from './game/types';
import { scaleSips } from './game/engine';
import { JUL } from './content/jul';
import { STRINGS, type Strings, PACKS } from './i18n';
import * as store from './store';
import { configureFeedback } from './feedback';
import type { DrawCtx } from './game/engine';
import type { RoomSession } from './online/room';
import { ROOM_CODE_RE } from './game/random';

export type Route =
  | { name: 'start' }
  | { name: 'home' }
  | { name: 'players'; then?: ModeId }
  | { name: 'setup'; mode: ModeId }
  | { name: 'play' }
  | { name: 'settings' }
  | { name: 'custom' }
  | { name: 'classics' }
  | { name: 'online'; tab: 'create' | 'join'; code?: string; pin?: string; mode?: ModeId }
  | { name: 'room' };

interface ConfirmOpts {
  title: string;
  body?: string;
  ok?: string;
  cancel?: string;
  destructive?: boolean;
}

interface AppValue {
  t: Strings;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  players: Player[];
  setPlayers: (p: Player[]) => void;
  custom: string[];
  setCustom: (c: string[]) => void;
  session: Session | null;
  setSession: (s: Session | null) => void;
  route: Route;
  /** true once a mode was picked (a game list or a group is below this screen); false on the start page and its settings */
  inMode: boolean;
  push: (r: Route) => void;
  replace: (r: Route) => void;
  back: () => void;
  goHome: () => void;
  /** back to the mode picker (used when leaving a group) */
  goStart: () => void;
  /** back to the group screen (closes settings opened from the lobby) */
  goRoom: () => boolean;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
  toast: (text: string) => void;
  drawCtx: () => DrawCtx;
  room: RoomSession | null;
  setRoom: (r: RoomSession | null) => void;
  ageOk: 'drinks' | null;
  setAgeOk: (v: 'drinks') => void;
  /** the start-screen mode the player picked (Fest, Christmas, Casino) */
  appMode: AppMode;
  setAppMode: (m: AppMode) => void;
  /** casino chips on this phone, carried over between casino games */
  chips: Record<string, number>;
  setChips: (c: Record<string, number>) => void;
}

const Ctx = createContext<AppValue | null>(null);

/*
 * Phone back gesture / back button = the screen's own close or back button.
 * Screens and sheets register what their button does; the newest one wins.
 */
const backHandlers: { run: () => void }[] = [];
/** our own history moves (back(), goHome()…) are real navigation, not a gesture to intercept */
let ownNavUntil = 0;
const ownNav = () => {
  ownNavUntil = Date.now() + 1500;
};

export function useBackHandler(fn: (() => void) | null | undefined) {
  const ref = useRef(fn);
  ref.current = fn;
  const on = !!fn;
  useEffect(() => {
    if (!on) return;
    const h = { run: () => ref.current?.() };
    backHandlers.push(h);
    return () => {
      const i = backHandlers.indexOf(h);
      if (i >= 0) backHandlers.splice(i, 1);
    };
  }, [on]);
}
let historySeeded = false;

export function useApp(): AppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

/** Deep link: #/join/ABC123 or #/join/ABC123/<hostKeyFingerprint> */
/** The app opens on the mode chooser (Fest / Julebord / Casino). */
function initialRoutes(): Route[] {
  const m = location.hash.match(/^#\/join\/([A-Za-z0-9]{6})(?:\/([A-Za-z0-9_-]{8,32}))?$/);
  if (m) {
    const code = m[1].toUpperCase();
    history.replaceState({ d: 0 }, '', location.pathname + location.search);
    if (ROOM_CODE_RE.test(code)) return [{ name: 'start' }, { name: 'home' }, { name: 'online', tab: 'join', code, pin: m[2] }];
  }
  return [{ name: 'start' }];
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState(store.loadSettings);
  const [players, setPlayersState] = useState(store.loadPlayers);
  const [custom, setCustomState] = useState(store.loadCustom);
  const [session, setSessionState] = useState(store.loadSession);
  const [ageOk, setAgeOkState] = useState(store.loadAgeOk);
  const [stack, setStack] = useState<Route[]>(initialRoutes);
  const [room, setRoomState] = useState<RoomSession | null>(null);
  // read synchronously by the back-button handler: while in a group you can't navigate out of it
  const roomRef = useRef<RoomSession | null>(null);
  const setRoom = useCallback((r: RoomSession | null) => {
    roomRef.current = r;
    setRoomState(r);
  }, []);
  // a group lives only in this tab: ask before a reload or closing the tab drops you out of it
  useEffect(() => {
    if (!room) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!roomRef.current || roomRef.current.current?.error) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [room]);
  const [appMode, setAppMode] = useState<AppMode>('fest');
  const [chips, setChips] = useState<Record<string, number>>({});
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const t = STRINGS[settings.lang];

  /* ---- persistence ---- */
  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((s) => {
      const next = { ...s, ...patch };
      store.saveSettings(next);
      return next;
    });
  }, []);
  const setPlayers = useCallback((p: Player[]) => {
    setPlayersState(p);
    store.savePlayers(p);
  }, []);
  const setCustom = useCallback((c: string[]) => {
    setCustomState(c);
    store.saveCustom(c);
  }, []);
  const setSession = useCallback((s: Session | null) => {
    setSessionState(s);
    store.saveSession(s);
  }, []);
  const setAgeOk = useCallback((v: 'drinks') => {
    setAgeOkState(v);
    store.saveAgeOk(v);
  }, []);

  /* ---- theme, language, feedback ---- */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = settings.theme === 'light' || (settings.theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = light ? 'light' : 'dark';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f2f2f7' : '#000000');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = settings.lang === 'no' ? 'nb' : 'en';
  }, [settings.lang]);

  useEffect(() => configureFeedback(settings.sound, settings.haptics), [settings.sound, settings.haptics]);

  /* ---- navigation backed by browser history (Android back button / iOS swipe) ---- */
  const stackRef = useRef(stack);
  const setNav = useCallback((s: Route[]) => {
    // going back shows the earlier screen at once: no entrance animation
    document.documentElement.dataset.nav = s.length < stackRef.current.length ? 'back' : 'forward';
    stackRef.current = s;
    setStack(s);
  }, []);

  /** A popup or game screen takes the back gesture itself (its own close button). */
  const interceptBack = useCallback(() => {
    const dlg = dialogRef.current;
    const h = backHandlers[backHandlers.length - 1];
    if (dlg) {
      dlg.resolve(false);
      setDialog(null);
      return true;
    }
    if (h) {
      h.run();
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    const initial = stackRef.current;
    if (!historySeeded) {
      historySeeded = true; // React StrictMode runs effects twice in development
      // we manage scroll ourselves (popups keep the page still; back gestures may be intercepted)
      if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
      history.replaceState({ d: 0 }, '');
      for (let i = 1; i < initial.length; i++) history.pushState({ d: i }, '');
    }
    const onPop = (e: PopStateEvent) => {
      const d = typeof e.state?.d === 'number' ? e.state.d : 0;
      const s = stackRef.current;
      // a back gesture while a popup or a game is open: do what its own button does instead
      if (Date.now() > ownNavUntil && d < s.length - 1 && (dialogRef.current || backHandlers.length)) {
        history.pushState({ d: s.length - 1 }, '');
        interceptBack();
        return;
      }
      ownNavUntil = 0;
      // in a group the lobby is the bottom of the app: back/swipe can't leave it (only "Leave group" can)
      const lock = roomRef.current ? s.findIndex((r) => r.name === 'room') : -1;
      if (lock >= 0 && d < lock) {
        ownNav();
        history.go(lock - d);
        return;
      }
      if (d + 1 < s.length) setNav(s.slice(0, Math.max(1, d + 1)));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [setNav, interceptBack]);

  /*
   * Our own edge swipe (from the left edge to the right). It replaces Safari's swipe-back,
   * which flashes a blank page, and gives the home-screen app (no browser gesture) one too.
   */
  useEffect(() => {
    if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
    const EDGE = 26;
    const GO = 80;
    const ind = document.createElement('div');
    ind.className = 'swipe-back';
    ind.setAttribute('aria-hidden', 'true');
    ind.textContent = '‹';
    document.body.appendChild(ind);
    let on = false;
    let moved = false;
    let sx = 0;
    let sy = 0;
    // a mostly-up/down drag from the edge is a scroll, not a swipe back: we scroll for it
    let scroller: Element | null = null;
    let lastY = 0;
    const scrollerOf = (el: Element | null): Element | null => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const o = getComputedStyle(e).overflowY;
        if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight) return e;
      }
      return document.scrollingElement;
    };
    const hide = () => {
      on = false;
      ind.style.opacity = '0';
      ind.classList.remove('ready');
    };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.clientX > EDGE) return;
      on = true;
      moved = false;
      sx = t.clientX;
      sy = t.clientY;
      scroller = null;
      lastY = t.clientY;
      e.preventDefault(); // keep Safari's own swipe-back out of the way
    };
    const move = (e: TouchEvent) => {
      if (!on) return;
      const t = e.touches[0];
      const dx = t.clientX - sx;
      if (Math.abs(dx) > 6 || Math.abs(t.clientY - sy) > 6) moved = true;
      e.preventDefault();
      if (!scroller && Math.abs(t.clientY - sy) > 10 && Math.abs(t.clientY - sy) > Math.abs(dx)) {
        scroller = scrollerOf(document.elementFromPoint(sx, sy));
        ind.style.opacity = '0';
        ind.classList.remove('ready');
      }
      if (scroller) {
        scroller.scrollBy(0, lastY - t.clientY);
        lastY = t.clientY;
        return;
      }
      lastY = t.clientY;
      const p = Math.max(0, Math.min(1, dx / GO));
      ind.style.opacity = String(p);
      ind.style.transform = `translate(${Math.min(dx, GO) * 0.6 - 10}px, ${t.clientY - 22}px)`;
      ind.classList.toggle('ready', p >= 1);
    };
    const end = (e: TouchEvent) => {
      if (!on) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = Math.abs(t.clientY - sy);
      hide();
      if (!moved) {
        // we stopped the touch, so pass a plain tap on to what is under the finger
        const el = (document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null)?.closest<HTMLElement>('button, a, input, textarea, select, label, [role="button"], [role="switch"]');
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus();
        else el?.click();
        return;
      }
      if (scroller || dx < GO || dy > dx) return;
      if (interceptBack()) return;
      const s = stackRef.current;
      // in a group nothing below the lobby can be reached (the lobby itself asks to leave)
      if (roomRef.current && s[s.length - 1]?.name === 'room') return;
      if (s.length > 1) {
        ownNav();
        history.back();
      }
    };
    document.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', hide);
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', hide);
      ind.remove();
    };
  }, [interceptBack]);

  const push = useCallback(
    (r: Route) => {
      history.pushState({ d: stackRef.current.length }, '');
      setNav([...stackRef.current, r]);
      window.scrollTo(0, 0);
    },
    [setNav],
  );
  const replace = useCallback(
    (r: Route) => {
      setNav([...stackRef.current.slice(0, -1), r]);
      window.scrollTo(0, 0);
    },
    [setNav],
  );
  const back = useCallback(() => {
    if (stackRef.current.length > 1) {
      ownNav();
      history.back();
    }
  }, []);
  /** Go back to the first screen with this name (or the bottom of the stack). */
  const goTo = useCallback((name: Route['name'], fallbackToBottom = true) => {
    const i = stackRef.current.findIndex((r) => r.name === name);
    if (i < 0 && !fallbackToBottom) return false;
    const n = stackRef.current.length - 1 - Math.max(0, i);
    if (n > 0) {
      ownNav();
      history.go(-n);
    }
    return true;
  }, []);
  /** Back to the game list (the screen after the mode picker). */
  const goHome = useCallback(() => void goTo('home'), [goTo]);
  const goStart = useCallback(() => void goTo('start'), [goTo]);
  const goRoom = useCallback(() => goTo('room', false), [goTo]);

  /* ---- dialogs & toasts ---- */
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })), []);
  const toast = useCallback((text: string) => {
    setToastText(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(null), 2200);
  }, []);

  const drawCtx = useCallback(
    (): DrawCtx => ({
      pack: PACKS[settings.lang],
      level: settings.level,
      players,
      custom,
      penalty: (n) => t.penalty(settings.drink, scaleSips(n, settings.penaltyScale)),
      someone: t.common.someone,
      jul: JUL[settings.lang],
    }),
    [settings.lang, settings.level, settings.drink, settings.penaltyScale, players, custom, t],
  );

  const value = useMemo<AppValue>(
    () => ({
      t, settings, setSettings, players, setPlayers, custom, setCustom, session, setSession,
      route: stack[stack.length - 1], inMode: stack.some((r) => r.name === 'home' || r.name === 'room'), push, replace, back, goHome, goStart, goRoom, confirm, toast, drawCtx,
      room, setRoom, ageOk, setAgeOk, appMode, setAppMode, chips, setChips,
    }),
    [t, settings, setSettings, players, setPlayers, custom, setCustom, session, setSession, stack, push, replace, back, goHome, goStart, goRoom, confirm, toast, drawCtx, room, setRoom, ageOk, setAgeOk, appMode, chips],
  );

  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {dialog && (
        <div className="backdrop center" onClick={() => close(false)}>
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-body">
              <h3 id="dlg-title">{dialog.title}</h3>
              {dialog.body && <p>{dialog.body}</p>}
            </div>
            <div className="dialog-actions">
              <button onClick={() => close(false)}>{dialog.cancel ?? t.common.cancel}</button>
              <button className={dialog.destructive ? 'destructive bold' : 'bold'} onClick={() => close(true)} autoFocus>
                {dialog.ok ?? t.common.yes}
              </button>
            </div>
          </div>
        </div>
      )}
      {toastText && (
        <div className="toast" role="status">
          {toastText}
        </div>
      )}
    </Ctx.Provider>
  );
}

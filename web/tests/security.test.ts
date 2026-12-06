import { describe, expect, it } from 'vitest';
import { cleanText } from '../src/sanitize';
import { RoomSession, validState } from '../src/online/room';
import { createDh, createIdentity, fingerprint, open, seal, sharedKey, sign, verify } from '../src/online/signing';

describe('sanitize', () => {
  it('strips control and bidi-override characters and caps length', () => {
    expect(cleanText('  Kari‮\u0000  ', 20)).toBe('Kari');
    expect(cleanText('a'.repeat(50), 20)).toHaveLength(20);
    expect(cleanText({ evil: true }, 20)).toBe('');
    expect(cleanText('<img src=x onerror=alert(1)>', 200)).toBe('<img src=x onerror=alert(1)>'); // rendered as text by React, never as HTML
  });
  it('keeps joined emoji (zero-width joiner) but drops zero-width spaces', () => {
    expect(cleanText('Kari 👨\u200D👩\u200D👧', 20)).toBe('Kari 👨\u200D👩\u200D👧');
    expect(cleanText('Ka\u200Bri', 20)).toBe('Ka ri');
  });
});

describe('signing', () => {
  it('verifies genuine messages and rejects tampered ones', async () => {
    const id = await createIdentity();
    const other = await createIdentity();
    const body = JSON.stringify({ t: 'vote', choice: 'a' });
    const sig = await sign(id, body);
    expect(await verify(id.publicJwk, body, sig)).toBe(true);
    expect(await verify(id.publicJwk, body.replace('"a"', '"b"'), sig)).toBe(false);
    expect(await verify(other.publicJwk, body, sig)).toBe(false);
    expect(await verify(id.publicJwk, body, 'garbage')).toBe(false);
    expect(await fingerprint(id.publicJwk)).toMatch(/^[A-Za-z0-9_-]{16}$/);
  });
});

describe('room state validation', () => {
  const H = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
  const good = async () => ({
    v: 1, seq: 3, code: 'ABCDEF', hostId: H, hostKey: (await createIdentity()).publicJwk,
    phase: 'playing', locked: false, mode: 'mix', level: 2, drink: 'sips', lang: 'en',
    players: [{ id: H, name: 'Host', color: 1 }], card: { kind: 'challenge', text: 'hi' }, cardNo: 1,
    turnId: null, votes: {}, revealed: false, scores: { [H]: 2 }, customCount: 0, rules: [],
  });

  it('accepts a well-formed state', async () => {
    expect(validState(await good(), 'ABCDEF')).not.toBeNull();
  });

  it('rejects states for another room, unknown modes, oversize rooms or bad cards', async () => {
    expect(validState(await good(), 'ZZZZZZ')).toBeNull();
    expect(validState({ ...(await good()), mode: 'hack' }, 'ABCDEF')).toBeNull();
    expect(validState({ ...(await good()), players: Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, name: 'x', color: 0 })) }, 'ABCDEF')).toBeNull();
    expect(validState({ ...(await good()), card: { kind: 'script', text: 'x' } }, 'ABCDEF')).toBeNull();
    expect(validState({ ...(await good()), hostKey: { kty: 'EC' } }, 'ABCDEF')).toBeNull();
  });

  it('cleans player names coming from the network', async () => {
    const s = validState({ ...(await good()), players: [{ id: H, name: '  Bob‮  ', color: 99 }] }, 'ABCDEF');
    expect(s?.players[0]).toEqual({ id: H, name: 'Bob', color: 99 % 10 });
  });

  it('only accepts real player ids (no "host", "__proto__" or "constructor")', async () => {
    for (const id of ['host', '__proto__', 'constructor', 'h', 'x'.repeat(64)]) {
      expect(validState({ ...(await good()), players: [{ id, name: 'Eve', color: 0 }] }, 'ABCDEF')).toBeNull();
      expect(validState({ ...(await good()), hostId: id }, 'ABCDEF')).toBeNull();
    }
    expect(validState({ ...(await good()), players: [{ id: H, name: 'A', color: 0 }, { id: 'ABCDEFGHJKLMNPQR', name: 'B', color: 1 }] }, 'ABCDEF')).not.toBeNull();
  });
});

describe('private messages', () => {
  it('only the intended player can read a sealed message', async () => {
    const host = await createDh();
    const alice = await createDh();
    const eve = await createDh();
    const box = await seal(await sharedKey(host, alice.publicJwk), { tip: 'TROLL up' }, 'ROOM:alice');
    expect(await open(await sharedKey(alice, host.publicJwk), box, 'ROOM:alice')).toEqual({ tip: 'TROLL up' });
    expect(await open(await sharedKey(eve, host.publicJwk), box, 'ROOM:alice')).toBeNull(); // someone else
    expect(await open(await sharedKey(alice, host.publicJwk), box, 'ROOM:eve')).toBeNull(); // replayed to another player
  });
});

describe('room flood limits', () => {
  it('drops incoming messages past the room-wide cap, whatever sender id they claim', () => {
    const transport = { open: async () => undefined, send: () => undefined, close: () => undefined };
    const room = new RoomSession({ code: 'ABCDEF', me: { id: '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b', name: 'H', color: 0 }, role: 'host', transport });
    const admit = (room as unknown as { admit: () => boolean }).admit.bind(room);
    let ok = 0;
    for (let i = 0; i < 1000; i++) if (admit()) ok++;
    expect(ok).toBe(400);
    room.leave();
  });
});

describe('kicking', () => {
  it('locks the room so the kicked player cannot rejoin under a new identity', async () => {
    const transport = { open: async () => undefined, send: () => undefined, close: () => undefined };
    const host = { id: '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b', name: 'H', color: 0 };
    const room = new RoomSession({ code: 'ABCDEF', me: host, role: 'host', transport });
    await new Promise<void>((r) => { const off = room.subscribe((s) => { if (s.state) { r(); queueMicrotask(() => off()); } }); });
    expect(room.current.state?.locked).toBe(false);
    room.kick('2c5f39cb-3fb2-4e4c-b4a6-fa2ac6b8744c');
    expect(room.current.state?.locked).toBe(true);
    room.leave();
  });
});

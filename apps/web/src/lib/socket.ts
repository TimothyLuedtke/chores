import { io, type Socket } from 'socket.io-client';
import type { LiveChange } from '@chores/shared';

interface ServerEvents {
  change: (change: LiveChange) => void;
}

export type LiveSocket = Socket<ServerEvents, Record<string, never>>;

/**
 * Opens the live connection. It signs in with the same session cookie as the
 * API, and it carries no data: each event only says what to refetch.
 */
export function connectLive(): LiveSocket {
  return io('/live', {
    withCredentials: true,
    // The server speaks WebSocket only.
    transports: ['websocket'],
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 15_000,
  });
}

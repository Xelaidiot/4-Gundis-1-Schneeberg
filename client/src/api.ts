import { playerKey } from './storage';
import { serverBase } from './env';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(serverBase() + url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Server nicht erreichbar.', 0);
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) throw new ApiError(data?.error || `Fehler ${res.status}`, res.status);
  return data as T;
}

export interface WorldInfo {
  code: string; name: string; playTime: number; progress: number; online: number; phase: string | null; max: number;
}
export interface MyWorld {
  code: string; name: string; owned: boolean; playTime: number; progress: number; updatedAt: number; online: number;
}

export const api = {
  createWorld: (name: string) => call<{ code: string }>('POST', '/api/worlds', { key: playerKey(), name }),
  worldInfo: (code: string) => call<WorldInfo>('GET', `/api/worlds/${encodeURIComponent(code)}`),
  myWorlds: () => call<{ worlds: MyWorld[]; slots: number; owned: number }>('GET', `/api/my-worlds?key=${playerKey()}`),
  deleteWorld: (code: string) => call<{ ok: boolean; forgotten?: boolean }>('POST', `/api/worlds/${code}/delete`, { key: playerKey() }),
  session: (code: string) => call<{ roomId: string }>('POST', `/api/worlds/${code}/session`, { key: playerKey() }),
};

/** Erzeugt den unberührten Schneeberg im Hintergrund (für das Hauptmenü). */
import { generateField } from '../../../shared/ice';

self.onmessage = (e: MessageEvent<{ seed: number; level?: number }>) => {
  const data = generateField(e.data.seed, e.data.level ?? 1);
  (self as unknown as Worker).postMessage(data, [data.buffer]);
};

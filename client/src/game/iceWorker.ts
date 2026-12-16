/** Erzeugt den unberührten Scheeberg im Hintergrund (für das Hauptmenü). */
import { generateIce } from '../../../shared/ice';

self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const data = generateIce(e.data.seed);
  (self as unknown as Worker).postMessage(data, [data.buffer]);
};

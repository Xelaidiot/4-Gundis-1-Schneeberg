/** Hintergrund-Thread für die Eisoberfläche. */
import { meshChunk, MeshJob } from './iceMesher';

self.onmessage = (e: MessageEvent<MeshJob>) => {
  const r = meshChunk(e.data);
  (self as unknown as Worker).postMessage(r, [r.pos.buffer, r.nor.buffer, r.col.buffer]);
};

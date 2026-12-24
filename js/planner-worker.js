// Perhitungan rute berjalan di luar layar utama supaya animasinya tetap mulus.
import { planRoutes, trackOf } from './planner.js';

self.addEventListener('message', async ({ data: { id, ask } }) => {
  try {
    self.postMessage({ id, plan: await (ask.spot ? trackOf(ask) : planRoutes({ ...ask, tell: (step) => self.postMessage({ id, step }) })) });
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
});

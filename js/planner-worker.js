// Perhitungan rute berjalan di luar layar utama supaya animasinya tetap mulus.
import { planRoutes, trackOf } from './planner.js';

self.addEventListener('message', async ({ data: { id, ask } }) => {
  try {
    self.postMessage({ id, plan: await (ask.spot ? trackOf : planRoutes)(ask) });
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
});

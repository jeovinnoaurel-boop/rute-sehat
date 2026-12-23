// Skor 0-100 per jam. Bobot adalah tebakan awal yang masuk akal, bukan standar medis.

export const ACTIVITIES = {
  jalan: { label: 'Jalan', verb: 'jalan kaki', kmh: 5, profile: 'foot', distances: [2, 3, 5], heat: 40, wind: 10, dark: 5 },
  lari: { label: 'Lari', verb: 'lari', kmh: 8, profile: 'foot', distances: [3, 5, 10], heat: 50, wind: 15, dark: 8 },
  sepeda: { label: 'Sepeda', verb: 'sepedaan', kmh: 15, profile: 'bike', distances: [10, 20, 30], heat: 40, wind: 30, dark: 15 },
};

export const FIRST_HOUR = 4;
export const LAST_HOUR = 21;

// from/to = jam mulai yang boleh dipilih.
export const TIMES = {
  auto: { label: 'Otomatis', from: 5, to: 19 },
  pagi: { label: 'Pagi', from: 5, to: 9 },
  sore: { label: 'Sore', from: 15, to: 18 },
  malam: { label: 'Malam', from: 18, to: 21 },
};

// Seberapa tidak lazim sebuah jam mulai. Hanya dipakai pada mode Otomatis.
export function habit(hour, weekend) {
  if (hour <= 4) return { cut: 30, why: 'terlalu dini' };
  if (hour === 5) return { cut: 4, why: 'masih dini' };
  if (hour <= 8) return { cut: 0, why: '' };
  if (hour <= 14) return weekend ? { cut: 5, why: 'sudah siang' } : { cut: 15, why: 'jam kerja atau kuliah' };
  if (hour === 15) return weekend ? { cut: 0, why: '' } : { cut: 8, why: 'jam kerja atau kuliah' };
  if (hour <= 18) return { cut: 0, why: '' };
  if (hour === 19) return { cut: 10, why: 'sudah malam' };
  return { cut: 30, why: 'terlalu malam' };
}

export const isWeekend = (date) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
export const hoursNeeded = (km, kmh) => Math.max(1, Math.ceil(km / kmh - 0.1));

// Interpolasi linear antar titik [nilai, potongan].
function ramp(value, points) {
  if (value <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (value <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((value - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return points.at(-1)[1];
}

const has = (v) => typeof v === 'number' && Number.isFinite(v);

export function scoreHour(hour, activityKey, sensitive = false) {
  const a = ACTIVITIES[activityKey];
  const heatFactor = sensitive ? 1.3 : 1;
  const airFactor = sensitive ? 1.5 : 1;
  const rain = Math.max(
    has(hour.rainProb) ? ramp(hour.rainProb, [[20, 0], [90, 40]]) : 0,
    has(hour.rainMm) ? ramp(hour.rainMm, [[0.1, 0], [4, 50]]) : 0,
  );
  const cuts = {
    heat: has(hour.feels) ? ramp(hour.feels, [[26, 0], [40, a.heat]]) * heatFactor : 0,
    air: has(hour.pm25) ? ramp(hour.pm25, [[15, 0], [35, 15], [55, 30], [150, 60]]) * airFactor : 0,
    rain,
    uv: has(hour.uv) ? ramp(hour.uv, [[3, 0], [11, 25]]) : 0,
    wind: has(hour.wind) ? ramp(hour.wind, [[15, 0], [45, a.wind]]) : 0,
    dark: hour.isDay ? 0 : a.dark,
    storm: hour.storm ? 60 : 0,
  };
  for (const k in cuts) cuts[k] = Math.round(cuts[k]);
  const total = Object.values(cuts).reduce((s, v) => s + v, 0);
  return { score: Math.max(0, 100 - total), cuts };
}

export function grade(score) {
  if (score >= 80) return 'Enak';
  if (score >= 60) return 'Lumayan';
  if (score >= 40) return 'Kurang nyaman';
  return 'Sebaiknya tunda';
}

// Kondisi terburuk selama olahraga berlangsung, mulai dari hours[i].
export function span(hours, i, n) {
  const part = hours.slice(i, i + n);
  const worst = (k) => { const v = part.map((h) => h[k]).filter(has); return v.length ? Math.max(...v) : null; };
  return {
    ...hours[i],
    end: hours[i].hour + n,
    feels: worst('feels'), pm25: worst('pm25'), rainProb: worst('rainProb'), rainMm: worst('rainMm'), uv: worst('uv'), wind: worst('wind'),
    isDay: part.every((h) => h.isDay),
    storm: part.some((h) => h.storm),
  };
}

// comfort = cuaca saja. score = cuaca + kebiasaan orang. allowed = boleh direkomendasikan.
export function planDay(hours, date, now, { activity, sensitive = false, time = 'auto', km }) {
  const n = hoursNeeded(km, ACTIVITIES[activity].kmh);
  const range = TIMES[time];
  const weekend = isWeekend(date);
  return hoursFor(hours, date, now)
    .filter((h) => time === 'auto' || (h.hour >= range.from && h.hour <= range.to))
    .map((h) => {
      const s = span(hours, hours.indexOf(h), n);
      const { score: comfort, cuts } = scoreHour(s, activity, sensitive);
      const { cut, why } = time === 'auto' ? habit(h.hour, weekend) : { cut: 0, why: '' };
      return { ...s, comfort, cuts: { ...cuts, habit: cut }, why, score: Math.max(0, comfort - cut), allowed: h.hour >= range.from && h.hour <= range.to };
    });
}

// Gabungkan respons cuaca dan polusi berdasarkan waktu, bukan indeks.
export function mergeHours(weather, air) {
  const w = weather.hourly;
  const pm = new Map((air?.hourly?.time ?? []).map((t, i) => [t, air.hourly.pm2_5[i]]));
  return w.time.slice(0, -1).map((time, i) => ({
    time,
    date: time.slice(0, 10),
    hour: Number(time.slice(11, 13)),
    feels: w.apparent_temperature[i],
    wind: w.wind_speed_10m[i],
    uv: w.uv_index[i],
    isDay: w.is_day[i] === 1 && w.is_day[i + 1] === 1,
    code: w.weather_code?.[i] ?? null,
    storm: (w.weather_code?.[i] ?? 0) >= 95,
    pm25: pm.get(time) ?? null,
    // Open-Meteo mencatat hujan untuk satu jam SEBELUM cap waktu.
    rainProb: w.precipitation_probability[i + 1],
    rainMm: w.precipitation[i + 1],
  }));
}

// Jam di lokasi yang dipilih, bukan jam perangkat.
export function localNow(utcOffsetSeconds, nowMs = Date.now()) {
  const iso = new Date(nowMs + utcOffsetSeconds * 1000).toISOString();
  return { date: iso.slice(0, 10), hour: Number(iso.slice(11, 13)), minute: Number(iso.slice(14, 16)) };
}

export function hoursFor(hours, date, now) {
  return hours.filter((h) => h.date === date && h.hour >= FIRST_HOUR && h.hour <= LAST_HOUR
    && (h.date !== now.date || h.hour >= now.hour));
}

export function bestHour(scored) {
  return scored.reduce((best, h) => (!best || h.score > best.score ? h : best), null);
}

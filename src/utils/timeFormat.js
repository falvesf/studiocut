export function formatHMS(secs) {
  if (secs === null || secs === undefined || isNaN(secs) || secs < 0) return '00:00:00';
  const total = Math.floor(Number(secs));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatTimecode(secs, withTenths = false) {
  if (secs === null || secs === undefined || isNaN(secs) || secs < 0) {
    return withTenths ? '00:00:00.0' : '00:00:00';
  }
  const n = Number(secs);
  const total = Math.floor(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  if (!withTenths) return base;
  const tenth = Math.floor((n % 1) * 10);
  return `${base}.${tenth}`;
}

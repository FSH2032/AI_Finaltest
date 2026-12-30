const base = 'http://localhost:4321';
const j = async (url, method, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = t; }
  console.log(method, url, r.status, JSON.stringify(d).slice(0, 600));
  if (!r.ok) process.exitCode = 1;
  return d;
};
const trips = await (await fetch(base + '/api/trips')).json();
let trip = trips.data.trips.find(t => t.title === '验收行程');
if (!trip) {
  const created = await j('/api/trips', 'POST', { title: '验收行程', start_date: '2026-12-30', end_date: '2026-12-31', budget_cents: 0 });
  trip = created.data.trip;
}
const detail = await (await fetch(base + `/api/trips/${trip.id}`)).json();
const items = detail.data?.items ?? detail.data?.trip?.items ?? [];
console.log('TRIP', JSON.stringify({ id: trip.id, title: trip.title, start: trip.start_date, end: trip.end_date }));
console.log('ITEMS', JSON.stringify(items));
if (items.length === 0) {
  await j(`/api/trips/${trip.id}/items`, 'POST', { day_date: '2026-12-30', start_time: '09:00', end_time: '11:30', attraction_id: 'liugongdao', title: '刘公岛', note: '', cost_cents: 0 });
  await j(`/api/trips/${trip.id}/items`, 'POST', { day_date: '2026-12-30', start_time: null, end_time: null, attraction_id: null, title: '海边散步', note: '', cost_cents: 0 });
  await j(`/api/trips/${trip.id}/items`, 'POST', { day_date: '2026-12-31', start_time: '14:00', end_time: '17:00', attraction_id: 'huaxiacheng', title: '威海华夏城', note: '', cost_cents: 0 });
}

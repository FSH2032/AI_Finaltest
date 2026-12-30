import { existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = process.env.ROAMDAY_DB_PATH ?? path.resolve(process.cwd(), 'data', 'roamday.db');

if (!existsSync(dbPath)) {
	console.log(`数据库尚未创建：${dbPath}`);
	console.log('先启动应用或调用 /api/trips 后再检查。');
	process.exit(0);
}

const db = new DatabaseSync(dbPath, { readOnly: true });

try {
	const trips = db
		.prepare(
			`SELECT t.id, t.title, t.start_date, t.end_date, t.budget_cents,
				(SELECT COUNT(*) FROM itinerary_items i WHERE i.trip_id = t.id) AS item_count,
				(SELECT COALESCE(SUM(i.cost_cents), 0) FROM itinerary_items i WHERE i.trip_id = t.id) AS total_cost_cents
			 FROM trips t ORDER BY t.id ASC`,
		)
		.all();

	const items = db
		.prepare(
			`SELECT id, trip_id, day_date, start_time, end_time, attraction_id, title, cost_cents, sort_order
			 FROM itinerary_items ORDER BY trip_id ASC, day_date ASC, sort_order ASC, id ASC`,
		)
		.all();

	console.log(`数据库：${dbPath}`);
	console.log(`trips 数量：${trips.length}`);
	for (const trip of trips) {
		console.log(
			`  - #${trip.id} ${trip.title} | ${trip.start_date} ~ ${trip.end_date} | budget_cents=${trip.budget_cents} | item_count=${trip.item_count} | total_cost_cents=${trip.total_cost_cents}`,
		);
	}

	console.log(`itinerary_items 数量：${items.length}`);
	for (const item of items) {
		console.log(
			`  - #${item.id} trip_id=${item.trip_id} | ${item.day_date} ${item.start_time ?? '--:--'}~${item.end_time ?? '--:--'} | attraction_id=${item.attraction_id ?? 'null'} | title=${item.title} | cost_cents=${item.cost_cents} | sort_order=${item.sort_order}`,
		);
	}
} finally {
	db.close();
}

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let connection: DatabaseSync | null = null;

export function getDbPath(): string {
	return process.env.ROAMDAY_DB_PATH ?? path.resolve(process.cwd(), 'data', 'roamday.db');
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS trips (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	title TEXT NOT NULL,
	start_date TEXT NOT NULL,
	end_date TEXT NOT NULL,
	budget_cents INTEGER NOT NULL DEFAULT 0 CHECK (budget_cents >= 0),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS itinerary_items (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
	day_date TEXT NOT NULL,
	start_time TEXT,
	end_time TEXT,
	attraction_id TEXT CHECK (
		attraction_id IS NULL
		OR attraction_id IN ('liugongdao', 'huaxiacheng', 'chengshantou')
	),
	title TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_itinerary_items_trip_day
	ON itinerary_items(trip_id, day_date, sort_order);
`;

export function getDb(): DatabaseSync {
	if (connection) return connection;

	const dbPath = getDbPath();
	mkdirSync(path.dirname(dbPath), { recursive: true });

	const db = new DatabaseSync(dbPath);
	db.exec('PRAGMA foreign_keys = ON;');
	db.exec(SCHEMA_SQL);
	connection = db;
	return db;
}

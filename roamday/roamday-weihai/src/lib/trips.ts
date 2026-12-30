import { getDb } from './db';
import { AppError } from './errors';
import { isAttractionId, type AttractionId } from './constants';
import { hasField, validateDate, validateNonNegInt, validateNote, validateOptionalTime, validateTitle } from './validation';
import type { ItineraryItem, Trip, TripDetail, TripRow } from './types';

const nowIso = () => new Date().toISOString();

export function parseId(raw: string | undefined): number | null {
	if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
	const value = Number(raw);
	return Number.isSafeInteger(value) ? value : null;
}

interface TripAggRow extends TripRow {
	item_count: number;
	total_cost_cents: number;
}

function mapTrip(row: TripAggRow): Trip {
	return {
		id: Number(row.id),
		title: row.title,
		start_date: row.start_date,
		end_date: row.end_date,
		budget_cents: Number(row.budget_cents),
		created_at: row.created_at,
		updated_at: row.updated_at,
		item_count: Number(row.item_count),
		total_cost_cents: Number(row.total_cost_cents),
	};
}

function mapItem(row: ItineraryItem): ItineraryItem {
	return {
		id: Number(row.id),
		trip_id: Number(row.trip_id),
		day_date: row.day_date,
		start_time: row.start_time ?? null,
		end_time: row.end_time ?? null,
		attraction_id: row.attraction_id ?? null,
		title: row.title,
		note: row.note ?? '',
		cost_cents: Number(row.cost_cents),
		sort_order: Number(row.sort_order),
		created_at: row.created_at,
		updated_at: row.updated_at,
	};
}

const TRIP_AGG_SELECT = `
	SELECT
		t.id, t.title, t.start_date, t.end_date, t.budget_cents, t.created_at, t.updated_at,
		COUNT(i.id) AS item_count,
		COALESCE(SUM(i.cost_cents), 0) AS total_cost_cents
	FROM trips t
	LEFT JOIN itinerary_items i ON i.trip_id = t.id
`;

export function listTrips(): Trip[] {
	const rows = getDb()
		.prepare(`${TRIP_AGG_SELECT} GROUP BY t.id ORDER BY t.start_date DESC, t.id DESC`)
		.all() as unknown as TripAggRow[];
	return rows.map(mapTrip);
}

export function findTrip(id: number): Trip | null {
	const row = getDb()
		.prepare(`${TRIP_AGG_SELECT} WHERE t.id = ? GROUP BY t.id`)
		.get(id) as unknown as TripAggRow | undefined;
	return row ? mapTrip(row) : null;
}

export function listItems(tripId: number): ItineraryItem[] {
	const rows = getDb()
		.prepare(
			`SELECT * FROM itinerary_items
			 WHERE trip_id = ?
			 ORDER BY day_date ASC,
				CASE WHEN start_time IS NULL THEN 1 ELSE 0 END ASC,
				start_time ASC,
				sort_order ASC,
				id ASC`,
		)
		.all(tripId) as unknown as ItineraryItem[];
	return rows.map(mapItem);
}

export function findTripDetail(id: number): TripDetail | null {
	const trip = findTrip(id);
	if (!trip) return null;
	return { ...trip, items: listItems(id) };
}

export function getTripDetail(id: number): TripDetail {
	const detail = findTripDetail(id);
	if (!detail) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	return detail;
}

export function createTrip(payload: Record<string, unknown>): TripDetail {
	const title = validateTitle(payload.title);
	const start_date = validateDate(payload.start_date, 'start_date', '开始日期');
	const end_date = validateDate(payload.end_date, 'end_date', '结束日期');
	if (start_date > end_date) {
		throw AppError.badRequest('开始日期不能晚于结束日期', 'end_date');
	}
	const budget_cents = validateNonNegInt(payload.budget_cents, 'budget_cents', '预算');

	const now = nowIso();
	const result = getDb()
		.prepare(
			`INSERT INTO trips (title, start_date, end_date, budget_cents, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
		)
		.run(title, start_date, end_date, budget_cents, now, now);

	return getTripDetail(Number(result.lastInsertRowid));
}

export function updateTrip(id: number, payload: Record<string, unknown>): TripDetail {
	const existing = findTrip(id);
	if (!existing) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}

	const hasTitle = hasField(payload, 'title');
	const hasStart = hasField(payload, 'start_date');
	const hasEnd = hasField(payload, 'end_date');
	const hasBudget = hasField(payload, 'budget_cents');
	if (!hasTitle && !hasStart && !hasEnd && !hasBudget) {
		throw AppError.badRequest('没有可更新的字段', undefined, 'NO_FIELDS');
	}

	const title = hasTitle ? validateTitle(payload.title) : existing.title;
	const start_date = hasStart
		? validateDate(payload.start_date, 'start_date', '开始日期')
		: existing.start_date;
	const end_date = hasEnd ? validateDate(payload.end_date, 'end_date', '结束日期') : existing.end_date;
	if (start_date > end_date) {
		throw AppError.badRequest('开始日期不能晚于结束日期', hasEnd ? 'end_date' : 'start_date');
	}
	const budget_cents = hasBudget
		? validateNonNegInt(payload.budget_cents, 'budget_cents', '预算')
		: existing.budget_cents;

	if (hasStart || hasEnd) {
		const outOfRange = getDb()
			.prepare(
				`SELECT COUNT(*) AS count FROM itinerary_items
				 WHERE trip_id = ? AND (day_date < ? OR day_date > ?)`,
			)
			.get(id, start_date, end_date) as unknown as { count: number };
		const affectedCount = Number(outOfRange.count);
		if (affectedCount > 0) {
			throw AppError.conflict(
				`有 ${affectedCount} 个行程项超出新的行程日期范围，请先调整这些行程项后再保存`,
				'ITEMS_OUT_OF_RANGE',
				affectedCount,
				hasEnd ? 'end_date' : 'start_date',
			);
		}
	}

	getDb()
		.prepare(
			`UPDATE trips
			 SET title = ?, start_date = ?, end_date = ?, budget_cents = ?, updated_at = ?
			 WHERE id = ?`,
		)
		.run(title, start_date, end_date, budget_cents, nowIso(), id);

	return getTripDetail(id);
}

export function deleteTrip(id: number): { id: number; deleted: true; deleted_items: number } {
	const existing = findTrip(id);
	if (!existing) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	const db = getDb();
	const countRow = db
		.prepare('SELECT COUNT(*) AS count FROM itinerary_items WHERE trip_id = ?')
		.get(id) as unknown as { count: number };
	db.prepare('DELETE FROM trips WHERE id = ?').run(id);
	return { id, deleted: true, deleted_items: Number(countRow.count) };
}

function validateAttractionId(value: unknown): AttractionId | null {
	if (value === null || value === undefined || value === '') return null;
	if (typeof value !== 'string' || !isAttractionId(value)) {
		throw AppError.badRequest('景点只能选择刘公岛、威海华夏城或成山头', 'attraction_id');
	}
	return value;
}

function ensureDayInTrip(dayDate: string, trip: Trip): void {
	if (dayDate < trip.start_date || dayDate > trip.end_date) {
		throw AppError.badRequest(
			`行程项日期必须在行程日期范围内（${trip.start_date} 至 ${trip.end_date}）`,
			'day_date',
		);
	}
}

function ensureTimeOrder(startTime: string | null, endTime: string | null): void {
	if (startTime && endTime && endTime < startTime) {
		throw AppError.badRequest('结束时间不能早于开始时间', 'end_time');
	}
}

function findItem(tripId: number, itemId: number): ItineraryItem | null {
	const row = getDb()
		.prepare('SELECT * FROM itinerary_items WHERE id = ? AND trip_id = ?')
		.get(itemId, tripId) as unknown as ItineraryItem | undefined;
	return row ? mapItem(row) : null;
}

function getItemOrThrow(tripId: number, itemId: number): ItineraryItem {
	const item = findItem(tripId, itemId);
	if (!item) {
		throw AppError.notFound('ITEM_NOT_FOUND', '行程项不存在');
	}
	return item;
}

export function createItem(tripId: number, payload: Record<string, unknown>): ItineraryItem {
	const trip = findTrip(tripId);
	if (!trip) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}

	const day_date = validateDate(payload.day_date, 'day_date', '行程项日期');
	ensureDayInTrip(day_date, trip);
	const start_time = validateOptionalTime(
		hasField(payload, 'start_time') ? payload.start_time : null,
		'start_time',
		'开始时间',
	);
	const end_time = validateOptionalTime(
		hasField(payload, 'end_time') ? payload.end_time : null,
		'end_time',
		'结束时间',
	);
	ensureTimeOrder(start_time, end_time);
	const attraction_id = validateAttractionId(payload.attraction_id);
	const title = validateTitle(payload.title, 'title', '行程项标题');
	const note = validateNote(payload.note);
	const cost_cents = hasField(payload, 'cost_cents')
		? validateNonNegInt(payload.cost_cents, 'cost_cents', '费用')
		: 0;

	const db = getDb();
	let sortOrder: number;
	if (hasField(payload, 'sort_order')) {
		sortOrder = validateNonNegInt(payload.sort_order, 'sort_order', '排序值');
	} else {
		const nextRow = db
			.prepare(
				'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_order FROM itinerary_items WHERE trip_id = ? AND day_date = ?',
			)
			.get(tripId, day_date) as unknown as { next_order: number };
		sortOrder = Number(nextRow.next_order);
	}

	const now = nowIso();
	const result = db
		.prepare(
			`INSERT INTO itinerary_items
				(trip_id, day_date, start_time, end_time, attraction_id, title, note, cost_cents, sort_order, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.run(tripId, day_date, start_time, end_time, attraction_id, title, note, cost_cents, sortOrder, now, now);

	return getItemOrThrow(tripId, Number(result.lastInsertRowid));
}

export function updateItem(
	tripId: number,
	itemId: number,
	payload: Record<string, unknown>,
): ItineraryItem {
	const trip = findTrip(tripId);
	if (!trip) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	const existing = getItemOrThrow(tripId, itemId);

	const hasDay = hasField(payload, 'day_date');
	const hasStart = hasField(payload, 'start_time');
	const hasEnd = hasField(payload, 'end_time');
	const hasAttraction = hasField(payload, 'attraction_id');
	const hasTitle = hasField(payload, 'title');
	const hasNote = hasField(payload, 'note');
	const hasCost = hasField(payload, 'cost_cents');
	const hasSort = hasField(payload, 'sort_order');
	if (!hasDay && !hasStart && !hasEnd && !hasAttraction && !hasTitle && !hasNote && !hasCost && !hasSort) {
		throw AppError.badRequest('没有可更新的字段', undefined, 'NO_FIELDS');
	}

	const day_date = hasDay
		? validateDate(payload.day_date, 'day_date', '行程项日期')
		: existing.day_date;
	ensureDayInTrip(day_date, trip);
	const start_time = hasStart
		? validateOptionalTime(payload.start_time, 'start_time', '开始时间')
		: existing.start_time;
	const end_time = hasEnd
		? validateOptionalTime(payload.end_time, 'end_time', '结束时间')
		: existing.end_time;
	ensureTimeOrder(start_time, end_time);
	const attraction_id = hasAttraction ? validateAttractionId(payload.attraction_id) : existing.attraction_id;
	const title = hasTitle ? validateTitle(payload.title, 'title', '行程项标题') : existing.title;
	const note = hasNote ? validateNote(payload.note) : existing.note;
	const cost_cents = hasCost
		? validateNonNegInt(payload.cost_cents, 'cost_cents', '费用')
		: existing.cost_cents;
	const sort_order = hasSort
		? validateNonNegInt(payload.sort_order, 'sort_order', '排序值')
		: existing.sort_order;

	getDb()
		.prepare(
			`UPDATE itinerary_items
			 SET day_date = ?, start_time = ?, end_time = ?, attraction_id = ?, title = ?,
				note = ?, cost_cents = ?, sort_order = ?, updated_at = ?
			 WHERE id = ? AND trip_id = ?`,
		)
		.run(
			day_date,
			start_time,
			end_time,
			attraction_id,
			title,
			note,
			cost_cents,
			sort_order,
			nowIso(),
			itemId,
			tripId,
		);

	return getItemOrThrow(tripId, itemId);
}

export function deleteItem(tripId: number, itemId: number): { id: number; deleted: true } {
	const trip = findTrip(tripId);
	if (!trip) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	const result = getDb()
		.prepare('DELETE FROM itinerary_items WHERE id = ? AND trip_id = ?')
		.run(itemId, tripId);
	if (Number(result.changes) === 0) {
		throw AppError.notFound('ITEM_NOT_FOUND', '行程项不存在');
	}
	return { id: itemId, deleted: true };
}

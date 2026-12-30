export interface TripRow {
	id: number;
	title: string;
	start_date: string;
	end_date: string;
	budget_cents: number;
	created_at: string;
	updated_at: string;
}

export interface Trip extends TripRow {
	item_count: number;
	total_cost_cents: number;
}

export interface ItineraryItem {
	id: number;
	trip_id: number;
	day_date: string;
	start_time: string | null;
	end_time: string | null;
	attraction_id: string | null;
	title: string;
	note: string;
	cost_cents: number;
	sort_order: number;
	created_at: string;
	updated_at: string;
}

export interface TripDetail extends Trip {
	items: ItineraryItem[];
}

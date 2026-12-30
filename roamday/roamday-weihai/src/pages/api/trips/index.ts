import type { APIRoute } from 'astro';
import { handleApiError, jsonOk, readJsonObject } from '../../../lib/api';
import { createTrip, listTrips } from '../../../lib/trips';

export const GET: APIRoute = () => {
	try {
		return jsonOk({ trips: listTrips() });
	} catch (error) {
		return handleApiError(error);
	}
};

export const POST: APIRoute = async ({ request }) => {
	try {
		const payload = await readJsonObject(request);
		const trip = createTrip(payload);
		return jsonOk({ trip }, 201);
	} catch (error) {
		return handleApiError(error);
	}
};

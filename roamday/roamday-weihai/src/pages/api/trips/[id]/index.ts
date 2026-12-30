import type { APIRoute } from 'astro';
import { AppError } from '../../../../lib/errors';
import { handleApiError, jsonOk, readJsonObject } from '../../../../lib/api';
import { deleteTrip, getTripDetail, parseId, updateTrip } from '../../../../lib/trips';

function requireTripId(raw: string | undefined): number {
	const id = parseId(raw);
	if (id === null) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	return id;
}

export const GET: APIRoute = ({ params }) => {
	try {
		const trip = getTripDetail(requireTripId(params.id));
		return jsonOk({ trip });
	} catch (error) {
		return handleApiError(error);
	}
};

export const PATCH: APIRoute = async ({ params, request }) => {
	try {
		const id = requireTripId(params.id);
		const payload = await readJsonObject(request);
		const trip = updateTrip(id, payload);
		return jsonOk({ trip });
	} catch (error) {
		return handleApiError(error);
	}
};

export const DELETE: APIRoute = ({ params }) => {
	try {
		const result = deleteTrip(requireTripId(params.id));
		return jsonOk(result);
	} catch (error) {
		return handleApiError(error);
	}
};

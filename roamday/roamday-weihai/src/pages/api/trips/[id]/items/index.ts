import type { APIRoute } from 'astro';
import { AppError } from '../../../../../lib/errors';
import { handleApiError, jsonOk, readJsonObject } from '../../../../../lib/api';
import { createItem, parseId } from '../../../../../lib/trips';

export const POST: APIRoute = async ({ params, request }) => {
	try {
		const tripId = parseId(params.id);
		if (tripId === null) {
			throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
		}
		const payload = await readJsonObject(request);
		const item = createItem(tripId, payload);
		return jsonOk({ item }, 201);
	} catch (error) {
		return handleApiError(error);
	}
};

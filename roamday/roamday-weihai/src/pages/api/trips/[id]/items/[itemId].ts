import type { APIRoute } from 'astro';
import { AppError } from '../../../../../lib/errors';
import { handleApiError, jsonOk, readJsonObject } from '../../../../../lib/api';
import { deleteItem, parseId, updateItem } from '../../../../../lib/trips';

function requireIds(params: Record<string, string | undefined>): { tripId: number; itemId: number } {
	const tripId = parseId(params.id);
	if (tripId === null) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	const itemId = parseId(params.itemId);
	if (itemId === null) {
		throw AppError.notFound('ITEM_NOT_FOUND', '行程项不存在');
	}
	return { tripId, itemId };
}

export const PATCH: APIRoute = async ({ params, request }) => {
	try {
		const { tripId, itemId } = requireIds(params);
		const payload = await readJsonObject(request);
		const item = updateItem(tripId, itemId, payload);
		return jsonOk({ item });
	} catch (error) {
		return handleApiError(error);
	}
};

export const DELETE: APIRoute = ({ params }) => {
	try {
		const { tripId, itemId } = requireIds(params);
		const result = deleteItem(tripId, itemId);
		return jsonOk(result);
	} catch (error) {
		return handleApiError(error);
	}
};

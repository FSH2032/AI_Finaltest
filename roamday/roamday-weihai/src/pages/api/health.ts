import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { handleApiError, jsonOk } from '../../lib/api';

export const GET: APIRoute = () => {
	try {
		getDb().prepare('SELECT 1 AS ok').get();
		return jsonOk({
			status: 'ok',
			service: 'roamday',
			database: 'ok',
			time: new Date().toISOString(),
		});
	} catch (error) {
		return handleApiError(error);
	}
};

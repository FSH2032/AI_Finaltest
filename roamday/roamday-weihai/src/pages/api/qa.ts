import type { APIRoute } from 'astro';
import { handleApiError, jsonOk, readJsonObject } from '../../lib/api';
import { AppError } from '../../lib/errors';
import { answerQuestion } from '../../lib/rag/qa';
import { charLength } from '../../lib/validation';

function validatePositiveInt(value: unknown, field: string, label: string): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || !Number.isSafeInteger(value)) {
		throw new AppError(422, 'VALIDATION_FAILED', `${label}非法`, field);
	}
	return value;
}

function validateQuestion(value: unknown): string {
	if (typeof value !== 'string') {
		throw new AppError(422, 'VALIDATION_FAILED', '问题不能为空', 'question');
	}
	const trimmed = value.trim();
	const length = charLength(trimmed);
	if (length < 1) {
		throw new AppError(422, 'VALIDATION_FAILED', '问题不能为空', 'question');
	}
	if (length > 300) {
		throw new AppError(422, 'VALIDATION_FAILED', '问题不能超过 300 个字', 'question');
	}
	return trimmed;
}

export const POST: APIRoute = async ({ request }) => {
	try {
		const payload = await readJsonObject(request);
		const tripId = validatePositiveInt(payload.tripId, 'tripId', '行程编号');
		const itemId = validatePositiveInt(payload.itemId, 'itemId', '行程项编号');
		const question = validateQuestion(payload.question);
		const data = await answerQuestion(tripId, itemId, question);
		return jsonOk(data);
	} catch (error) {
		return handleApiError(error);
	}
};

import { AppError } from './errors';
import { isPlainObject } from './validation';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

export function jsonOk(data: unknown, status = 200): Response {
	return new Response(JSON.stringify({ ok: true, data }), {
		status,
		headers: JSON_HEADERS,
	});
}

export function jsonError(
	status: number,
	code: string,
	message: string,
	field?: string,
	affectedCount?: number,
): Response {
	const error: Record<string, string | number> = { code, message };
	if (field) error.field = field;
	if (affectedCount !== undefined) error.affectedCount = affectedCount;
	return new Response(JSON.stringify({ ok: false, error }), {
		status,
		headers: JSON_HEADERS,
	});
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw AppError.badRequest('请求体不是合法的 JSON', undefined, 'INVALID_JSON');
	}
	if (!isPlainObject(body)) {
		throw AppError.badRequest('请求体必须为 JSON 对象', undefined, 'INVALID_JSON');
	}
	return body;
}

export function handleApiError(error: unknown): Response {
	if (error instanceof AppError) {
		return jsonError(error.status, error.code, error.message, error.field, error.affectedCount);
	}
	console.error('[api] unexpected error:', error);
	return jsonError(500, 'INTERNAL_ERROR', '服务器内部错误，请稍后重试');
}

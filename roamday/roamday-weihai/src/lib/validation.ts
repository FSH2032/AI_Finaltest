import { AppError } from './errors';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasField(payload: Record<string, unknown>, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(payload, key);
}

export function charLength(value: string): number {
	return [...value].length;
}

export function validateTitle(value: unknown, field = 'title', label = '标题'): string {
	if (typeof value !== 'string') {
		throw AppError.badRequest(`${label}不能为空`, field);
	}
	const trimmed = value.trim();
	const len = charLength(trimmed);
	if (len < 1) {
		throw AppError.badRequest(`${label}不能为空`, field);
	}
	if (len > 80) {
		throw AppError.badRequest(`${label}不能超过 80 个字`, field);
	}
	return trimmed;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function validateDate(value: unknown, field: string, label: string): string {
	if (typeof value !== 'string' || !DATE_RE.test(value)) {
		throw AppError.badRequest(`${label}格式必须为 YYYY-MM-DD`, field);
	}
	const [, y, m, d] = DATE_RE.exec(value) as RegExpExecArray;
	const year = Number(y);
	const month = Number(m);
	const day = Number(d);
	const parsed = new Date(Date.UTC(year, month - 1, day));
	if (
		parsed.getUTCFullYear() !== year ||
		parsed.getUTCMonth() !== month - 1 ||
		parsed.getUTCDate() !== day
	) {
		throw AppError.badRequest(`${label}不是有效的日期`, field);
	}
	return value;
}

export function validateNonNegInt(value: unknown, field: string, label: string): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
		throw AppError.badRequest(`${label}必须为非负整数（单位：分）`, field);
	}
	if (!Number.isSafeInteger(value)) {
		throw AppError.badRequest(`${label}数值过大`, field);
	}
	return value;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateOptionalTime(value: unknown, field: string, label: string): string | null {
	if (value === null || value === undefined || value === '') {
		return null;
	}
	if (typeof value !== 'string' || !TIME_RE.test(value)) {
		throw AppError.badRequest(`${label}必须为空或 HH:mm 格式`, field);
	}
	return value;
}

export function validateNote(value: unknown): string {
	if (value === undefined || value === null) return '';
	if (typeof value !== 'string') {
		throw AppError.badRequest('备注必须为文本', 'note');
	}
	const trimmed = value.trim();
	if (charLength(trimmed) > 500) {
		throw AppError.badRequest('备注不能超过 500 个字', 'note');
	}
	return trimmed;
}

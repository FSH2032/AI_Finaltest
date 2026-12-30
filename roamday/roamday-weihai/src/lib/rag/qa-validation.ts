export const MAX_CLAIMS = 10;

export interface QaClaim {
	text: string;
	chunkId: string;
	quote: string;
}

export interface ValidationCandidate {
	chunkId: string;
	text: string;
}

export type ValidationErrorReason =
	| 'not_json'
	| 'top_level_shape'
	| 'claims_not_array'
	| 'too_many_claims'
	| 'claim_shape'
	| 'empty_field'
	| 'chunk_not_candidate'
	| 'quote_not_substring'
	| 'numbers_not_in_quote';

export type ValidationResult =
	| { ok: true; claims: QaClaim[] }
	| { ok: false; reason: ValidationErrorReason };

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(record: Record<string, unknown>, keys: string[]): boolean {
	const actual = Object.keys(record);
	if (actual.length !== keys.length) return false;
	return keys.every((key) => Object.prototype.hasOwnProperty.call(record, key));
}

function stripWhitespace(value: string): string {
	return value.replace(/\s+/gu, '');
}

/**
 * 严格解析并校验模型输出。
 * - 顶层只允许 claims，条目只允许 text/chunkId/quote，claims 最多 10 条。
 * - chunkId 必须命中本次候选。
 * - quote 去掉空白后必须是该 chunk 原文（同样去掉空白）的连续子串。
 * - claim.text 中的阿拉伯数字必须全部出现在同一条 quote 中。
 */
export function validateModelOutput(
	rawContent: string,
	candidates: ValidationCandidate[],
): ValidationResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawContent.trim());
	} catch {
		return { ok: false, reason: 'not_json' };
	}
	if (!isPlainObject(parsed) || !hasExactKeys(parsed, ['claims'])) {
		return { ok: false, reason: 'top_level_shape' };
	}
	const claimsValue = parsed.claims;
	if (!Array.isArray(claimsValue)) {
		return { ok: false, reason: 'claims_not_array' };
	}
	if (claimsValue.length > MAX_CLAIMS) {
		return { ok: false, reason: 'too_many_claims' };
	}

	const candidateById = new Map(candidates.map((candidate) => [candidate.chunkId, candidate]));
	const normalizedTextById = new Map(
		candidates.map((candidate) => [candidate.chunkId, stripWhitespace(candidate.text)]),
	);

	const claims: QaClaim[] = [];
	for (const item of claimsValue) {
		if (!isPlainObject(item) || !hasExactKeys(item, ['text', 'chunkId', 'quote'])) {
			return { ok: false, reason: 'claim_shape' };
		}
		const rawText = item.text;
		const rawChunkId = item.chunkId;
		const rawQuote = item.quote;
		if (typeof rawText !== 'string' || typeof rawChunkId !== 'string' || typeof rawQuote !== 'string') {
			return { ok: false, reason: 'claim_shape' };
		}
		const text = rawText.trim();
		const chunkId = rawChunkId.trim();
		if (!text || !chunkId || !rawQuote.trim()) {
			return { ok: false, reason: 'empty_field' };
		}
		const candidate = candidateById.get(chunkId);
		if (!candidate) {
			return { ok: false, reason: 'chunk_not_candidate' };
		}
		const normalizedQuote = stripWhitespace(rawQuote);
		if (!normalizedQuote) {
			return { ok: false, reason: 'empty_field' };
		}
		const normalizedChunk = normalizedTextById.get(chunkId) ?? '';
		if (!normalizedChunk.includes(normalizedQuote)) {
			return { ok: false, reason: 'quote_not_substring' };
		}
		const numbers = text.match(/[0-9]+/g) ?? [];
		for (const num of numbers) {
			if (!normalizedQuote.includes(num)) {
				return { ok: false, reason: 'numbers_not_in_quote' };
			}
		}
		claims.push({ text, chunkId, quote: rawQuote });
	}

	return { ok: true, claims };
}

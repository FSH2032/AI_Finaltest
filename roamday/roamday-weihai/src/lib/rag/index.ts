import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolveIndexPath } from './config';

export const EXPECTED_DIM = 1024;

export interface IndexChunk {
	chunkId: string;
	sourceId: string;
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	published_at: string | null;
	fetched_at: string;
	scope: string[];
	active: boolean;
	text: string;
	vector: number[];
}

export interface KnowledgeIndex {
	version: number;
	embeddingModel: string;
	dim: number;
	builtAt: string;
	chunks: IndexChunk[];
}

interface CacheEntry {
	path: string;
	mtimeMs: number;
	index: KnowledgeIndex | null;
}

let cache: CacheEntry | null = null;

function isValidChunk(value: unknown, dim: number): value is IndexChunk {
	if (typeof value !== 'object' || value === null) return false;
	const chunk = value as Record<string, unknown>;
	if (typeof chunk.chunkId !== 'string' || !chunk.chunkId) return false;
	if (typeof chunk.sourceId !== 'string') return false;
	if (typeof chunk.title !== 'string') return false;
	if (typeof chunk.text !== 'string') return false;
	if (typeof chunk.headingPath !== 'string') return false;
	if (!Array.isArray(chunk.scope) || chunk.scope.some((spot) => typeof spot !== 'string')) return false;
	if (typeof chunk.active !== 'boolean') return false;
	if (!Array.isArray(chunk.vector) || chunk.vector.length !== dim) return false;
	for (const value of chunk.vector) {
		if (typeof value !== 'number' || !Number.isFinite(value)) return false;
	}
	return true;
}

function readIndex(): KnowledgeIndex | null {
	const indexPath = resolveIndexPath();
	if (!existsSync(indexPath)) return null;
	let mtimeMs = 0;
	try {
		mtimeMs = statSync(indexPath).mtimeMs;
	} catch {
		return null;
	}
	if (cache && cache.path === indexPath && cache.mtimeMs === mtimeMs) {
		return cache.index;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(indexPath, 'utf8'));
	} catch {
		cache = { path: indexPath, mtimeMs, index: null };
		return null;
	}

	if (typeof parsed !== 'object' || parsed === null) {
		cache = { path: indexPath, mtimeMs, index: null };
		return null;
	}
	const record = parsed as Record<string, unknown>;
	const dim = record.dim;
	const model = record.embeddingModel;
	const chunks = record.chunks;
	if (
		typeof dim !== 'number' ||
		!Number.isInteger(dim) ||
		dim !== EXPECTED_DIM ||
		typeof model !== 'string' ||
		!model ||
		!Array.isArray(chunks)
	) {
		cache = { path: indexPath, mtimeMs, index: null };
		return null;
	}
	if (!chunks.every((chunk) => isValidChunk(chunk, dim))) {
		cache = { path: indexPath, mtimeMs, index: null };
		return null;
	}

	const index: KnowledgeIndex = {
		version: typeof record.version === 'number' ? record.version : 1,
		embeddingModel: model,
		dim,
		builtAt: typeof record.builtAt === 'string' ? record.builtAt : '',
		chunks: chunks as IndexChunk[],
	};
	cache = { path: indexPath, mtimeMs, index };
	return index;
}

export function loadKnowledgeIndex(): KnowledgeIndex | null {
	return readIndex();
}

import type { IndexChunk, KnowledgeIndex } from './index';

export interface RetrievalOptions {
	topK: number;
	minScore: number;
}

export interface RetrievedChunk {
	chunk: IndexChunk;
	score: number;
}

const MAX_PER_SOURCE = 2;

function dotProduct(a: number[], b: number[]): number {
	let sum = 0;
	const len = Math.min(a.length, b.length);
	for (let i = 0; i < len; i += 1) {
		sum += a[i] * b[i];
	}
	return sum;
}

function matchesScope(chunk: IndexChunk, spot: string): boolean {
	return Array.isArray(chunk.scope) && chunk.scope.includes(spot);
}

export function retrieveChunks(
	index: KnowledgeIndex,
	spot: string,
	queryVector: number[],
	options: RetrievalOptions,
): RetrievedChunk[] {
	const minScore = Math.min(1, Math.max(0, options.minScore));
	const topK = Math.min(10, Math.max(1, Math.floor(options.topK)));

	const scored: RetrievedChunk[] = [];
	for (const chunk of index.chunks) {
		if (chunk.active !== true) continue;
		if (!matchesScope(chunk, spot)) continue;
		if (chunk.vector.length !== queryVector.length) continue;
		const score = dotProduct(chunk.vector, queryVector);
		if (!Number.isFinite(score)) continue;
		if (score < minScore) continue;
		scored.push({ chunk, score });
	}

	scored.sort((a, b) => b.score - a.score);

	const perSource = new Map<string, number>();
	const results: RetrievedChunk[] = [];
	for (const entry of scored) {
		if (results.length >= topK) break;
		const count = perSource.get(entry.chunk.sourceId) ?? 0;
		if (count >= MAX_PER_SOURCE) continue;
		perSource.set(entry.chunk.sourceId, count + 1);
		results.push(entry);
	}
	return results;
}

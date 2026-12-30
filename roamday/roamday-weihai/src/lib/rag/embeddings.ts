import type { RagConfig } from './config';
import { EXPECTED_DIM } from './index';

const EMBED_TIMEOUT_MS = 15_000;

function normalize(vector: number[]): number[] {
	let sum = 0;
	for (const value of vector) sum += value * value;
	const norm = Math.sqrt(sum);
	if (!Number.isFinite(norm) || norm === 0) {
		throw new Error('invalid embedding norm');
	}
	return vector.map((value) => value / norm);
}

export async function embedQuery(text: string, config: RagConfig): Promise<number[]> {
	if (!config.siliconflowKey) {
		throw new Error('missing siliconflow key');
	}
	let response: Response;
	try {
		response = await fetch(`${config.siliconflowBaseUrl}/embeddings`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${config.siliconflowKey}`,
			},
			body: JSON.stringify({ model: config.embeddingModel, input: [text] }),
			signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
		});
	} catch (error) {
		const reason = error instanceof Error ? error.name : 'unknown';
		throw new Error(`embedding request failed: ${reason}`);
	}
	if (!response.ok) {
		throw new Error(`embedding upstream status ${response.status}`);
	}
	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		throw new Error('embedding upstream invalid json');
	}
	const data = (payload as { data?: unknown })?.data;
	if (!Array.isArray(data) || data.length === 0) {
		throw new Error('embedding upstream empty data');
	}
	const vector = (data[0] as { embedding?: unknown })?.embedding;
	if (!Array.isArray(vector) || vector.length !== EXPECTED_DIM) {
		throw new Error('embedding dimension mismatch');
	}
	for (const value of vector) {
		if (typeof value !== 'number' || !Number.isFinite(value)) {
			throw new Error('embedding contains invalid number');
		}
	}
	return normalize(vector as number[]);
}

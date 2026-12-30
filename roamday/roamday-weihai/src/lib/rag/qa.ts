import { getDb } from '../db';
import { AppError } from '../errors';
import { attractionName, isAttractionId } from '../constants';
import { getRagConfig } from './config';
import { embedQuery } from './embeddings';
import { loadKnowledgeIndex } from './index';
import { chatJson } from './llm';
import { buildQaMessages, buildRepairMessages } from './prompt';
import { validateModelOutput, type QaClaim } from './qa-validation';
import { retrieveChunks } from './retrieval';

export type { QaClaim };

export interface QaCitation {
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	fetchedAt: string;
	publishedAt: string | null;
	summary: string;
}

export interface QaAnswerClaim extends QaClaim {
	citation: QaCitation;
}

export interface QaCandidateMetadata {
	chunkId: string;
	sourceId: string;
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	published_at: string | null;
	fetched_at: string;
}

export type QaResult =
	| { status: 'no_evidence' }
	| {
			status: 'answered';
			claims: QaAnswerClaim[];
			candidates: QaCandidateMetadata[];
	  };

interface ItemRow {
	id: number;
	day_date: string;
	attraction_id: string | null;
}

function unavailable(): AppError {
	return new AppError(503, 'UNAVAILABLE', '服务暂不可用，请稍后重试');
}

function logStage(stage: string, reason: string): void {
	console.warn(`[qa] ${stage} failed: ${reason}`);
}

function buildCitation(chunk: {
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	fetched_at: string;
	published_at: string | null;
}): QaCitation {
	const title = chunk.title;
	const publisher = chunk.publisher;
	const headingPath = chunk.headingPath;
	const url = chunk.url;
	const fetchedAt = chunk.fetched_at;
	const publishedAt = chunk.published_at;
	const summary = [
		`依据：《${title}》`,
		headingPath ? `章节：${headingPath}` : '',
		`发布单位：${publisher || '未标注'}`,
		`原文链接：${url}`,
		`获取日期：${fetchedAt}`,
		`发布日期：${publishedAt ?? '未标注'}`,
	].filter(Boolean).join(' · ');
	return { title, publisher, headingPath, url, fetchedAt, publishedAt, summary };
}

export async function answerQuestion(
	tripId: number,
	itemId: number,
	question: string,
): Promise<QaResult> {
	const db = getDb();
	const trip = db.prepare('SELECT id FROM trips WHERE id = ?').get(tripId) as { id: number } | undefined;
	if (!trip) {
		throw AppError.notFound('TRIP_NOT_FOUND', '行程不存在');
	}
	const item = db
		.prepare('SELECT id, day_date, attraction_id FROM itinerary_items WHERE id = ? AND trip_id = ?')
		.get(itemId, tripId) as ItemRow | undefined;
	if (!item) {
		throw AppError.notFound('ITEM_NOT_FOUND', '行程项不存在');
	}
	if (!item.attraction_id || !isAttractionId(item.attraction_id)) {
		return { status: 'no_evidence' };
	}
	const spot = attractionName(item.attraction_id);
	const date = item.day_date;

	const config = getRagConfig();
	if (!config.siliconflowKey || !config.deepseekKey) {
		logStage('config', 'missing key');
		throw unavailable();
	}
	const index = loadKnowledgeIndex();
	if (!index) {
		logStage('index', 'index missing or invalid');
		throw unavailable();
	}

	let queryVector: number[];
	try {
		queryVector = await embedQuery(question, config);
	} catch (error) {
		logStage('embedding', error instanceof Error ? error.name : 'unknown');
		throw unavailable();
	}

	const retrieved = retrieveChunks(index, spot, queryVector, {
		topK: config.topK,
		minScore: config.minScore,
	});
	if (retrieved.length === 0) {
		return { status: 'no_evidence' };
	}

	const messages = buildQaMessages({
		spot,
		date,
		question,
		candidates: retrieved.map((entry) => ({ chunkId: entry.chunk.chunkId, text: entry.chunk.text })),
	});
	const validationCandidates = retrieved.map((entry) => ({
		chunkId: entry.chunk.chunkId,
		text: entry.chunk.text,
	}));

	const validate = (rawContent: string) => validateModelOutput(rawContent, validationCandidates);

	let rawContent: string;
	try {
		rawContent = await chatJson(messages, config);
	} catch (error) {
		logStage('llm', error instanceof Error ? error.name : 'unknown');
		throw unavailable();
	}

	let claims = validate(rawContent);
	if (!claims.ok) {
		const reason = claims.reason;
		logStage('validation', reason);
		let repairContent: string;
		try {
			repairContent = await chatJson(buildRepairMessages(messages, rawContent, reason), config);
		} catch (error) {
			logStage('llm-repair', error instanceof Error ? error.name : 'unknown');
			throw unavailable();
		}
		claims = validate(repairContent);
		if (!claims.ok) {
			logStage('validation-repair', claims.reason);
			throw unavailable();
		}
	}

	if (claims.claims.length === 0) {
		return { status: 'no_evidence' };
	}

	const candidateById = new Map(retrieved.map((entry) => [entry.chunk.chunkId, entry.chunk]));
	const answeredClaims: QaAnswerClaim[] = claims.claims.map((claim) => {
		const chunk = candidateById.get(claim.chunkId);
		if (!chunk) {
			// validateModelOutput 已保证 chunkId 在候选集中
			throw unavailable();
		}
		return { ...claim, citation: buildCitation(chunk) };
	});

	const candidates: QaCandidateMetadata[] = retrieved.map(({ chunk }) => ({
		chunkId: chunk.chunkId,
		sourceId: chunk.sourceId,
		title: chunk.title,
		publisher: chunk.publisher,
		headingPath: chunk.headingPath,
		url: chunk.url,
		published_at: chunk.published_at,
		fetched_at: chunk.fetched_at,
	}));

	return { status: 'answered', claims: answeredClaims, candidates };
}

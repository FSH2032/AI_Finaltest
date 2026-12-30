import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const EMBEDDING_DIM = 1024;
const CHUNK_TARGET = 350;
const CHUNK_OVERLAP = 50;
const CHUNK_MAX = 420;
const EMBED_BATCH_SIZE = 16;
const EMBED_TIMEOUT_MS = 30_000;

interface SourceEntry {
	sourceId: string;
	file: string;
	title: string;
	publisher?: string | null;
	publishDate?: string | null;
	acquiredAt: string;
	sourceRef: string;
	spots: string[];
	verified?: boolean;
	active: boolean;
}

interface ChunkDraft {
	chunkId: string;
	sourceId: string;
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	published_at: string | null;
	fetched_at: string;
	scope: string[];
	active: true;
	text: string;
}

interface IndexChunk extends ChunkDraft {
	vector: number[];
}

function loadEnvFile(): void {
	const envPath = path.resolve(process.cwd(), '.env');
	if (existsSync(envPath)) {
		try {
			process.loadEnvFile(envPath);
		} catch {
			// 忽略 .env 解析失败，仅使用进程环境变量
		}
	}
}

function resolveKnowledgeDir(): string {
	if (process.env.KB_DIR?.trim()) {
		return path.resolve(process.env.KB_DIR.trim());
	}
	const candidates = [
		path.resolve(process.cwd(), 'knowledge'),
		path.resolve(process.cwd(), '..', 'knowledge'),
		path.resolve(process.cwd(), '..', '..', 'knowledge'),
	];
	for (const dir of candidates) {
		if (existsSync(path.join(dir, 'sources.json'))) return dir;
	}
	return candidates[0];
}

function cpLen(text: string): number {
	return [...text].length;
}

function tailChars(text: string, count: number): string {
	const chars = [...text];
	const tail = chars.slice(Math.max(0, chars.length - count)).join('');
	return tail.trimStart();
}

function hardSplit(text: string, max: number): string[] {
	const chars = [...text];
	if (chars.length <= max) return [text];
	const pieces: string[] = [];
	for (let i = 0; i < chars.length; i += max) {
		pieces.push(chars.slice(i, i + max).join(''));
	}
	return pieces;
}

function splitLongText(text: string, max: number): string[] {
	if (cpLen(text) <= max) return [text];
	const parts = text.match(/[^。！？；!?;\n]+[。！？；!?;]?|\n+/g) ?? [text];
	const pieces: string[] = [];
	let buf = '';
	for (const part of parts) {
		if (!part) continue;
		if (cpLen(part) > max) {
			if (buf) {
				pieces.push(buf);
				buf = '';
			}
			for (const piece of hardSplit(part, max)) pieces.push(piece);
			continue;
		}
		if (!buf) {
			buf = part;
		} else if (cpLen(buf) + cpLen(part) <= max) {
			buf += part;
		} else {
			pieces.push(buf);
			buf = part;
		}
	}
	if (buf) pieces.push(buf);
	return pieces.filter((p) => p.trim().length > 0);
}

function parseSections(markdown: string): { headingPath: string; paragraphs: string[] }[] {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const sections: { headingPath: string; paragraphs: string[] }[] = [];
	const headingStack: string[] = [];
	let headingPath = '正文';
	let paragraphs: string[] = [];
	let currentLines: string[] = [];
	let inFence = false;

	const flushParagraph = () => {
		const text = currentLines.join('\n').trim();
		if (text) paragraphs.push(text);
		currentLines = [];
	};
	const flushSection = () => {
		flushParagraph();
		if (paragraphs.length > 0) {
			sections.push({ headingPath, paragraphs });
			paragraphs = [];
		}
	};

	for (const rawLine of lines) {
		const trimmed = rawLine.trim();
		if (/^```/.test(trimmed)) {
			inFence = !inFence;
			currentLines.push(rawLine);
			continue;
		}
		if (!inFence) {
			const heading = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(trimmed);
			if (heading) {
				flushSection();
				const level = heading[1].length;
				headingStack.length = level;
				headingStack[level - 1] = heading[2].trim();
				headingPath = headingStack.filter((h) => Boolean(h)).join(' > ') || '正文';
				continue;
			}
			if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
				flushParagraph();
				continue;
			}
			if (trimmed === '') {
				flushParagraph();
				continue;
			}
		}
		currentLines.push(rawLine);
	}
	flushSection();
	return sections;
}

function chunkSection(paragraphs: string[]): string[] {
	const chunks: string[] = [];
	let current = '';
	const flush = () => {
		const text = current.trim();
		if (text) chunks.push(text);
		current = '';
	};

	for (const paragraph of paragraphs) {
		const segments = splitLongText(paragraph.trim(), CHUNK_TARGET);
		for (let i = 0; i < segments.length; i += 1) {
			const segment = segments[i];
			if (!current) {
				current = segment;
				continue;
			}
			const joiner = i === 0 ? '\n\n' : '';
			const candidate = current + joiner + segment;
			if (cpLen(candidate) <= CHUNK_TARGET) {
				current = candidate;
				continue;
			}
			const prev = current;
			flush();
			const overlap = tailChars(prev, CHUNK_OVERLAP);
			let next = overlap ? overlap + joiner + segment : segment;
			if (cpLen(next) > CHUNK_MAX) next = segment;
			current = next;
		}
	}
	flush();
	return chunks;
}

function isValidDateText(value: unknown): boolean {
	if (typeof value !== 'string') return false;
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!m) return false;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
}

function normalizeVector(vector: number[]): number[] {
	let sum = 0;
	for (const value of vector) sum += value * value;
	const norm = Math.sqrt(sum);
	if (!Number.isFinite(norm) || norm === 0) {
		throw new Error('向量归一化失败：范数非法');
	}
	return vector.map((value) => value / norm);
}

function validateSource(entry: unknown, index: number): SourceEntry {
	if (typeof entry !== 'object' || entry === null) {
		throw new Error(`sources.json 第 ${index + 1} 条不是对象`);
	}
	const item = entry as Record<string, unknown>;
	const required = ['sourceId', 'file', 'title', 'acquiredAt', 'sourceRef', 'spots', 'active'];
	for (const key of required) {
		if (!(key in item)) throw new Error(`sources.json 第 ${index + 1} 条缺少字段 ${key}`);
	}
	if (typeof item.sourceId !== 'string' || !item.sourceId.trim()) {
		throw new Error(`sources.json 第 ${index + 1} 条 sourceId 非法`);
	}
	if (typeof item.file !== 'string' || !item.file.trim()) {
		throw new Error(`sources.json 第 ${index + 1} 条 file 非法`);
	}
	if (typeof item.title !== 'string') {
		throw new Error(`sources.json 第 ${index + 1} 条 title 非法`);
	}
	if (typeof item.acquiredAt !== 'string' || !isValidDateText(item.acquiredAt)) {
		throw new Error(`sources.json 第 ${index + 1} 条 acquiredAt 非法`);
	}
	if (typeof item.sourceRef !== 'string' || !item.sourceRef.trim()) {
		throw new Error(`sources.json 第 ${index + 1} 条 sourceRef 非法`);
	}
	if (!Array.isArray(item.spots) || item.spots.some((spot) => typeof spot !== 'string' || !spot.trim())) {
		throw new Error(`sources.json 第 ${index + 1} 条 spots 非法`);
	}
	if (typeof item.active !== 'boolean') {
		throw new Error(`sources.json 第 ${index + 1} 条 active 非法`);
	}
	if (item.publishDate !== null && item.publishDate !== undefined) {
		if (!isValidDateText(item.publishDate)) {
			throw new Error(`sources.json 第 ${index + 1} 条 publishDate 非法`);
		}
	}
	return {
		sourceId: item.sourceId.trim(),
		file: item.file.trim(),
		title: item.title,
		publisher: typeof item.publisher === 'string' ? item.publisher : '',
		publishDate: (item.publishDate ?? null) as string | null,
		acquiredAt: item.acquiredAt,
		sourceRef: item.sourceRef,
		spots: item.spots as string[],
		verified: item.verified === true,
		active: item.active,
	};
}

async function fetchEmbeddings(texts: string[], apiKey: string, baseUrl: string, model: string): Promise<number[][]> {
	const result: number[][] = [];
	for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
		const batch = texts.slice(start, start + EMBED_BATCH_SIZE);
		let response: Response;
		try {
			response = await fetch(`${baseUrl.replace(/\/+$/, '')}/embeddings`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify({ model, input: batch }),
				signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
			});
		} catch (error) {
			const reason = error instanceof Error ? error.name : 'unknown';
			throw new Error(`Embedding 请求失败（${reason}）`);
		}
		if (!response.ok) {
			throw new Error(`Embedding 上游返回非 2xx（HTTP ${response.status}）`);
		}
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			throw new Error('Embedding 上游响应不是合法 JSON');
		}
		const data = (payload as { data?: unknown })?.data;
		if (!Array.isArray(data) || data.length !== batch.length) {
			throw new Error('Embedding 上游返回数量与输入不一致');
		}
		const ordered = [...data].sort((a, b) => {
			const ai = Number((a as { index?: number })?.index ?? 0);
			const bi = Number((b as { index?: number })?.index ?? 0);
			return ai - bi;
		});
		for (const entry of ordered) {
			const vector = (entry as { embedding?: unknown })?.embedding;
			if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIM) {
				throw new Error(`Embedding 维度不是 ${EMBEDDING_DIM}`);
			}
			for (const value of vector) {
				if (typeof value !== 'number' || !Number.isFinite(value)) {
					throw new Error('Embedding 含非法数值');
				}
			}
			result.push(normalizeVector(vector as number[]));
		}
	}
	return result;
}

async function main(): Promise<void> {
	loadEnvFile();
	const knowledgeDir = resolveKnowledgeDir();
	const sourcesPath = path.join(knowledgeDir, 'sources.json');
	if (!existsSync(sourcesPath)) {
		throw new Error(`找不到来源清单：${sourcesPath}`);
	}

	const apiKey = process.env.SILICONFLOW_API_KEY?.trim() ?? '';
	if (!apiKey) {
		throw new Error('缺少 SILICONFLOW_API_KEY');
	}
	const baseUrl = process.env.SILICONFLOW_BASE_URL?.trim() || 'https://api.siliconflow.cn/v1';
	const model = process.env.EMBEDDING_MODEL?.trim() || 'BAAI/bge-m3';

	const rawSources = JSON.parse(readFileSync(sourcesPath, 'utf8')) as unknown;
	if (!Array.isArray(rawSources)) {
		throw new Error('sources.json 顶层必须为数组');
	}
	const sources = rawSources.map(validateSource);
	const activeSources = sources.filter((source) => source.active === true);
	if (activeSources.length === 0) {
		throw new Error('没有 active 来源，语料为空');
	}

	const seenSourceIds = new Set<string>();
	const chunks: ChunkDraft[] = [];
	for (const source of activeSources) {
		if (seenSourceIds.has(source.sourceId)) {
			throw new Error(`sourceId 重复：${source.sourceId}`);
		}
		seenSourceIds.add(source.sourceId);

		const markdownPath = path.join(knowledgeDir, source.file);
		if (!existsSync(markdownPath)) {
			throw new Error(`找不到来源文件：${source.file}`);
		}
		const markdown = readFileSync(markdownPath, 'utf8');
		const sections = parseSections(markdown);
		let chunkSeq = 0;
		for (const section of sections) {
			const texts = chunkSection(section.paragraphs);
			for (const text of texts) {
				chunkSeq += 1;
				chunks.push({
					chunkId: `${source.sourceId}#${String(chunkSeq).padStart(3, '0')}`,
					sourceId: source.sourceId,
					title: source.title,
					publisher: source.publisher ?? '',
					headingPath: section.headingPath,
					url: source.sourceRef,
					published_at: source.publishDate ?? null,
					fetched_at: source.acquiredAt,
					scope: [...source.spots],
					active: true,
					text,
				});
			}
		}
	}

	if (chunks.length === 0) {
		throw new Error('切分结果为空，未生成任何切片');
	}

	const vectors = await fetchEmbeddings(
		chunks.map((chunk) => chunk.text),
		apiKey,
		baseUrl,
		model,
	);
	if (vectors.length !== chunks.length) {
		throw new Error('向量数量与切片数量不一致');
	}

	const indexedChunks: IndexChunk[] = chunks.map((chunk, index) => ({
		...chunk,
		vector: vectors[index],
	}));

	const indexPayload = {
		version: 1,
		embeddingModel: model,
		dim: EMBEDDING_DIM,
		builtAt: new Date().toISOString(),
		chunks: indexedChunks,
	};

	const indexDir = path.join(knowledgeDir, 'index');
	const indexPath = path.join(indexDir, 'index.json');
	mkdirSync(indexDir, { recursive: true });
	const tempPath = `${indexPath}.tmp-${process.pid}-${Date.now()}`;
	try {
		writeFileSync(tempPath, JSON.stringify(indexPayload), 'utf8');
		renameSync(tempPath, indexPath);
	} catch (error) {
		try {
			if (existsSync(tempPath)) unlinkSync(tempPath);
		} catch {
			// 清理临时文件失败不覆盖原始错误
		}
		throw error;
	}

	console.log(`来源（active）：${activeSources.length}`);
	console.log(`切片数：${indexedChunks.length}`);
	console.log(`模型：${model}`);
	console.log(`向量维度：${EMBEDDING_DIM}`);
	console.log(`索引文件：${indexPath}`);
}

main().catch((error) => {
	const message = error instanceof Error ? error.message : '未知错误';
	console.error(`[kb:ingest] 失败：${message}`);
	process.exit(1);
});

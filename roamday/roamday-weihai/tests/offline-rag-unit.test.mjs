import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { retrieveChunks } from '../src/lib/rag/retrieval.ts';

const execFileAsync = promisify(execFile);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DIM = 1024;
const vector = (x, y = 0) => {
	const values = new Array(DIM).fill(0);
	values[0] = x;
	if (DIM > 1) values[1] = y;
	return values;
};

function makeChunk(overrides = {}) {
	return {
		chunkId: 'chunk#001',
		sourceId: 'src-a',
		title: '测试资料',
		publisher: '测试单位',
		headingPath: '章节',
		url: 'https://example.test/source',
		published_at: null,
		fetched_at: '2026-12-30',
		scope: ['刘公岛'],
		active: true,
		text: '测试原文',
		vector: vector(1),
		...overrides,
	};
}

function makeIndex(chunks) {
	return {
		version: 1,
		embeddingModel: 'mock-embed',
		dim: DIM,
		builtAt: '2026-12-30T00:00:00.000Z',
		chunks,
	};
}

let embedServer;
let embedPort;

before(async () => {
	embedServer = http.createServer((req, res) => {
		if (req.method !== 'POST' || req.url !== '/embeddings') {
			res.writeHead(404, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ error: 'not found' }));
			return;
		}
		let raw = '';
		req.on('data', (chunk) => {
			raw += chunk;
		});
		req.on('end', () => {
			const body = JSON.parse(raw || '{}');
			const inputs = Array.isArray(body.input) ? body.input : [body.input];
			const data = inputs.map((_, index) => ({
				index,
				embedding: vector(1),
			}));
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ data }));
		});
	});
	await new Promise((resolve) => embedServer.listen(0, '127.0.0.1', resolve));
	embedPort = embedServer.address().port;
});

after(async () => {
	if (embedServer) {
		await new Promise((resolve) => embedServer.close(resolve));
	}
});

test('检索遵循 topK 上限', () => {
	const chunks = [
		makeChunk({ chunkId: 'a#001', sourceId: 'a' }),
		makeChunk({ chunkId: 'b#001', sourceId: 'b' }),
		makeChunk({ chunkId: 'c#001', sourceId: 'c' }),
	];
	const results = retrieveChunks(makeIndex(chunks), '刘公岛', vector(1), { topK: 2, minScore: 0.45 });
	assert.equal(results.length, 2);
});

test('检索过滤低于阈值的候选', () => {
	const chunks = [
		makeChunk({ chunkId: 'high#001', sourceId: 'a', vector: vector(0.9, 0) }),
		makeChunk({ chunkId: 'low#001', sourceId: 'b', vector: vector(0.2, 0) }),
	];
	const above = retrieveChunks(makeIndex(chunks), '刘公岛', vector(1, 0), { topK: 4, minScore: 0.5 });
	assert.deepEqual(above.map((r) => r.chunk.chunkId), ['high#001']);

	const none = retrieveChunks(makeIndex(chunks), '刘公岛', vector(1, 0), { topK: 4, minScore: 0.95 });
	assert.equal(none.length, 0);
});

test('同一来源最多保留 2 条，且按分数排序', () => {
	const chunks = [
		makeChunk({ chunkId: 'a#001', sourceId: 'a', vector: vector(1, 0) }),
		makeChunk({ chunkId: 'a#002', sourceId: 'a', vector: vector(0.99, 0) }),
		makeChunk({ chunkId: 'a#003', sourceId: 'a', vector: vector(0.98, 0) }),
		makeChunk({ chunkId: 'b#001', sourceId: 'b', vector: vector(0.97, 0) }),
	];
	const results = retrieveChunks(makeIndex(chunks), '刘公岛', vector(1, 0), { topK: 5, minScore: 0.45 });
	assert.deepEqual(
		results.map((r) => r.chunk.chunkId),
		['a#001', 'a#002', 'b#001'],
	);
});

test('检索只保留 active 且属于当前景点范围的切片', () => {
	const chunks = [
		makeChunk({ chunkId: 'ok#001', sourceId: 'a' }),
		makeChunk({ chunkId: 'inactive#001', sourceId: 'b', active: false }),
		makeChunk({ chunkId: 'other-spot#001', sourceId: 'c', scope: ['威海华夏城'] }),
	];
	const results = retrieveChunks(makeIndex(chunks), '刘公岛', vector(1), { topK: 4, minScore: 0.45 });
	assert.deepEqual(results.map((r) => r.chunk.chunkId), ['ok#001']);
});

test('切分保留标题层级并生成稳定 chunkId', async () => {
	const tempDir = mkdtempSync(path.join(tmpdir(), 'roamday-kb-chunk-'));
	try {
		mkdirSync(path.join(tempDir, 'sources'), { recursive: true });
		writeFileSync(
			path.join(tempDir, 'sources.json'),
			JSON.stringify(
				[
					{
						sourceId: 'mock-guide',
						file: 'sources/guide.md',
						title: '模拟景区指南',
						publisher: '模拟发布单位',
						publishDate: '2026-12-01',
						acquiredAt: '2026-12-30',
						sourceRef: 'https://example.test/guide',
						spots: ['刘公岛'],
						verified: true,
						active: true,
					},
				],
				null,
				2,
			),
		);
		writeFileSync(
			path.join(tempDir, 'sources', 'guide.md'),
			[
				'# 刘公岛景区',
				'',
				'## 票价',
				'',
				'刘公岛景区门票为122元/人次。',
				'',
				'## 交通',
				'',
				'请提前预约船票。',
				'',
			].join('\n'),
		);
		const env = {
			...process.env,
			KB_DIR: tempDir,
			SILICONFLOW_API_KEY: 'mock-key',
			SILICONFLOW_BASE_URL: `http://127.0.0.1:${embedPort}`,
			EMBEDDING_MODEL: 'mock-embed',
		};
		const runIngest = () =>
			execFileAsync(process.execPath, ['scripts/kb-ingest.ts'], {
				cwd: projectRoot,
				env,
			});

		await runIngest();
		const indexPath = path.join(tempDir, 'index', 'index.json');
		const first = JSON.parse(readFileSync(indexPath, 'utf8'));
		assert.ok(first.chunks.length >= 2, '应至少切分出门票和交通两个片段');
		assert.ok(
			first.chunks.every((chunk) => chunk.title === '模拟景区指南'),
			'切片应保留来源标题',
		);
		assert.ok(
			first.chunks.some((chunk) => chunk.headingPath.includes('刘公岛景区') && chunk.headingPath.includes('票价')),
			'应保留多级标题路径',
		);
		assert.ok(
			first.chunks.some((chunk) => chunk.headingPath.includes('刘公岛景区') && chunk.headingPath.includes('交通')),
			'应保留交通章节标题路径',
		);
		const firstIds = first.chunks.map((chunk) => chunk.chunkId);
		assert.equal(firstIds[0], 'mock-guide#001');
		assert.ok(firstIds.every((id) => /^mock-guide#\d{3}$/.test(id)));

		await runIngest();
		const second = JSON.parse(readFileSync(indexPath, 'utf8'));
		assert.deepEqual(second.chunks.map((chunk) => chunk.chunkId), firstIds);
	} finally {
		rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	}
});

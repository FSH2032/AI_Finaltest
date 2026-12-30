import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPort = 4393;
const mainBaseUrl = `http://127.0.0.1:${mainPort}`;

const tempDir = mkdtempSync(path.join(tmpdir(), 'roamday-offline-api-'));
const mainDbPath = path.join(tempDir, 'main.db');
const kbDir = path.join(tempDir, 'kb');

const DIM = 1024;
const CHUNK_TEXT = '刘公岛景区门票（含景点门票及往返船票）为122元/人次。';
const CHUNK_ID = 'lgd-mock#001';

const mockState = {
	embeddingMode: 'ok',
	chatMode: 'ok',
	embeddingCalls: 0,
	chatCalls: 0,
	chatContent: JSON.stringify({
		claims: [
			{
				text: '刘公岛景区门票为122元/人次',
				chunkId: CHUNK_ID,
				quote: CHUNK_TEXT,
			},
		],
	}),
};

let mockServer;
let mainServer;

function buildIndexFile() {
	const vector = new Array(DIM).fill(0);
	vector[0] = 1;
	const payload = {
		version: 1,
		embeddingModel: 'mock-embed',
		dim: DIM,
		builtAt: '2026-12-30T00:00:00.000Z',
		chunks: [
			{
				chunkId: CHUNK_ID,
				sourceId: 'lgd-mock',
				title: '刘公岛景区相关票价信息',
				publisher: '测试发布单位',
				headingPath: '刘公岛景区 > 票价',
				url: 'https://example.test/lgd-ticket',
				published_at: null,
				fetched_at: '2026-12-30',
				scope: ['刘公岛'],
				active: true,
				text: CHUNK_TEXT,
				vector,
			},
		],
	};
	mkdirSync(path.join(kbDir, 'index'), { recursive: true });
	writeFileSync(path.join(kbDir, 'index', 'index.json'), JSON.stringify(payload));
}

async function startMockServer() {
	mockServer = http.createServer((req, res) => {
		let raw = '';
		req.on('data', (chunk) => {
			raw += chunk;
		});
		req.on('end', () => {
			if (req.method === 'POST' && req.url === '/embeddings') {
				mockState.embeddingCalls += 1;
				if (mockState.embeddingMode === 'error') {
					res.writeHead(500, { 'Content-Type': 'application/json' });
					res.end(JSON.stringify({ error: 'mock embedding failure' }));
					return;
				}
				const body = JSON.parse(raw || '{}');
				const inputs = Array.isArray(body.input) ? body.input : [body.input];
				const data = inputs.map((_, index) => {
					const embedding = new Array(DIM).fill(0);
					embedding[0] = 1;
					return { index, embedding };
				});
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ data }));
				return;
			}
			if (req.method === 'POST' && req.url === '/chat/completions') {
				mockState.chatCalls += 1;
				if (mockState.chatMode === 'error') {
					res.writeHead(500, { 'Content-Type': 'application/json' });
					res.end(JSON.stringify({ error: 'mock chat failure' }));
					return;
				}
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(
					JSON.stringify({
						choices: [{ message: { content: mockState.chatContent } }],
					}),
				);
				return;
			}
			res.writeHead(404, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ error: 'not found' }));
		});
	});
	await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
	return mockServer.address().port;
}

async function waitForHealth(baseUrl, timeoutMs = 30000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const res = await fetch(`${baseUrl}/api/health`);
			if (res.ok) return;
		} catch {
			// server not ready yet
		}
		await new Promise((r) => setTimeout(r, 300));
	}
	throw new Error(`astro dev server did not become ready: ${baseUrl}`);
}

function startAstroDev(port, env) {
	const proc = spawn(
		process.execPath,
		[
			path.join(projectRoot, 'node_modules', 'astro', 'bin', 'astro.mjs'),
			'dev',
			'--port',
			String(port),
			'--host',
			'127.0.0.1',
		],
		{
			cwd: projectRoot,
			env: { ...process.env, ...env },
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	proc.stderrTail = '';
	proc.stderr?.on('data', (chunk) => {
		proc.stderrTail = `${proc.stderrTail}${chunk.toString()}`.slice(-2000);
	});
	proc.stdoutTail = '';
	proc.stdout?.on('data', (chunk) => {
		proc.stdoutTail = `${proc.stdoutTail}${chunk.toString()}`.slice(-2000);
	});
	return proc;
}

async function stopProcess(proc) {
	if (!proc || proc.exitCode !== null) return;
	const exited = new Promise((resolve) => proc.once('exit', resolve));
	proc.kill();
	await exited;
}

before(async () => {
	buildIndexFile();
	const mockPort = await startMockServer();
	const mockBaseUrl = `http://127.0.0.1:${mockPort}`;
	mainServer = startAstroDev(mainPort, {
		ROAMDAY_DB_PATH: mainDbPath,
		KB_DIR: kbDir,
		SILICONFLOW_API_KEY: 'mock-siliconflow-key',
		SILICONFLOW_BASE_URL: mockBaseUrl,
		EMBEDDING_MODEL: 'mock-embed',
		DEEPSEEK_API_KEY: 'mock-deepseek-key',
		DEEPSEEK_BASE_URL: mockBaseUrl,
		DEEPSEEK_MODEL: 'mock-chat',
		KB_TOP_K: '4',
		KB_MIN_SCORE: '0.45',
	});
	await waitForHealth(mainBaseUrl).catch((error) => {
		throw new Error(`${error.message}\nstdout: ${mainServer.stdoutTail}\nstderr: ${mainServer.stderrTail}`);
	});
});

after(async () => {
	await stopProcess(mainServer);
	if (mockServer) {
		await new Promise((resolve) => mockServer.close(resolve));
	}
	try {
		rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	} catch {
		// Windows may keep the sqlite file locked briefly after process exit
	}
});

async function api(baseUrl, method, url, body) {
	const res = await fetch(`${baseUrl}${url}`, {
		method,
		headers: body ? { 'Content-Type': 'application/json' } : undefined,
		body: body ? JSON.stringify(body) : undefined,
	});
	const json = await res.json();
	return { status: res.status, json };
}

async function createTrip(overrides = {}) {
	const res = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '离线测试行程',
		start_date: '2026-12-30',
		end_date: '2027-01-02',
		budget_cents: 100000,
		...overrides,
	});
	return res;
}

async function createItem(tripId, overrides = {}) {
	const res = await api(mainBaseUrl, 'POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-31',
		title: '离线测试行程项',
		...overrides,
	});
	return res;
}

test('行程必填字段、日期与金额校验', async () => {
	const missingTitle = await api(mainBaseUrl, 'POST', '/api/trips', {
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: 0,
	});
	assert.equal(missingTitle.status, 400);

	const missingDate = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '缺日期',
		end_date: '2026-12-31',
		budget_cents: 0,
	});
	assert.equal(missingDate.status, 400);

	const badDate = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '非法日期',
		start_date: '2026-02-30',
		end_date: '2026-03-01',
		budget_cents: 0,
	});
	assert.equal(badDate.status, 400);

	const reversed = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '日期倒置',
		start_date: '2027-01-02',
		end_date: '2026-12-30',
		budget_cents: 0,
	});
	assert.equal(reversed.status, 400);

	const negativeBudget = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '负预算',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: -1,
	});
	assert.equal(negativeBudget.status, 400);

	const decimalBudget = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '小数预算',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: 12.5,
	});
	assert.equal(decimalBudget.status, 400);

	const missingBudget = await api(mainBaseUrl, 'POST', '/api/trips', {
		title: '缺预算',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
	});
	assert.equal(missingBudget.status, 400);
});

test('行程项日期越界、时间倒置、费用为负均被拒绝', async () => {
	const trip = await createTrip();
	assert.equal(trip.status, 201);
	const tripId = trip.json.data.trip.id;

	const beforeStart = await createItem(tripId, { day_date: '2026-12-29' });
	assert.equal(beforeStart.status, 400);
	assert.equal(beforeStart.json.error.field, 'day_date');

	const afterEnd = await createItem(tripId, { day_date: '2027-01-03' });
	assert.equal(afterEnd.status, 400);
	assert.equal(afterEnd.json.error.field, 'day_date');

	const reversedTime = await createItem(tripId, {
		start_time: '18:00',
		end_time: '09:00',
	});
	assert.equal(reversedTime.status, 400);
	assert.equal(reversedTime.json.error.field, 'end_time');

	const negativeCost = await createItem(tripId, { cost_cents: -1 });
	assert.equal(negativeCost.status, 400);
	assert.equal(negativeCost.json.error.field, 'cost_cents');

	const valid = await createItem(tripId, { cost_cents: 0 });
	assert.equal(valid.status, 201);

	const detail = await api(mainBaseUrl, 'GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 200);
	assert.equal(detail.json.data.trip.items.length, 1);
});

test('缩短行程日期被拒绝时保留原日期和全部行程项', async () => {
	const trip = await createTrip();
	assert.equal(trip.status, 201);
	const tripId = trip.json.data.trip.id;

	const first = await createItem(tripId, { day_date: '2026-12-30', title: '首日项目' });
	assert.equal(first.status, 201);
	const last = await createItem(tripId, { day_date: '2027-01-02', title: '末日项目' });
	assert.equal(last.status, 201);

	const shrinkEnd = await api(mainBaseUrl, 'PATCH', `/api/trips/${tripId}`, {
		end_date: '2027-01-01',
	});
	assert.equal(shrinkEnd.status, 409);
	assert.equal(shrinkEnd.json.error.affectedCount, 1);

	const shrinkStart = await api(mainBaseUrl, 'PATCH', `/api/trips/${tripId}`, {
		start_date: '2026-12-31',
	});
	assert.equal(shrinkStart.status, 409);
	assert.equal(shrinkStart.json.error.affectedCount, 1);

	const detail = await api(mainBaseUrl, 'GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 200);
	assert.equal(detail.json.data.trip.start_date, '2026-12-30');
	assert.equal(detail.json.data.trip.end_date, '2027-01-02');
	assert.equal(detail.json.data.trip.items.length, 2);
	assert.deepEqual(
		detail.json.data.trip.items.map((item) => item.day_date),
		['2026-12-30', '2027-01-02'],
	);
});

test('删除行程级联删除全部行程项', async () => {
	const trip = await createTrip({ title: '级联删除测试' });
	assert.equal(trip.status, 201);
	const tripId = trip.json.data.trip.id;
	const item1 = await createItem(tripId, { day_date: '2026-12-30' });
	const item2 = await createItem(tripId, { day_date: '2026-12-31' });
	assert.equal(item1.status, 201);
	assert.equal(item2.status, 201);
	const itemId = item1.json.data.item.id;

	const deleted = await api(mainBaseUrl, 'DELETE', `/api/trips/${tripId}`);
	assert.equal(deleted.status, 200);
	assert.equal(deleted.json.data.deleted, true);
	assert.equal(deleted.json.data.deleted_items, 2);

	const detail = await api(mainBaseUrl, 'GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 404);

	const itemUpdate = await api(mainBaseUrl, 'PATCH', `/api/trips/${tripId}/items/${itemId}`, {
		title: '不应存在',
	});
	assert.equal(itemUpdate.status, 404);

	const itemDelete = await api(mainBaseUrl, 'DELETE', `/api/trips/${tripId}/items/${itemId}`);
	assert.equal(itemDelete.status, 404);
});

test('有候选且模型返回合法 claims 时返回 answered 与服务端出处', async () => {
	mockState.embeddingMode = 'ok';
	mockState.chatMode = 'ok';
	const trip = await createTrip({ title: '问答成功测试' });
	const tripId = trip.json.data.trip.id;
	const item = await createItem(tripId, { attraction_id: 'liugongdao' });
	assert.equal(item.status, 201);
	const itemId = item.json.data.item.id;

	const beforeEmbedding = mockState.embeddingCalls;
	const beforeChat = mockState.chatCalls;
	const res = await api(mainBaseUrl, 'POST', '/api/qa', {
		tripId,
		itemId,
		question: '刘公岛景区门票多少钱？',
	});
	assert.equal(res.status, 200);
	assert.equal(res.json.data.status, 'answered');
	assert.equal(res.json.data.claims.length, 1);
	const claim = res.json.data.claims[0];
	assert.equal(claim.text, '刘公岛景区门票为122元/人次');
	assert.equal(claim.chunkId, CHUNK_ID);
	assert.equal(claim.quote, CHUNK_TEXT);
	assert.ok(claim.citation.summary.includes('刘公岛景区相关票价信息'));
	assert.ok(claim.citation.summary.includes('测试发布单位'));
	assert.ok(claim.citation.summary.includes('刘公岛景区 > 票价'));
	assert.ok(claim.citation.summary.includes('https://example.test/lgd-ticket'));
	assert.ok(claim.citation.summary.includes('2026-12-30'));
	assert.equal(mockState.embeddingCalls, beforeEmbedding + 1);
	assert.equal(mockState.chatCalls, beforeChat + 1);
});

test('无候选时返回 no_evidence 且不调用生成模型', async () => {
	const trip = await createTrip({ title: '无候选测试' });
	const tripId = trip.json.data.trip.id;
	const item = await createItem(tripId, { attraction_id: 'chengshantou' });
	assert.equal(item.status, 201);
	const itemId = item.json.data.item.id;

	const beforeChat = mockState.chatCalls;
	const res = await api(mainBaseUrl, 'POST', '/api/qa', {
		tripId,
		itemId,
		question: '成山头门票多少钱？',
	});
	assert.equal(res.status, 200);
	assert.equal(res.json.data.status, 'no_evidence');
	assert.equal(mockState.chatCalls, beforeChat);
});

test('Embedding 或生成模型上游错误返回 503 unavailable', async () => {
	const trip = await createTrip({ title: '上游错误测试' });
	const tripId = trip.json.data.trip.id;
	const item = await createItem(tripId, { attraction_id: 'liugongdao' });
	assert.equal(item.status, 201);
	const itemId = item.json.data.item.id;

	mockState.embeddingMode = 'error';
	mockState.chatMode = 'ok';
	const embeddingError = await api(mainBaseUrl, 'POST', '/api/qa', {
		tripId,
		itemId,
		question: '刘公岛景区门票多少钱？',
	});
	assert.equal(embeddingError.status, 503);
	assert.equal(embeddingError.json.error.code, 'UNAVAILABLE');

	mockState.embeddingMode = 'ok';
	mockState.chatMode = 'error';
	const chatError = await api(mainBaseUrl, 'POST', '/api/qa', {
		tripId,
		itemId,
		question: '刘公岛景区门票多少钱？',
	});
	assert.equal(chatError.status, 503);
	assert.equal(chatError.json.error.code, 'UNAVAILABLE');

	mockState.embeddingMode = 'ok';
	mockState.chatMode = 'ok';
});

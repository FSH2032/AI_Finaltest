import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4394;
const baseUrl = `http://127.0.0.1:${port}`;
const tempDir = mkdtempSync(path.join(tmpdir(), 'roamday-missing-key-'));
const dbPath = path.join(tempDir, 'test.db');
const kbDir = path.join(tempDir, 'kb');

let server;

function buildIndexFile() {
	const vector = new Array(1024).fill(0);
	vector[0] = 1;
	const payload = {
		version: 1,
		embeddingModel: 'mock-embed',
		dim: 1024,
		builtAt: '2026-12-30T00:00:00.000Z',
		chunks: [
			{
				chunkId: 'mock#001',
				sourceId: 'mock',
				title: '模拟资料',
				publisher: '模拟发布单位',
				headingPath: '模拟章节',
				url: 'https://example.test/mock',
				published_at: null,
				fetched_at: '2026-12-30',
				scope: ['刘公岛'],
				active: true,
				text: '刘公岛景区门票为122元/人次。',
				vector,
			},
		],
	};
	mkdirSync(path.join(kbDir, 'index'), { recursive: true });
	writeFileSync(path.join(kbDir, 'index', 'index.json'), JSON.stringify(payload));
}

async function waitForHealth(timeoutMs = 30000) {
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
	throw new Error('astro dev server did not become ready');
}

before(async () => {
	buildIndexFile();
	server = spawn(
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
			env: {
				...process.env,
				ROAMDAY_DB_PATH: dbPath,
				KB_DIR: kbDir,
				SILICONFLOW_API_KEY: '',
				DEEPSEEK_API_KEY: '',
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	await waitForHealth();
});

after(async () => {
	if (server && server.exitCode === null) {
		const exited = new Promise((resolve) => server.once('exit', resolve));
		server.kill();
		await exited;
	}
	try {
		rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	} catch {
		// Windows may keep the sqlite file locked briefly after process exit
	}
});

async function api(method, url, body) {
	const res = await fetch(`${baseUrl}${url}`, {
		method,
		headers: body ? { 'Content-Type': 'application/json' } : undefined,
		body: body ? JSON.stringify(body) : undefined,
	});
	const json = await res.json();
	return { status: res.status, json };
}

test('缺少任一 Key 时问答返回 503 unavailable，但行程 CRUD 正常', async () => {
	const trip = await api('POST', '/api/trips', {
		title: '缺 Key 场景行程',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: 10000,
	});
	assert.equal(trip.status, 201);
	const tripId = trip.json.data.trip.id;

	const item = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-31',
		attraction_id: 'liugongdao',
		title: '缺 Key 场景行程项',
	});
	assert.equal(item.status, 201);
	const itemId = item.json.data.item.id;

	const qa = await api('POST', '/api/qa', {
		tripId,
		itemId,
		question: '刘公岛景区门票多少钱？',
	});
	assert.equal(qa.status, 503);
	assert.equal(qa.json.error.code, 'UNAVAILABLE');

	const updated = await api('PATCH', `/api/trips/${tripId}`, {
		title: '缺 Key 场景行程（已编辑）',
	});
	assert.equal(updated.status, 200);
});

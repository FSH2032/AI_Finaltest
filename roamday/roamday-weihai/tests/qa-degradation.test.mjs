import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4392;
const baseUrl = `http://127.0.0.1:${port}`;
const tempDir = mkdtempSync(path.join(tmpdir(), 'roamday-qa-test-'));
const dbPath = path.join(tempDir, 'test.db');
const emptyKbDir = path.join(tempDir, 'empty-kb');

let server;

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
	server = spawn(
		process.execPath,
		[path.join(projectRoot, 'node_modules', 'astro', 'bin', 'astro.mjs'), 'dev', '--port', String(port), '--host', '127.0.0.1'],
		{
			cwd: projectRoot,
			env: { ...process.env, ROAMDAY_DB_PATH: dbPath, KB_DIR: emptyKbDir },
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

test('索引缺失时问答返回 503，且行程 CRUD 与页面正常', async () => {
	const home = await fetch(`${baseUrl}/`);
	assert.equal(home.status, 200);
	const list = await fetch(`${baseUrl}/trips`);
	assert.equal(list.status, 200);

	const created = await api('POST', '/api/trips', {
		title: '降级隔离测试',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: 100000,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;

	const detailPage = await fetch(`${baseUrl}/trips/${tripId}`);
	assert.equal(detailPage.status, 200);

	const item = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-30',
		attraction_id: 'liugongdao',
		title: '刘公岛行程项',
	});
	assert.equal(item.status, 201);
	const itemId = item.json.data.id ?? item.json.data.item?.id;

	const qa = await api('POST', '/api/qa', {
		tripId,
		itemId,
		question: '刘公岛景区门票多少钱？',
	});
	assert.equal(qa.status, 503);
	assert.equal(qa.json.ok, false);
	assert.equal(qa.json.error.code, 'UNAVAILABLE');

	const patched = await api('PATCH', `/api/trips/${tripId}/items/${itemId}`, {
		title: '刘公岛行程项（已编辑）',
	});
	assert.equal(patched.status, 200);

	const patchedTrip = await api('PATCH', `/api/trips/${tripId}`, {
		title: '降级隔离测试（已编辑）',
	});
	assert.equal(patchedTrip.status, 200);

	const deletedItem = await api('DELETE', `/api/trips/${tripId}/items/${itemId}`);
	assert.equal(deletedItem.status, 200);

	const deletedTrip = await api('DELETE', `/api/trips/${tripId}`);
	assert.equal(deletedTrip.status, 200);
});

test('未关联景点的行程项问答返回 no_evidence 而非不可用', async () => {
	const created = await api('POST', '/api/trips', {
		title: '无景点问答测试',
		start_date: '2026-12-30',
		end_date: '2026-12-30',
		budget_cents: 0,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;
	const item = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-30',
		title: '无景点项目',
	});
	assert.equal(item.status, 201);
	const itemId = item.json.data.id ?? item.json.data.item?.id;

	const qa = await api('POST', '/api/qa', {
		tripId,
		itemId,
		question: '门票多少钱？',
	});
	assert.equal(qa.status, 200);
	assert.equal(qa.json.data.status, 'no_evidence');
});

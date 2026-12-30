import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 4391;
const baseUrl = `http://127.0.0.1:${port}`;
const tempDir = mkdtempSync(path.join(tmpdir(), 'roamday-test-'));
const dbPath = path.join(tempDir, 'test.db');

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
			env: { ...process.env, ROAMDAY_DB_PATH: dbPath },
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

test('缩短行程结束日期时，已有行程项越界则返回 409 且不改动任何数据', async () => {
	const created = await api('POST', '/api/trips', {
		title: '日期收窄测试',
		start_date: '2026-12-30',
		end_date: '2026-12-31',
		budget_cents: 100000,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;

	const item = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-31',
		title: '第二天项目',
	});
	assert.equal(item.status, 201);
	const itemId = item.json.data.id ?? item.json.data.item?.id;

	const patched = await api('PATCH', `/api/trips/${tripId}`, {
		end_date: '2026-12-30',
	});
	assert.equal(patched.status, 409);
	assert.equal(patched.json.ok, false);
	assert.equal(patched.json.error.affectedCount, 1);
	assert.match(patched.json.error.message, /1\s*个行程项/);

	const detail = await api('GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 200);
	assert.equal(detail.json.data.trip.start_date, '2026-12-30');
	assert.equal(detail.json.data.trip.end_date, '2026-12-31');
	const items = detail.json.data.trip.items;
	assert.equal(items.length, 1);
	assert.equal(items[0].id, itemId);
	assert.equal(items[0].day_date, '2026-12-31');
});

test('推迟行程开始日期时，首日行程项越界则返回 409 并保留原日期与全部行程项', async () => {
	const created = await api('POST', '/api/trips', {
		title: '开始日期收窄测试',
		start_date: '2026-12-30',
		end_date: '2027-01-02',
		budget_cents: 50000,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;

	const firstDay = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-30',
		title: '首日项目',
	});
	assert.equal(firstDay.status, 201);
	const firstItemId = firstDay.json.data.id ?? firstDay.json.data.item?.id;
	const lastDay = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2027-01-02',
		title: '末日项目',
	});
	assert.equal(lastDay.status, 201);
	const lastItemId = lastDay.json.data.id ?? lastDay.json.data.item?.id;

	const patched = await api('PATCH', `/api/trips/${tripId}`, {
		start_date: '2026-12-31',
	});
	assert.equal(patched.status, 409);
	assert.equal(patched.json.ok, false);
	assert.equal(patched.json.error.affectedCount, 1);
	assert.match(patched.json.error.message, /1\s*个行程项/);

	const detail = await api('GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 200);
	assert.equal(detail.json.data.trip.start_date, '2026-12-30');
	assert.equal(detail.json.data.trip.end_date, '2027-01-02');
	const items = detail.json.data.trip.items;
	assert.equal(items.length, 2);
	assert.deepEqual(
		items.map((item) => ({ id: item.id, day_date: item.day_date })),
		[
			{ id: firstItemId, day_date: '2026-12-30' },
			{ id: lastItemId, day_date: '2027-01-02' },
		],
	);
});

test('起止日期同时收缩时统计全部越界行程项并拒绝保存', async () => {
	const created = await api('POST', '/api/trips', {
		title: '双向收窄测试',
		start_date: '2026-12-30',
		end_date: '2027-01-03',
		budget_cents: 0,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;

	for (const day of ['2026-12-30', '2027-01-01', '2027-01-02', '2027-01-03']) {
		const item = await api('POST', `/api/trips/${tripId}/items`, {
			day_date: day,
			title: `${day} 项目`,
		});
		assert.equal(item.status, 201);
	}

	const patched = await api('PATCH', `/api/trips/${tripId}`, {
		start_date: '2026-12-31',
		end_date: '2027-01-01',
	});
	assert.equal(patched.status, 409);
	assert.equal(patched.json.ok, false);
	assert.equal(patched.json.error.affectedCount, 3);

	const detail = await api('GET', `/api/trips/${tripId}`);
	assert.equal(detail.status, 200);
	assert.equal(detail.json.data.trip.start_date, '2026-12-30');
	assert.equal(detail.json.data.trip.end_date, '2027-01-03');
	assert.equal(detail.json.data.trip.items.length, 4);
});

test('行程项全部在新日期范围内时允许更新边界日期', async () => {
	const created = await api('POST', '/api/trips', {
		title: '边界内更新测试',
		start_date: '2026-12-30',
		end_date: '2027-01-02',
		budget_cents: 0,
	});
	assert.equal(created.status, 201);
	const tripId = created.json.data.trip.id;

	const item = await api('POST', `/api/trips/${tripId}/items`, {
		day_date: '2026-12-31',
		title: '中间日项目',
	});
	assert.equal(item.status, 201);

	const patched = await api('PATCH', `/api/trips/${tripId}`, {
		start_date: '2026-12-31',
		end_date: '2026-12-31',
	});
	assert.equal(patched.status, 200);
	assert.equal(patched.json.data.trip.start_date, '2026-12-31');
	assert.equal(patched.json.data.trip.end_date, '2026-12-31');
	assert.equal(patched.json.data.trip.items.length, 1);
});

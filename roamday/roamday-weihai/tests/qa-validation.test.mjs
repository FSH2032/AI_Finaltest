import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateModelOutput } from '../src/lib/rag/qa-validation.ts';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const candidates = [
	{
		chunkId: 'lgd-ticket#001',
		text: '刘公岛景区门票（含景点门票及往返船票）为122元/人次（含景点门票91元和进出岛船票31元）。',
	},
	{
		chunkId: 'lgd-transport#001',
		text: '开放时间：7:30-17:30。\n请提前预约。',
	},
];

test('合法 JSON 通过并保留 quote 原文', () => {
	const raw = JSON.stringify({
		claims: [
			{
				text: '门票为122元/人次',
				chunkId: 'lgd-ticket#001',
				quote: '刘公岛景区门票（含景点门票及往返船票）为122元/人次（含景点门票91元和进出岛船票31元）。',
			},
		],
	});
	const result = validateModelOutput(raw, candidates);
	assert.equal(result.ok, true);
	assert.equal(result.claims.length, 1);
	assert.equal(result.claims[0].chunkId, 'lgd-ticket#001');
});

test('空 claims 合法，代表无依据', () => {
	const result = validateModelOutput('{"claims":[]}', candidates);
	assert.equal(result.ok, true);
	assert.equal(result.claims.length, 0);
});

test('拒绝顶层或条目多余字段', () => {
	const extraTop = validateModelOutput(
		JSON.stringify({ claims: [], title: '伪造标题' }),
		candidates,
	);
	assert.equal(extraTop.ok, false);
	const extraClaim = validateModelOutput(
		JSON.stringify({
			claims: [
				{ text: '门票122元', chunkId: 'lgd-ticket#001', quote: '122元/人次', url: 'https://fake' },
			],
		}),
		candidates,
	);
	assert.equal(extraClaim.ok, false);
});

test('claims 最多 10 条', () => {
	const claim = { text: '门票122元', chunkId: 'lgd-ticket#001', quote: '122元/人次' };
	const ten = validateModelOutput(JSON.stringify({ claims: Array(10).fill(claim) }), candidates);
	assert.equal(ten.ok, true);
	const eleven = validateModelOutput(JSON.stringify({ claims: Array(11).fill(claim) }), candidates);
	assert.equal(eleven.ok, false);
	assert.equal(eleven.reason, 'too_many_claims');
});

test('chunkId 必须属于本次候选', () => {
	const result = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元/人次',
					chunkId: 'other#001',
					quote: '为122元/人次',
				},
			],
		}),
		candidates,
	);
	assert.equal(result.ok, false);
	assert.equal(result.reason, 'chunk_not_candidate');
});

test('quote 去掉空白后必须是原文连续子串，改写/拼接/省略均失败', () => {
	const rewritten = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元/人次',
					chunkId: 'lgd-ticket#001',
					quote: '刘公岛景区门票为122元/人次',
				},
			],
		}),
		candidates,
	);
	assert.equal(rewritten.ok, false);
	assert.equal(rewritten.reason, 'quote_not_substring');

	const omitted = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元/人次',
					chunkId: 'lgd-ticket#001',
					quote: '刘公岛景区门票……为122元/人次',
				},
			],
		}),
		candidates,
	);
	assert.equal(omitted.ok, false);

	const concatenated = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元/人次',
					chunkId: 'lgd-ticket#001',
					quote: '为122元/人次。开放时间：7:30',
				},
			],
		}),
		candidates,
	);
	assert.equal(concatenated.ok, false);

	const whitespaceDifferent = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '请提前预约',
					chunkId: 'lgd-transport#001',
					quote: '开放时间：7:30-17:30。 请提前预约。',
				},
			],
		}),
		candidates,
	);
	assert.equal(whitespaceDifferent.ok, true);
});

test('claim 中阿拉伯数字必须全部出现在同一条 quote 中', () => {
	const bad = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元，优惠价91元',
					chunkId: 'lgd-ticket#001',
					quote: '刘公岛景区门票（含景点门票及往返船票）为122元/人次',
				},
			],
		}),
		candidates,
	);
	assert.equal(bad.ok, false);
	assert.equal(bad.reason, 'numbers_not_in_quote');

	const good = validateModelOutput(
		JSON.stringify({
			claims: [
				{
					text: '门票为122元，优惠价91元',
					chunkId: 'lgd-ticket#001',
					quote: '为122元/人次（含景点门票91元',
				},
			],
		}),
		candidates,
	);
	assert.equal(good.ok, true);
});

test('非 JSON 或结构非法返回失败', () => {
	assert.equal(validateModelOutput('```json\n{"claims":[]}\n```', candidates).ok, false);
	assert.equal(validateModelOutput('{"claims":{}}', candidates).ok, false);
	assert.equal(
		validateModelOutput(
			JSON.stringify({ claims: [{ text: '结论', chunkId: 'lgd-ticket#001' }] }),
			candidates,
		).ok,
		false,
	);
});

test('运行时代码 A-04 提示词包含关键约束并与文档一致', () => {
	const source = readFileSync(path.join(projectRoot, 'src/lib/rag/prompt.ts'), 'utf8');
	assert.match(source, /只依据服务端提供的本次候选/);
	assert.match(source, /逐字连续的原文/);
	assert.match(source, /原样出现/);
	assert.match(source, /返回空 claims/);
	assert.match(source, /只输出合法 JSON/);

	const docs = readFileSync(path.resolve(projectRoot, '..', '..', 'docs', '智能体设计.md'), 'utf8');
	const promptMatch = /export const A04_SYSTEM_PROMPT = `([\s\S]*?)`;/.exec(source);
	assert.ok(promptMatch, '未找到 A04_SYSTEM_PROMPT');
	const runtimePrompt = promptMatch[1].trim();
	assert.ok(docs.includes(runtimePrompt), '运行时代码提示词与 docs/智能体设计.md 的 A-04 完整系统提示词不一致');
});

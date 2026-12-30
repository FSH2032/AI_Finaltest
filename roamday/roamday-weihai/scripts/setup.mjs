import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_NODE = [22, 23, 4];

function parseEnvFile(filePath) {
	const values = {};
	if (!existsSync(filePath)) return values;
	for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const eq = line.indexOf('=');
		if (eq <= 0) continue;
		const key = line.slice(0, eq).trim();
		let value = line.slice(eq + 1).trim();
		if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
			value = value.slice(1, -1);
		}
		values[key] = value;
	}
	return values;
}

function resolveKnowledgeDir() {
	const candidates = [
		path.resolve(APP_DIR, 'knowledge'),
		path.resolve(APP_DIR, '..', 'knowledge'),
		path.resolve(APP_DIR, '..', '..', 'knowledge'),
	];
	for (const dir of candidates) {
		if (existsSync(path.join(dir, 'sources.json'))) return dir;
	}
	return null;
}

function checkNodeVersion() {
	const current = process.versions.node.split('.').map(Number);
	const ok = current[0] > MIN_NODE[0] ||
		(current[0] === MIN_NODE[0] && (current[1] > MIN_NODE[1] ||
			(current[1] === MIN_NODE[1] && current[2] >= MIN_NODE[2])));
	return { ok, version: process.versions.node, required: MIN_NODE.join('.') };
}

function main() {
	const errors = [];
	const warnings = [];

	console.log('== 漫游日记（威海）初始化检查 ==');

	const node = checkNodeVersion();
	if (node.ok) {
		console.log(`[OK] Node.js v${node.version}（要求 >= ${node.required}）`);
	} else {
		errors.push(`Node.js v${node.version} 低于要求 >= ${node.required}`);
		console.log(`[FAIL] Node.js v${node.version} 低于要求 >= ${node.required}`);
	}

	const envExample = path.join(APP_DIR, '.env.example');
	const envFile = path.join(APP_DIR, '.env');
	if (!existsSync(envExample)) {
		errors.push('缺少 .env.example');
		console.log('[FAIL] 缺少 .env.example');
	} else if (!existsSync(envFile)) {
		copyFileSync(envExample, envFile);
		console.log('[OK] 已根据 .env.example 生成 .env（未覆盖任何已有配置）');
	} else {
		console.log('[OK] .env 已存在，保持不变');
	}

	if (existsSync(envFile)) {
		const fromFile = parseEnvFile(envFile);
		const siliconflowKey = (process.env.SILICONFLOW_API_KEY ?? fromFile.SILICONFLOW_API_KEY ?? '').trim();
		const deepseekKey = (process.env.DEEPSEEK_API_KEY ?? fromFile.DEEPSEEK_API_KEY ?? '').trim();
		if (siliconflowKey && deepseekKey) {
			console.log('[OK] 问答服务 Key 已配置（不显示密钥内容）');
		} else {
			warnings.push('未填写完整问答 Key：行程 CRUD 可正常使用，政策问答将按设计显示“服务不可用”并降级');
			const missing = [];
			if (!siliconflowKey) missing.push('SILICONFLOW_API_KEY');
			if (!deepseekKey) missing.push('DEEPSEEK_API_KEY');
			console.log(`[WARN] 未填写：${missing.join('、')}（请在 .env 中补充后重启服务）`);
		}
	}

	const knowledgeDir = resolveKnowledgeDir();
	if (!knowledgeDir) {
		errors.push('未找到 knowledge/sources.json（知识库语料缺失）');
		console.log('[FAIL] 未找到 knowledge/sources.json');
	} else {
		const sourcesPath = path.join(knowledgeDir, 'sources.json');
		const indexPath = path.join(knowledgeDir, 'index', 'index.json');
		let activeCount = 0;
		try {
			const sources = JSON.parse(readFileSync(sourcesPath, 'utf8'));
			activeCount = Array.isArray(sources)
				? sources.filter((entry) => entry && typeof entry === 'object' && entry.active === true).length
				: 0;
		} catch {
			errors.push('knowledge/sources.json 不是合法 JSON');
			console.log('[FAIL] knowledge/sources.json 不是合法 JSON');
		}
		if (activeCount === 0) {
			errors.push('知识库 active 来源数为 0');
			console.log('[FAIL] 知识库 active 来源数为 0');
		} else {
			console.log(`[OK] 语料清单有效：active 来源数 ${activeCount}`);
		}

		if (!existsSync(indexPath)) {
			warnings.push('向量索引缺失：需配置 SILICONFLOW_API_KEY 后执行 pnpm.cmd kb:ingest');
			console.log('[WARN] 未找到 knowledge/index/index.json（问答将降级为服务不可用）');
		} else {
			try {
				const index = JSON.parse(readFileSync(indexPath, 'utf8'));
				const chunks = Array.isArray(index.chunks) ? index.chunks.length : 0;
				const dim = typeof index.dim === 'number' ? index.dim : 0;
				if (chunks > 0 && dim > 0 && typeof index.embeddingModel === 'string' && index.embeddingModel) {
					console.log(`[OK] 向量索引有效：${chunks} 个切片，模型 ${index.embeddingModel}，维度 ${dim}`);
				} else {
					errors.push('knowledge/index/index.json 结构不完整');
					console.log('[FAIL] knowledge/index/index.json 结构不完整');
				}
			} catch {
				errors.push('knowledge/index/index.json 不是合法 JSON');
				console.log('[FAIL] knowledge/index/index.json 不是合法 JSON');
			}
		}
	}

	const testsDir = path.join(APP_DIR, 'tests');
	const testFiles = existsSync(testsDir)
		? readdirSync(testsDir).filter((name) => name.endsWith('.test.mjs')).length
		: 0;
	if (testFiles > 0) {
		console.log(`[OK] 自动化测试文件：${testFiles} 个`);
	} else {
		warnings.push('未找到 tests/*.test.mjs，pnpm.cmd test 将运行 0 条测试');
		console.log('[WARN] 未找到 tests/*.test.mjs');
	}

	console.log('\n== 结果 ==');
	if (errors.length > 0) {
		for (const message of errors) console.log(`[ERROR] ${message}`);
		console.log('初始化检查未通过，请先修复上述错误。');
		process.exitCode = 1;
		return;
	}
	if (warnings.length > 0) {
		for (const message of warnings) console.log(`[提示] ${message}`);
		console.log('基础环境可用（含降级能力）。');
	} else {
		console.log('基础环境与问答配置完整，可直接启动。');
	}
	console.log('\n后续命令（在 roamday/roamday-weihai/ 下执行）：');
	console.log('  启动开发服务：pnpm.cmd dev   # http://localhost:4321');
	console.log('  运行自动化测试：pnpm.cmd test');
	console.log('  生产构建：pnpm.cmd build');
	console.log('  核对数据库：pnpm.cmd db:check');
	console.log('  重建知识库索引（需 Key）：pnpm.cmd kb:ingest');
}

main();

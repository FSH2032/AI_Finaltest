import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const EXPECTED_DIM = 1024;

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

function fail(message: string): never {
	console.error(`[kb:check] ${message}`);
	process.exit(1);
}

function main(): void {
	loadEnvFile();
	const knowledgeDir = resolveKnowledgeDir();
	const sourcesPath = path.join(knowledgeDir, 'sources.json');
	const indexPath = path.join(knowledgeDir, 'index', 'index.json');

	const apiKey = process.env.SILICONFLOW_API_KEY?.trim() ?? '';
	if (!apiKey) fail('缺少 SILICONFLOW_API_KEY');

	if (!existsSync(sourcesPath)) fail(`找不到来源清单：${sourcesPath}`);
	let sources: unknown;
	try {
		sources = JSON.parse(readFileSync(sourcesPath, 'utf8'));
	} catch {
		fail('来源清单不是合法 JSON');
	}
	if (!Array.isArray(sources)) fail('sources.json 顶层必须为数组');
	const activeSourceCount = sources.filter(
		(entry) => typeof entry === 'object' && entry !== null && (entry as { active?: unknown }).active === true,
	).length;
	if (activeSourceCount === 0) fail('active 来源数为 0（空语料）');

	if (!existsSync(indexPath)) fail(`索引文件不存在：${indexPath}`);
	let index: unknown;
	try {
		index = JSON.parse(readFileSync(indexPath, 'utf8'));
	} catch {
		fail('索引文件不是合法 JSON');
	}
	if (typeof index !== 'object' || index === null) fail('索引结构非法');
	const record = index as Record<string, unknown>;
	const chunks = record.chunks;
	if (!Array.isArray(chunks) || chunks.length === 0) fail('索引切片数为 0（空语料）');

	const model = typeof record.embeddingModel === 'string' ? record.embeddingModel : '';
	if (!model) fail('索引缺少模型名');
	const dim = record.dim;
	if (typeof dim !== 'number' || !Number.isInteger(dim)) fail('索引缺少合法向量维度');
	if (dim !== EXPECTED_DIM) fail(`索引维度 ${dim} 与期望 ${EXPECTED_DIM} 不一致`);

	for (let i = 0; i < chunks.length; i += 1) {
		const chunk = chunks[i] as { vector?: unknown; chunkId?: unknown };
		if (!Array.isArray(chunk?.vector) || chunk.vector.length !== dim) {
			fail(`第 ${i + 1} 条切片向量维度与索引声明 ${dim} 不一致`);
		}
		for (const value of chunk.vector) {
			if (typeof value !== 'number' || !Number.isFinite(value)) {
				fail(`第 ${i + 1} 条切片向量含非法数值`);
			}
		}
	}

	console.log(`索引文件：${indexPath}`);
	console.log(`active 来源数：${activeSourceCount}`);
	console.log(`切片数：${chunks.length}`);
	console.log(`模型：${model}`);
	console.log(`向量维度：${dim}`);
}

try {
	main();
} catch (error) {
	const message = error instanceof Error ? error.message : '未知错误';
	fail(message);
}

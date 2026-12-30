import { existsSync } from 'node:fs';
import path from 'node:path';

let envLoaded = false;

function loadEnvOnce(): void {
	if (envLoaded) return;
	envLoaded = true;
	const envPath = path.resolve(process.cwd(), '.env');
	if (!existsSync(envPath)) return;
	try {
		process.loadEnvFile(envPath);
	} catch {
		// 仅使用进程环境变量
	}
}

export interface RagConfig {
	siliconflowKey: string;
	siliconflowBaseUrl: string;
	embeddingModel: string;
	deepseekKey: string;
	deepseekBaseUrl: string;
	deepseekModel: string;
	topK: number;
	minScore: number;
}

function stripTrailingSlash(url: string): string {
	return url.replace(/\/+$/, '');
}

function clampNumber(raw: string | undefined, fallback: number, min: number, max: number, integer: boolean): number {
	if (raw === undefined || raw.trim() === '') return fallback;
	const value = Number(raw);
	if (!Number.isFinite(value)) return fallback;
	const clamped = Math.min(max, Math.max(min, value));
	return integer ? Math.floor(clamped) : clamped;
}

export function getRagConfig(): RagConfig {
	loadEnvOnce();
	return {
		siliconflowKey: process.env.SILICONFLOW_API_KEY?.trim() ?? '',
		siliconflowBaseUrl: stripTrailingSlash(
			process.env.SILICONFLOW_BASE_URL?.trim() || 'https://api.siliconflow.cn/v1',
		),
		embeddingModel: process.env.EMBEDDING_MODEL?.trim() || 'BAAI/bge-m3',
		deepseekKey: process.env.DEEPSEEK_API_KEY?.trim() ?? '',
		deepseekBaseUrl: stripTrailingSlash(
			process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com',
		),
		deepseekModel: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
		topK: clampNumber(process.env.KB_TOP_K, 4, 1, 10, true),
		minScore: clampNumber(process.env.KB_MIN_SCORE, 0.45, 0, 1, false),
	};
}

export function resolveKnowledgeDir(): string {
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

export function resolveIndexPath(): string {
	return path.join(resolveKnowledgeDir(), 'index', 'index.json');
}

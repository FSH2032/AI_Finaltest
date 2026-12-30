import type { RagConfig } from './config';

const LLM_TIMEOUT_MS = 15_000;

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export async function chatJson(messages: ChatMessage[], config: RagConfig): Promise<string> {
	if (!config.deepseekKey) {
		throw new Error('missing deepseek key');
	}
	let response: Response;
	try {
		response = await fetch(`${config.deepseekBaseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${config.deepseekKey}`,
			},
			body: JSON.stringify({
				model: config.deepseekModel,
				messages,
				temperature: 0,
				top_p: 1,
				max_tokens: 1200,
				stream: false,
				response_format: { type: 'json_object' },
			}),
			signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
		});
	} catch (error) {
		const reason = error instanceof Error ? error.name : 'unknown';
		throw new Error(`llm request failed: ${reason}`);
	}
	if (!response.ok) {
		throw new Error(`llm upstream status ${response.status}`);
	}
	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		throw new Error('llm upstream invalid json');
	}
	const content = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]
		?.message?.content;
	if (typeof content !== 'string' || !content.trim()) {
		throw new Error('llm upstream empty content');
	}
	return content;
}

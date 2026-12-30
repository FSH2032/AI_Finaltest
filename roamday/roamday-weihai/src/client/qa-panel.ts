interface QaCitation {
	title: string;
	publisher: string;
	headingPath: string;
	url: string;
	fetchedAt: string;
	publishedAt: string | null;
	summary: string;
}

interface QaClaim {
	text: string;
	chunkId: string;
	quote: string;
	citation?: QaCitation;
}

const CLIENT_TIMEOUT_MS = 35_000;

let activePanel: HTMLElement | null = null;
let activeController: AbortController | null = null;
let requestSeq = 0;

function qs<T extends HTMLElement>(root: ParentNode, selector: string): T | null {
	return root.querySelector<T>(selector);
}

function setPanelState(panel: HTMLElement, state: string): void {
	if (state) {
		panel.dataset.qaState = state;
	} else {
		delete panel.dataset.qaState;
	}
}

function setStatus(panel: HTMLElement, text: string): void {
	const status = qs<HTMLElement>(panel, '[data-qa-status]');
	if (!status) return;
	status.textContent = text;
	status.hidden = text === '';
}

function clearResult(panel: HTMLElement): void {
	const result = qs<HTMLElement>(panel, '[data-qa-result]');
	if (result) result.replaceChildren();
}

function clearPanelState(panel: HTMLElement): void {
	setStatus(panel, '');
	setPanelState(panel, '');
	clearResult(panel);
}

function setBusy(panel: HTMLElement, busy: boolean): void {
	const submit = qs<HTMLButtonElement>(panel, '[data-qa-submit]');
	const input = qs<HTMLTextAreaElement>(panel, 'textarea[name="question"]');
	if (submit) {
		submit.disabled = busy;
		submit.textContent = busy ? '检索中…' : '提交问题';
	}
	if (input) input.disabled = busy;
}

function selectPanel(panel: HTMLElement): void {
	if (activePanel === panel && !panel.hidden) {
		panel.hidden = true;
		activePanel = null;
		return;
	}
	if (activeController) {
		activeController.abort();
		activeController = null;
	}
	requestSeq += 1;

	document.querySelectorAll<HTMLElement>('[data-qa-panel]').forEach((other) => {
		other.hidden = true;
		clearPanelState(other);
		setBusy(other, false);
	});

	panel.hidden = false;
	activePanel = panel;
	clearPanelState(panel);
	panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	const input = qs<HTMLTextAreaElement>(panel, 'textarea[name="question"]');
	input?.focus();
}

function appendCitation(container: HTMLElement, claim: QaClaim): void {
	const citation = document.createElement('div');
	citation.className = 'qa-citation';

	const citationData = claim.citation;
	if (!citationData) {
		const missing = document.createElement('span');
		missing.className = 'qa-citation-meta';
		missing.textContent = '出处不可用';
		citation.appendChild(missing);
		container.appendChild(citation);
		return;
	}

	const meta = document.createElement('div');
	meta.className = 'qa-citation-meta';
	meta.textContent = citationData.summary;
	citation.appendChild(meta);

	const quote = document.createElement('blockquote');
	quote.className = 'qa-quote';
	quote.textContent = claim.quote;
	citation.appendChild(quote);

	container.appendChild(citation);
}

function renderAnswer(panel: HTMLElement, claims: QaClaim[]): void {
	const result = qs<HTMLElement>(panel, '[data-qa-result]');
	if (!result) return;
	result.replaceChildren();
	setPanelState(panel, 'answered');
	for (const claim of claims) {
		const item = document.createElement('div');
		item.className = 'qa-claim';
		const text = document.createElement('p');
		text.className = 'qa-claim-text';
		text.textContent = claim.text;
		item.appendChild(text);
		appendCitation(item, claim);
		result.appendChild(item);
	}
}

function renderNoEvidence(panel: HTMLElement): void {
	const result = qs<HTMLElement>(panel, '[data-qa-result]');
	if (!result) return;
	result.replaceChildren();
	setPanelState(panel, 'no_evidence');
	const notice = document.createElement('div');
	notice.className = 'qa-notice qa-notice-no-evidence';
	notice.dataset.qaState = 'no_evidence';
	const title = document.createElement('p');
	title.className = 'qa-notice-title';
	title.textContent = '无依据拒答';
	const body = document.createElement('p');
	body.textContent = '知识库没有足够依据回答这个问题。现有已核验资料中没有足够依据，请换个问法，或前往景区官方渠道 / 官方最新公告核实。';
	notice.appendChild(title);
	notice.appendChild(body);
	result.appendChild(notice);
}

function renderInputError(panel: HTMLElement, message: string): void {
	const result = qs<HTMLElement>(panel, '[data-qa-result]');
	if (!result) return;
	result.replaceChildren();
	setPanelState(panel, 'input_error');
	const notice = document.createElement('div');
	notice.className = 'qa-notice qa-notice-input';
	notice.dataset.qaState = 'input_error';
	notice.textContent = message;
	result.appendChild(notice);
}

function renderUnavailable(panel: HTMLElement, question: string): void {
	const result = qs<HTMLElement>(panel, '[data-qa-result]');
	if (!result) return;
	result.replaceChildren();
	setPanelState(panel, 'unavailable');
	const notice = document.createElement('div');
	notice.className = 'qa-notice qa-notice-unavailable';
	notice.dataset.qaState = 'unavailable';
	const title = document.createElement('p');
	title.className = 'qa-notice-title';
	title.textContent = '服务不可用';
	const body = document.createElement('p');
	body.textContent = '政策问答暂时不可用，请稍后重试。行程仍然可以正常查看、编辑和删除。';
	notice.appendChild(title);
	notice.appendChild(body);
	const retry = document.createElement('button');
	retry.type = 'button';
	retry.className = 'btn btn-secondary btn-sm qa-retry';
	retry.dataset.qaRetry = '1';
	retry.textContent = '重试';
	retry.addEventListener('click', () => {
		const form = qs<HTMLFormElement>(panel, '[data-qa-form]');
		const textarea = form ? qs<HTMLTextAreaElement>(form, 'textarea[name="question"]') : null;
		if (!form || !textarea) return;
		textarea.value = question;
		void submitQuestion(form);
	});
	notice.appendChild(retry);
	result.appendChild(notice);
}

async function submitQuestion(form: HTMLFormElement): Promise<void> {
	const panel = form.closest<HTMLElement>('[data-qa-panel]');
	if (!panel) return;
	const textarea = qs<HTMLTextAreaElement>(form, 'textarea[name="question"]');
	if (!textarea) return;
	const question = textarea.value.trim();
	const length = [...question].length;
	if (length < 1) {
		renderInputError(panel, '请输入问题。');
		return;
	}
	if (length > 300) {
		renderInputError(panel, '问题不能超过 300 个字。');
		return;
	}
	const tripId = Number(panel.dataset.tripId ?? '0');
	const itemId = Number(panel.dataset.itemId ?? '0');
	if (!tripId || !itemId) return;

	if (activeController) activeController.abort();
	const controller = new AbortController();
	activeController = controller;
	const seq = ++requestSeq;
	const timeout = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

	setBusy(panel, true);
	setPanelState(panel, 'searching');
	setStatus(panel, '检索中…');
	clearResult(panel);

	try {
		const response = await fetch('/api/qa', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ tripId, itemId, question }),
			signal: controller.signal,
		});
		let payload: any = null;
		try {
			payload = await response.json();
		} catch {
			payload = null;
		}
		if (seq !== requestSeq) return;
		if (!response.ok || !payload?.ok) {
			renderUnavailable(panel, question);
			return;
		}
		const data = payload.data;
		if (data?.status === 'no_evidence') {
			renderNoEvidence(panel);
			return;
		}
		if (data?.status === 'answered' && Array.isArray(data.claims) && data.claims.length > 0) {
			renderAnswer(panel, data.claims as QaClaim[]);
			return;
		}
		renderUnavailable(panel, question);
	} catch {
		if (seq !== requestSeq) return;
		renderUnavailable(panel, question);
	} finally {
		window.clearTimeout(timeout);
		if (seq === requestSeq) {
			setBusy(panel, false);
			setStatus(panel, '');
			if (activeController === controller) activeController = null;
		}
	}
}

if (typeof document !== 'undefined') {
	document.addEventListener('click', (event) => {
		const target = event.target as HTMLElement | null;
		const button = target?.closest<HTMLButtonElement>('[data-action="qa-toggle"]');
		if (button) {
			const itemId = button.dataset.itemId;
			if (!itemId) return;
			const panel = document.querySelector<HTMLElement>(`[data-qa-panel="${itemId}"]`);
			if (panel) selectPanel(panel);
			return;
		}
		if (!activePanel || activePanel.hidden) return;
		const row = target?.closest<HTMLElement>('.item-row');
		if (!row || target?.closest('[data-qa-panel]')) return;
		if (row.dataset.itemId === activePanel.dataset.itemId) return;
		if (activeController) {
			activeController.abort();
			activeController = null;
		}
		requestSeq += 1;
		activePanel.hidden = true;
		clearPanelState(activePanel);
		setBusy(activePanel, false);
		activePanel = null;
	});

	document.addEventListener('submit', (event) => {
		const form = event.target as HTMLFormElement | null;
		if (!form || !form.matches('[data-qa-form]')) return;
		event.preventDefault();
		void submitQuestion(form);
	});
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatCents(cents: number): string {
	const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
	const sign = safe < 0 ? '-' : '';
	const abs = Math.abs(safe);
	const yuan = Math.floor(abs / 100);
	const fen = abs % 100;
	const yuanText = yuan.toLocaleString('en-US');
	return `${sign}¥${yuanText}.${String(fen).padStart(2, '0')}`;
}

/**
 * 将用户输入的“元”字符串精确转换为整数分。
 * 只接受非负数，最多两位小数；非法输入返回 null。
 */
export function yuanToCents(raw: string): number | null {
	const text = raw.trim();
	if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
	const [intPart, decPart = ''] = text.split('.');
	const fen = Number((decPart + '00').slice(0, 2));
	const cents = Number(intPart) * 100 + fen;
	if (!Number.isSafeInteger(cents)) return null;
	return cents;
}

export function centsToYuanInput(cents: number): string {
	return (Math.round(cents) / 100).toFixed(2);
}

/** 解析 YYYY-MM-DD 为 UTC 时间，避免本地时区偏移 */
export function parseDateUTC(dateStr: string): Date {
	const [y, m, d] = dateStr.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateUTC(date: Date): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, '0');
	const d = String(date.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, offset: number): string {
	const date = parseDateUTC(dateStr);
	date.setUTCDate(date.getUTCDate() + offset);
	return formatDateUTC(date);
}

export function weekdayLabel(dateStr: string): string {
	return WEEKDAYS[parseDateUTC(dateStr).getUTCDay()];
}

/** 计算行程包含的天数（含首尾） */
export function countDays(startDate: string, endDate: string): number {
	const start = parseDateUTC(startDate).getTime();
	const end = parseDateUTC(endDate).getTime();
	return Math.floor((end - start) / 86400000) + 1;
}

export function buildDayList(startDate: string, endDate: string): { date: string; index: number; weekday: string; label: string }[] {
	const total = countDays(startDate, endDate);
	const limit = Math.min(total, 366);
	const days: { date: string; index: number; weekday: string; label: string }[] = [];
	for (let i = 0; i < limit; i += 1) {
		const date = addDays(startDate, i);
		days.push({ date, index: i + 1, weekday: weekdayLabel(date), label: `第 ${i + 1} 天` });
	}
	return days;
}

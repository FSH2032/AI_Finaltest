export const ATTRACTIONS = [
	{ id: 'liugongdao', name: '刘公岛' },
	{ id: 'huaxiacheng', name: '威海华夏城' },
	{ id: 'chengshantou', name: '成山头' },
] as const;

export type AttractionId = (typeof ATTRACTIONS)[number]['id'];

export const ATTRACTION_IDS: readonly AttractionId[] = ATTRACTIONS.map((a) => a.id);

export function isAttractionId(value: string): value is AttractionId {
	return (ATTRACTION_IDS as readonly string[]).includes(value);
}

export function attractionName(id: string | null | undefined): string {
	if (!id) return '未指定景点';
	const hit = ATTRACTIONS.find((a) => a.id === id);
	return hit ? hit.name : '未指定景点';
}

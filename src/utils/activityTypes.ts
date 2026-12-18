export const sports = {
  Run: {
    zh: '跑步',
    en: 'Run',
    icon: '🏃',
    palette: ['#fed7aa', '#fb923c', '#f97316', '#ea580c'],
  },
  TrailRun: {
    zh: '越野跑',
    en: 'Trail Run',
    icon: '⛰️',
    palette: ['#ddd6fe', '#a78bfa', '#8b5cf6', '#7c3aed'],
  },
  Ride: {
    zh: '骑行',
    en: 'Ride',
    icon: '🚴',
    palette: ['#bfdbfe', '#60a5fa', '#3b82f6', '#2563eb'],
  },
  Hike: {
    zh: '徒步',
    en: 'Hike',
    icon: '🥾',
    palette: ['#bbf7d0', '#4ade80', '#22c55e', '#16a34a'],
  },
  Training: {
    zh: '训练',
    en: 'Training',
    icon: '📌',
    palette: ['#fce7f3', '#f9a8d4', '#ec4899', '#db2777'],
  },
};

export type SportType = keyof typeof sports;
export const sportTypes = Object.keys(sports) as SportType[];

export function toDisplayType(type: string): SportType {
  return Object.hasOwn(sports, type) ? (type as SportType) : 'Training';
}

export function sportColor(type: string): string {
  return sports[toDisplayType(type)].palette[2];
}

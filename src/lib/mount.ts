import type { Item, Mount } from './types';

export const MOUNT_LABEL: Record<Mount, string> = {
  counter: 'Counter top',
  backsplash: 'Backsplash (stands up)',
  waterfall: 'Waterfall (drops to floor)',
  none: 'Hidden',
};

/** How a stone piece sits in the 3D view: what was chosen, or a guess from its name. */
export function mountOf(item: Item): Mount {
  if (item.mount) return item.mount;
  const n = item.name.toLowerCase();
  if (/notch|chest|table|shelf|ledge|board|remnant/.test(n)) return 'none';
  if (/waterfall/.test(n)) return 'waterfall';
  if (/splash|^bs\s*\d/.test(n)) return 'backsplash';
  return 'counter';
}

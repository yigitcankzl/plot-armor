import type { SpoilerProfile } from '../../shared/types';
export const RECORDED: Record<number, { profile: SpoilerProfile; items: { t: string; s: 'text' | 'image' | false }[] }> = {};

import type { MemberDto } from '@chores/shared';

/** One colour per member, by their place in the household. Iron red is kept for overdue. */
export const MEMBER_TONES = ['cobalt', 'celadon', 'plum', 'ochre', 'slate'] as const;
export type MemberTone = (typeof MEMBER_TONES)[number];

export const TONE_CLASSES: Record<
  MemberTone,
  { wash: string; text: string; solid: string; var: string }
> = {
  cobalt: { wash: 'bg-cobalt-wash', text: 'text-cobalt', solid: 'bg-cobalt', var: 'var(--cobalt)' },
  celadon: {
    wash: 'bg-celadon-wash',
    text: 'text-celadon',
    solid: 'bg-celadon',
    var: 'var(--celadon)',
  },
  plum: { wash: 'bg-plum-wash', text: 'text-plum', solid: 'bg-plum', var: 'var(--plum)' },
  ochre: { wash: 'bg-ochre-wash', text: 'text-ochre', solid: 'bg-ochre', var: 'var(--ochre)' },
  slate: { wash: 'bg-slate-wash', text: 'text-slate', solid: 'bg-slate', var: 'var(--slate)' },
};

export function toneFor(memberId: string, members: Pick<MemberDto, 'id'>[]): MemberTone {
  const index = Math.max(
    0,
    members.findIndex((m) => m.id === memberId),
  );
  return MEMBER_TONES[index % MEMBER_TONES.length] ?? 'cobalt';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase();
}

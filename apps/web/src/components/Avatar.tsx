import type { MemberDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { TONE_CLASSES, initials, toneFor } from '@/lib/members';

/** A member's initials in their colour. */
export function Avatar({
  member,
  members,
  size = 'md',
  className,
}: {
  member: Pick<MemberDto, 'id' | 'displayName'>;
  /** The whole household, which decides the colour. */
  members: Pick<MemberDto, 'id'>[];
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const tone = TONE_CLASSES[toneFor(member.id, members)];
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold [font-stretch:85%]',
        tone.wash,
        tone.text,
        size === 'sm' && 'size-5 text-[0.625rem]',
        size === 'md' && 'size-7 text-xs',
        size === 'lg' && 'size-10 text-sm',
        className,
      )}
    >
      {initials(member.displayName)}
    </span>
  );
}

/** A member's avatar and name on one line. */
export function MemberName({
  member,
  members,
  label,
  className,
}: {
  member: Pick<MemberDto, 'id' | 'displayName'>;
  members: Pick<MemberDto, 'id'>[];
  /** Shown in place of the name, such as "You". The initials stay the member's own. */
  label?: string;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <Avatar member={member} members={members} size="sm" />
      <span className="truncate">{label ?? member.displayName}</span>
    </span>
  );
}

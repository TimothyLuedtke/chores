import { useId } from 'react';
import { cn } from '@/lib/cn';

/** The app's mark: a dish, part full. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  // Its own id: a copy in a hidden part of the page would otherwise hide this one's clip.
  const clip = `brand-dish-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden
      className={cn('shrink-0', className)}
    >
      <defs>
        <clipPath id={clip}>
          <circle cx="18" cy="18" r="13" />
        </clipPath>
      </defs>
      <circle cx="18" cy="18" r="16" fill="var(--surface)" />
      <rect x="0" y="17" width="36" height="19" fill="var(--cobalt)" clipPath={`url(#${clip})`} />
      <circle cx="18" cy="18" r="16" fill="none" stroke="var(--cobalt)" strokeWidth="2.5" />
    </svg>
  );
}

/** Projects' mark: the same dish, holding a project's steps as staggered bars. */
export function ProjectsMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden
      className={cn('shrink-0', className)}
    >
      <circle cx="18" cy="18" r="16" fill="var(--surface)" />
      <circle cx="18" cy="18" r="16" fill="none" stroke="var(--celadon)" strokeWidth="2.5" />
      <rect x="10" y="11.5" width="9" height="3.4" rx="1.7" fill="var(--celadon)" />
      <rect x="13.5" y="16.3" width="10.5" height="3.4" rx="1.7" fill="var(--celadon)" />
      <rect x="17" y="21.1" width="8.5" height="3.4" rx="1.7" fill="var(--celadon)" />
    </svg>
  );
}

export function Brand({
  app = 'Chores',
  className,
}: {
  app?: 'Chores' | 'Projects';
  className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      {app === 'Projects' ? <ProjectsMark /> : <BrandMark />}
      <span className="text-xl [font-stretch:80%] font-bold tracking-tight">{app}</span>
    </span>
  );
}

import { cn } from '@/lib/cn';

/** The app's mark: a dish, part full. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden
      className={cn('shrink-0', className)}
    >
      <defs>
        <clipPath id="brand-dish">
          <circle cx="18" cy="18" r="13" />
        </clipPath>
      </defs>
      <circle cx="18" cy="18" r="16" fill="var(--surface)" />
      <rect x="0" y="17" width="36" height="19" fill="var(--cobalt)" clipPath="url(#brand-dish)" />
      <circle cx="18" cy="18" r="16" fill="none" stroke="var(--cobalt)" strokeWidth="2.5" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark />
      <span className="text-xl [font-stretch:80%] font-bold tracking-tight">Chores</span>
    </span>
  );
}

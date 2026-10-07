import { useId, type ReactNode } from 'react';
import { Switch as RadixSwitch } from 'radix-ui';
import { cn } from '@/lib/cn';

interface Option<T extends string> {
  value: T;
  label: string;
}

/** One choice from a few, shown side by side. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
  size = 'md',
}: {
  /** Read aloud, not shown. */
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'md' | 'sm';
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        'inline-flex max-w-full rounded-md border border-line-strong bg-sunken p-0.5',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <label
            key={option.value}
            className={cn(
              'relative flex flex-1 cursor-pointer items-center justify-center rounded-[8px] px-3 text-center font-medium',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-cobalt',
              size === 'md' ? 'min-h-10 text-sm' : 'min-h-9 text-xs',
              selected
                ? 'bg-surface text-ink shadow-[0_0_0_1px_var(--line-strong)]'
                : 'text-ink-soft hover:text-ink',
            )}
          >
            <input
              type="radio"
              name={name}
              className="absolute inset-0 cursor-pointer opacity-0"
              checked={selected}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

/** A pill that is either on or off: a filter, a weekday, a tag. */
export function Chip({
  selected,
  onToggle,
  children,
  className,
  disabled,
}: {
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors',
        selected
          ? 'border-cobalt bg-cobalt text-on-cobalt'
          : 'border-line-strong bg-surface text-ink-soft hover:border-ink-faint hover:text-ink',
        'disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** A switch with its label, and an optional line of explanation. */
export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block font-medium text-ink">
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="text-sm text-ink-soft">
            {hint}
          </p>
        ) : null}
      </div>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={cn(
          'relative mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors',
          'border-line-strong bg-sunken data-[state=checked]:border-cobalt data-[state=checked]:bg-cobalt',
          'disabled:opacity-50',
        )}
      >
        <RadixSwitch.Thumb
          className={cn(
            'block size-5 translate-x-[3px] rounded-full bg-ink-faint transition-transform',
            'data-[state=checked]:translate-x-[23px] data-[state=checked]:bg-on-cobalt',
          )}
        />
      </RadixSwitch.Root>
    </div>
  );
}

import type { ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { Ellipsis } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

/** A "more" button that opens a short list of actions. */
export function Menu({
  label,
  items,
  trigger,
  className,
}: {
  /** What the menu is for, read aloud: "More for Vacuum". */
  label: string;
  items: MenuItem[];
  trigger?: ReactNode;
  className?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={label}
        title={label}
        className={cn(
          'inline-flex size-11 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-sunken hover:text-ink',
          'data-[state=open]:bg-sunken',
          className,
        )}
      >
        {trigger ?? <Ellipsis aria-hidden size={20} />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="animate-fade z-50 min-w-48 rounded-lg border border-line bg-surface p-1 shadow-sheet"
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={item.onSelect}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-3 text-sm font-medium outline-none',
                'data-[highlighted]:bg-sunken data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
                item.danger ? 'text-iron' : 'text-ink',
              )}
            >
              {item.icon}
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

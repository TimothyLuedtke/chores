import type { ReactNode } from 'react';
import { Button } from './Button';
import { ErrorNote } from './Page';
import { Sheet } from './Sheet';

/**
 * Asks before doing something that cannot be taken back. It says what will
 * happen, and the button that does it carries the same words as what opened it.
 */
export function ConfirmSheet({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
  pending = false,
  error,
}: {
  title: string;
  /** What will happen, in plain words. */
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  pending?: boolean;
  error?: unknown;
}) {
  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" pending={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-ink-soft">{children}</div>
      {error ? <ErrorNote error={error} /> : null}
    </Sheet>
  );
}

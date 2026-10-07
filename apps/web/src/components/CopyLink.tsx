import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from './Button';

/** A link to hand to someone, with a button that copies it. */
export function CopyLink({ label, url }: { label: string; url: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Without clipboard access, select the text so it can be copied by hand.
      input.current?.select();
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex gap-2">
        <input
          ref={input}
          readOnly
          aria-label={label}
          value={url}
          onFocus={(event) => event.target.select()}
          className="tabular h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-sunken px-3 text-sm text-ink-soft"
        />
        <Button
          onClick={() => void copy()}
          icon={copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}
        >
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
    </div>
  );
}

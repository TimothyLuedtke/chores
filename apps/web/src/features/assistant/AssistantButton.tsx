import { Sparkles } from 'lucide-react';
import { buttonClass } from '@/components/Button';
import { useAssistant } from './AssistantProvider';

/**
 * Opens the assistant. Shown only when the server has an AI provider. On a
 * chore's page, pass the chore so the assistant knows what "this" means.
 */
export function AssistantButton({ focusChoreId = null }: { focusChoreId?: string | null }) {
  const assistant = useAssistant();
  if (!assistant) return null;
  return (
    <button
      type="button"
      aria-label="Ask the assistant"
      title="Ask the assistant"
      onClick={() => assistant.open({ focusChoreId })}
      className={buttonClass('secondary', 'md', 'w-11 px-0! text-cobalt')}
    >
      <Sparkles aria-hidden size={20} />
    </button>
  );
}

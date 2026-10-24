import { Sparkles } from 'lucide-react';
import type { AssistantScope } from '@chores/shared';
import { cn } from '@/lib/cn';
import { buttonClass } from '@/components/Button';
import { useAssistant } from './AssistantProvider';

/**
 * Opens the assistant. Shown only when the server has an AI provider. On a
 * chore's or project's page, pass it so the assistant knows what "this"
 * means. Projects screens open it about projects.
 */
export function AssistantButton({
  focusChoreId = null,
  scope = 'chores',
  focusProjectId = null,
}: {
  focusChoreId?: string | null;
  scope?: AssistantScope;
  focusProjectId?: string | null;
}) {
  const assistant = useAssistant();
  if (!assistant) return null;
  return (
    <button
      type="button"
      aria-label="Ask the assistant"
      title="Ask the assistant"
      onClick={() => assistant.open({ focusChoreId, scope, focusProjectId })}
      className={buttonClass(
        'secondary',
        'md',
        cn('w-11 px-0!', scope === 'projects' ? 'text-celadon' : 'text-cobalt'),
      )}
    >
      <Sparkles aria-hidden size={20} />
    </button>
  );
}

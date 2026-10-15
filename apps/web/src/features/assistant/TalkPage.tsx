import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useToast } from '@/components/Toast';
import { useAssistant } from './AssistantProvider';
import { useAssistantStatus } from './status';

/**
 * The talk link, /talk: opens Today with the assistant listening, for a home
 * screen icon, a phone's action button, or a voice assistant to launch.
 */
export function TalkPage() {
  const status = useAssistantStatus();
  const assistant = useAssistant();
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    if (status.isPending) return;
    if (assistant) assistant.open({ voice: true, on: '/' });
    else toast({ message: 'The assistant is not set up on this server.', tone: 'error' });
    void navigate('/', { replace: true });
  }, [assistant, navigate, status.isPending, toast]);

  return (
    <p role="status" className="px-6 py-16 text-center text-ink-soft">
      Opening the assistant…
    </p>
  );
}

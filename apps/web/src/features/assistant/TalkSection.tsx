import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Mic } from 'lucide-react';
import { ButtonLink } from '@/components/Button';
import { CopyLink } from '@/components/CopyLink';
import { Section } from '@/components/Page';
import { useAssistant } from './AssistantProvider';

function Way({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line py-3 last:border-b-0">
      <summary className="cursor-pointer font-semibold marker:text-ink-faint">{title}</summary>
      <div className="mt-2 flex flex-col gap-2 text-ink-soft">{children}</div>
    </details>
  );
}

/**
 * The talk link, and how to put it one press away on each kind of device.
 * Shown only when the server has an AI provider.
 */
export function TalkSection() {
  const assistant = useAssistant();
  const { hash } = useLocation();
  const section = useRef<HTMLDivElement>(null);

  // The assistant links here as /settings#talk.
  useEffect(() => {
    if (assistant && hash === '#talk') section.current?.scrollIntoView({ block: 'start' });
  }, [assistant, hash]);

  if (!assistant) return null;
  const link = `${window.location.origin}/talk`;

  return (
    <div id="talk" ref={section} className="scroll-mt-4">
      <Section title="Talk to the assistant">
        <p className="mt-3 max-w-prose text-ink-soft">
          This link opens Chores already listening. Say what you did or what should change, then
          pause, and it sends. Each chore comes back as a card to check before anything is saved.
          Close the assistant to carry on in the app.
        </p>
        <div className="mt-4 max-w-xl">
          <CopyLink label="Talk link" url={link} />
        </div>
        <div className="mt-3">
          <ButtonLink to="/talk" icon={<Mic aria-hidden size={18} />}>
            Try it
          </ButtonLink>
        </div>

        <h3 className="mt-6 font-semibold">Put it one press away</h3>
        <div className="mt-1 max-w-prose">
          <Way title="iPhone or iPad">
            <ol className="list-decimal pl-5">
              <li>Open the Shortcuts app and tap +.</li>
              <li>Add the “Open URLs” action, and paste the talk link into it.</li>
              <li>Name the shortcut, such as “Talk to Chores”.</li>
            </ol>
            <p>Then start it whichever way suits you:</p>
            <ul className="list-disc pl-5">
              <li>
                <strong className="font-semibold text-ink">Home Screen:</strong> in the shortcut’s
                share menu, choose Add to Home Screen.
              </li>
              <li>
                <strong className="font-semibold text-ink">Action Button</strong> (iPhone 15 Pro and
                later): Settings, then Action Button, then Shortcut.
              </li>
              <li>
                <strong className="font-semibold text-ink">Back Tap:</strong> Settings, then
                Accessibility, then Touch, then Back Tap.
              </li>
              <li>
                <strong className="font-semibold text-ink">Siri:</strong> say “Hey Siri, Talk to
                Chores”, or whatever you named it.
              </li>
            </ul>
            <p>
              The shortcut opens Chores in Safari, which keeps its own sign-in, so sign in there
              once. If it does not start listening by itself, tap the microphone.
            </p>
          </Way>
          <Way title="Android">
            <p>
              Install Chores from <strong className="font-semibold text-ink">Chrome</strong>: open
              this site in Chrome, then choose Install app (or Add to Home screen, then Install) in
              its menu, and sign in. Then touch and hold the Chores icon and choose{' '}
              <strong className="font-semibold text-ink">Talk</strong>. Drag Talk onto the home
              screen to give it an icon of its own.
            </p>
            <p>
              Brave and other browsers add Chores as a plain shortcut, which has no Talk, and Brave
              also turns off speech to text. There, type to the assistant or use your keyboard’s
              microphone.
            </p>
            <p>
              If Talk is not there after installing from Chrome, Chrome adds it when it next updates
              the installed app, which can take a day. Installing Chores again adds it straight
              away.
            </p>
          </Way>
          <Way title="Computer">
            <p>
              Bookmark the talk link. Speech to text works in Chrome, Edge, and Safari, not in
              Firefox or Brave, where you can type instead.
            </p>
          </Way>
        </div>
        <p className="mt-4 max-w-prose text-sm text-ink-faint">
          Speech to text is done by the browser: Chrome sends the audio to Google, and Safari to
          Apple or the device itself.
        </p>
      </Section>
    </div>
  );
}

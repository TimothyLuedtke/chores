import { useCallback, useEffect, useRef, useState } from 'react';

// The browser's speech recognition. TypeScript's DOM types do not include it,
// so these describe the small part that is used.
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface RecognitionResultEvent extends Event {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: RecognitionResult };
}
interface RecognitionErrorEvent extends Event {
  readonly error: string;
}
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked for this site. Allow it in the browser’s settings.',
  'audio-capture': 'No microphone was found.',
};

const TURNED_OFF =
  'This browser has speech to text turned off. Use your keyboard’s microphone, or open Chores in Chrome.';

/**
 * Whether an error means the browser will not do speech to text at all, as
 * opposed to a problem worth trying again. Brave, for one, has the API but
 * blocks the service behind it, so every attempt fails with "network" even
 * when the device is online.
 */
function turnedOff(error: string): boolean {
  return error === 'service-not-allowed' || (error === 'network' && navigator.onLine);
}

/**
 * Speech to text through the browser, where it has it: Chrome, Edge, and
 * Safari do; Firefox does not, and Brave blocks it. Chrome sends the audio to
 * Google to transcribe, Safari to Apple or the device itself. Each finished
 * phrase goes to `onText`; the words still being heard are in `interim`. Once
 * the browser shows it has speech to text turned off, `supported` is false.
 */
export function useDictation(onText: (text: string) => void) {
  const [turnedOffHere, setTurnedOffHere] = useState(false);
  const supported = recognitionConstructor() !== null && !turnedOffHere;
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  });

  const stop = useCallback(() => recognition.current?.stop(), []);

  const start = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor) return false;
    if (recognition.current) return true;
    const rec = new Constructor();
    rec.lang = navigator.language || 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.addEventListener('result', (e) => {
      const event = e as RecognitionResultEvent;
      let heard = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result) continue;
        const words = result[0].transcript.trim();
        if (result.isFinal) {
          if (words) onTextRef.current(words);
        } else {
          heard += ` ${words}`;
        }
      }
      setInterim(heard.trim());
    });
    rec.addEventListener('error', (e) => {
      const event = e as RecognitionErrorEvent;
      if (turnedOff(event.error)) {
        // Offering the microphone again would only fail again.
        setTurnedOffHere(true);
        setProblem(TURNED_OFF);
        return;
      }
      // Silence and a deliberate stop are not problems worth mentioning.
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setProblem(
          PROBLEMS[event.error] ??
            (event.error === 'network'
              ? 'Speech to text needs a connection.'
              : 'Speech to text stopped working. Try typing instead.'),
        );
      }
    });
    rec.addEventListener('end', () => {
      recognition.current = null;
      setListening(false);
      setInterim('');
    });
    setProblem(null);
    try {
      rec.start();
    } catch {
      // Some browsers only listen after a tap; the caller offers one.
      return false;
    }
    recognition.current = rec;
    setListening(true);
    return true;
  }, []);

  // Stop listening when whatever is using it goes away.
  useEffect(() => () => recognition.current?.abort(), []);

  return { supported, listening, interim, problem, start, stop };
}

import { useState } from 'react';
import { notifyManager } from '@tanstack/react-query';

interface Press {
  id: string;
  ticked: boolean;
}

/**
 * Ticks pressed and not yet saved, to show over the saved ones. Without them
 * React puts a box back as it was until the server has answered.
 */
export function usePressedTicks(onError: (error: unknown) => void) {
  const [pressed, setPressed] = useState<readonly Press[]>([]);

  /** Shows a tick at once, until `save` has put it in the query cache or been refused. */
  const press = (id: string, ticked: boolean, save: () => Promise<unknown>) => {
    const latest: Press = { id, ticked };
    setPressed((current) => [...current.filter((other) => other.id !== id), latest]);
    // Only this press: the same box may have been pressed again since.
    const clear = () => setPressed((current) => current.filter((other) => other !== latest));
    save().then(
      // The cache tells the page about the saved tick a moment later, through this
      // same queue. Clearing any sooner would show the old one in between.
      () => notifyManager.schedule(clear),
      (error: unknown) => {
        clear();
        onError(error);
      },
    );
  };

  return { pressed, press };
}

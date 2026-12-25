// On the web, a tap that changes something is sent to the server, which does the work and
// sends back the updated screen. In the phone app the work is done right here, by the same
// functions; this wrapper adds the "then show the updated screen" part.
import { router } from './router';
import { RedirectSignal } from './signals';

export function wrapAction<A extends unknown[], R>(action: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args: A): Promise<R> => {
    try {
      const out = await action(...args);
      await router.refresh();
      return out;
    } catch (error) {
      if (error instanceof RedirectSignal) {
        await router.navigate(error.url);
        // The screen that asked is gone. Its question never gets an answer, as on the web.
        return new Promise<R>(() => {});
      }
      throw error;
    }
  };
}

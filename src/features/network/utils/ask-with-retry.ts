/** The server heard the request and said no. Asking again at once only makes that last longer. */
const refused = (error: unknown) => /HTTP (401|403|429)\b/.test(String((error as Error)?.message));

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Asks again after a failure, because the first request on a fresh connection often drops. */
export async function askWithRetry<T>(
  ask: () => Promise<T>,
  { timeoutMs, attempts = 3, waitMs = 600, retry = () => true }: {
    timeoutMs: number;
    attempts?: number;
    waitMs?: number;
    retry?: () => boolean;
  }
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      over = true;
      reject(new Error('Timed out'));
    }, timeoutMs);
  });
  const run = async (): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await ask();
      } catch (error) {
        if (over || attempt >= attempts || refused(error) || !retry()) throw error;
        await pause(waitMs * attempt);
      }
    }
  };
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

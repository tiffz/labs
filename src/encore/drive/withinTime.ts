/** Call Drive, and give up when no answer comes. Otherwise one silent request holds up every later save. */
export async function withinTime<T>(ms: number, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const giveUp = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Google Drive did not answer in time.'));
      giveUp.abort();
    }, ms);
  });
  try {
    return await Promise.race([call(giveUp.signal), tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

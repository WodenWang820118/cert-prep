/** Runs things one after the other, so that a failure or an interruption hides nothing. */

export async function runEach<Result>(
  names: readonly string[],
  { interrupt, run, failed }: { readonly interrupt: AbortSignal; readonly run: (name: string) => Promise<Result>; readonly failed: (name: string, error: unknown) => void },
): Promise<{ readonly done: readonly Result[]; readonly notRun: readonly string[] }> {
  const done: Result[] = [];
  const notRun: string[] = [];
  for (const name of names) {
    if (interrupt.aborted) {
      notRun.push(name);
      continue;
    }
    try {
      done.push(await run(name));
    } catch (error) {
      notRun.push(name);
      failed(name, error);
    }
  }
  return { done, notRun };
}

export async function runEvenAfterFailure(steps: readonly (() => Promise<void>)[], failed: (error: unknown) => void): Promise<void> {
  for (const step of steps) await step().catch(failed);
}

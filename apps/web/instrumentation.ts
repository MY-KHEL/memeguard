/**
 * Phase 6 observability hook. Optional Sentry when SENTRY_DSN is set.
 * Avoids a static `import("@sentry/nextjs")` so Next does not warn when the
 * optional package is not installed.
 */
export async function register() {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    const spec = ["@sentry", "nextjs"].join("/");
    const Sentry = (await import(spec).catch(() => null)) as {
      init?: (opts: { dsn: string; tracesSampleRate?: number; environment?: string }) => void;
    } | null;
    if (!Sentry?.init) {
      console.warn("[observability] SENTRY_DSN set but @sentry/nextjs is not installed");
      return;
    }
    Sentry.init({
      dsn,
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "0.05"),
      environment: process.env.NODE_ENV,
    });
  } catch (error) {
    console.warn("[observability] Sentry init failed", error);
  }
}

export async function onRequestError(err: unknown) {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    const spec = ["@sentry", "nextjs"].join("/");
    const Sentry = (await import(spec).catch(() => null)) as {
      captureException?: (error: unknown) => void;
    } | null;
    Sentry?.captureException?.(err);
  } catch {
    // ignore
  }
}

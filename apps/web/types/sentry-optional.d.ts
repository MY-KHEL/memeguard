/** Optional peer for Phase 6. Present only when ops installs @sentry/nextjs. */
declare module "@sentry/nextjs" {
  export function init(options: {
    dsn: string;
    tracesSampleRate?: number;
    environment?: string;
  }): void;
  export function captureException(error: unknown): void;
}

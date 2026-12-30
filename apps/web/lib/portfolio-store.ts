import type { PaperFillResponse, PortfolioResponse, PositionDto } from "@meme-guard/shared-types";

export interface PortfolioState {
  data: PortfolioResponse | null;
  /** Set when the last load failed. Data from before the failure stays. */
  error: string | null;
  /** Positions closed since the page opened, newest first, for the result cards. */
  justClosed: PositionDto[];
}

const EMPTY: PortfolioState = { data: null, error: null, justClosed: [] };

function withPosition(data: PortfolioResponse, fill: PaperFillResponse): PortfolioResponse {
  const others = (rows: PositionDto[]) => rows.filter((row) => row.id !== fill.position.id);
  return {
    ...data,
    paperBalanceSol: fill.paperBalanceSol,
    open: fill.closed ? others(data.open) : [fill.position, ...others(data.open)],
    closed: fill.closed ? [fill.position, ...others(data.closed)] : others(data.closed),
  };
}

/**
 * One portfolio for the whole page. Loads never overlap: a request during a load
 * leads to one more load afterwards. A reply that was already on its way when a
 * buy or sell was applied is dropped, because it describes the time before it.
 */
export function createPortfolioStore(fetchPortfolio: () => Promise<PortfolioResponse>) {
  let state = EMPTY;
  let inflight: Promise<void> | null = null;
  let again = false;
  /** Goes up on every fill and every change of user. */
  let version = 0;
  const listeners = new Set<() => void>();

  function set(next: PortfolioState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function run(): Promise<void> {
    do {
      again = false;
      const startedAt = version;
      try {
        const data = await fetchPortfolio();
        if (startedAt === version) set({ ...state, data, error: null });
        else again = true;
      } catch (error) {
        if (startedAt === version) set({ ...state, error: error instanceof Error ? error.message : "Could not load portfolio" });
        else again = true;
      }
    } while (again);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load(): Promise<void> {
      if (inflight) again = true;
      else inflight = run().finally(() => (inflight = null));
      return inflight;
    },
    /** Show a saved fill now, without waiting for a load. */
    apply(fill: PaperFillResponse) {
      version += 1;
      const justClosed = state.justClosed.filter((row) => row.id !== fill.position.id && row.mint !== fill.position.mint);
      set({
        ...state,
        data: state.data ? withPosition(state.data, fill) : null,
        justClosed: fill.closed ? [fill.position, ...justClosed] : justClosed,
      });
    },
    dismiss(positionId: string) {
      set({ ...state, justClosed: state.justClosed.filter((row) => row.id !== positionId) });
    },
    /** Another user, or signed out. */
    reset() {
      version += 1;
      set(EMPTY);
    },
  };
}

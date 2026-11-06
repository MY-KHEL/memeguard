/** JSON body shown by the service worker. A mint opens the coin page. */
export function pushMessage(payload: Record<string, unknown>): string {
  const mint = typeof payload.mint === "string" ? payload.mint : null;
  return JSON.stringify({
    title: typeof payload.title === "string" ? payload.title : "Meme Guard",
    body: typeof payload.body === "string" ? payload.body : "",
    url: mint ? `/explore/${mint}` : "/",
  });
}

/** 404 and 410 mean the browser dropped the subscription. */
export function pushStatusExpired(status: number): boolean {
  return status === 404 || status === 410;
}

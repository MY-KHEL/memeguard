import { paperFillResponseSchema } from "@meme-guard/shared-types";
import { jsonError, jsonOk } from "@/lib/api-response";
import { loadPosition } from "./portfolio";

/** Reply to a saved paper fill with the position as it now stands. */
export async function fillReply(userId: string, positionId: string, paperBalanceSol: number) {
  const position = await loadPosition(userId, positionId);
  if (!position) return jsonError(500, "the trade was saved but could not be read back; reload the page");
  return jsonOk(paperFillResponseSchema.parse({ position, paperBalanceSol, closed: position.status === "closed" }));
}

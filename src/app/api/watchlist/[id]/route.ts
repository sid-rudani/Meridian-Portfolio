import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { removeFromGlobalWatchlist } from "@/services/watchlist";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { id } = await context.params;
    await removeFromGlobalWatchlist(actor, id, meta);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

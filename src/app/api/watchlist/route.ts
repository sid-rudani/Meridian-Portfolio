import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { watchlistAddSchema } from "@/lib/validators";
import { addToGlobalWatchlist, listGlobalWatchlist } from "@/services/watchlist";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const items = await listGlobalWatchlist(actor);
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = watchlistAddSchema.parse(await req.json());
    const item = await addToGlobalWatchlist(actor, parsed, meta);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

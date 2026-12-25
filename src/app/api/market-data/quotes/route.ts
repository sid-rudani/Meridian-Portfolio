import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { listTrackedStockQuotes } from "@/services/market-data";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const quotes = await listTrackedStockQuotes(actor);
    return NextResponse.json({ quotes }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

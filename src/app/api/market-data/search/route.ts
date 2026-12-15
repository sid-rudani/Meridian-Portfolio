import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { searchMarketSymbols } from "@/services/market-data";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
    if (q.length < 1) {
      return NextResponse.json({ results: [] });
    }
    const results = await searchMarketSymbols(actor, q);
    return NextResponse.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

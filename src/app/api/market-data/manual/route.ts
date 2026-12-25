import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { manualQuotesSchema } from "@/lib/validators";
import { updateManualMarketQuotes } from "@/services/market-data";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = manualQuotesSchema.parse(await req.json());
    const result = await updateManualMarketQuotes(actor, parsed.entries, meta);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

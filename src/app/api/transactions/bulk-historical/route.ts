import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { bulkHistoricalTradesSchema } from "@/lib/validators";
import { recordBulkHistoricalSquaredOffTrades } from "@/services/transactions";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = bulkHistoricalTradesSchema.parse(await req.json());
    const result = await recordBulkHistoricalSquaredOffTrades(actor, parsed, meta);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

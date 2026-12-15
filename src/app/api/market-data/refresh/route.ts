import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { refreshUsdInrRateFromProvider } from "@/services/fx";
import { refreshMarketQuotes } from "@/services/market-data";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    let body: { force?: boolean; includeFx?: boolean } = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const result = await refreshMarketQuotes(actor, { force: body.force ?? true }, meta);
    let fxUpdated = null;
    if (body.includeFx) {
      fxUpdated = await refreshUsdInrRateFromProvider(actor, meta);
    }

    return NextResponse.json({
      ...result,
      fxRate: fxUpdated ? fxUpdated.rate.toString() : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

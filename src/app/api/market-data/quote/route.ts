import { NextRequest, NextResponse } from "next/server";
import { ExchangeCode, Market } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ValidationError } from "@/lib/errors";
import { lookupLiveYahooQuote } from "@/services/market-data";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const sp = req.nextUrl.searchParams;
    const symbol = (sp.get("symbol") ?? "").trim().toUpperCase();
    const exchangeCode = (sp.get("exchange") ?? "NSE").toUpperCase() as ExchangeCode;

    if (!symbol) {
      throw new ValidationError("symbol query parameter is required");
    }
    if (!Object.values(ExchangeCode).includes(exchangeCode)) {
      throw new ValidationError("Invalid exchange code");
    }

    const market =
      exchangeCode === ExchangeCode.NSE || exchangeCode === ExchangeCode.BSE
        ? Market.INDIA
        : Market.US;

    const quote = await lookupLiveYahooQuote(actor, { symbol, exchangeCode, market });
    return NextResponse.json({ quote }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

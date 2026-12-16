import { NextRequest, NextResponse } from "next/server";
import { Market, TransactionStatus, TransactionType } from "@prisma/client";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { stockTransactionSchema } from "@/lib/validators";
import { listTransactions, recordStockTransaction } from "@/services/transactions";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const sp = req.nextUrl.searchParams;
    const userId = sp.get("userId") ?? undefined;
    const stockId = sp.get("stockId") ?? undefined;
    const market = sp.get("market") as Market | null;
    const type = sp.get("type") as TransactionType | null;
    const status = sp.get("status") as TransactionStatus | null;
    const search = sp.get("search") ?? undefined;

    const transactions = await listTransactions(actor, {
      userId,
      stockId,
      market: market && Object.values(Market).includes(market) ? market : undefined,
      type: type && Object.values(TransactionType).includes(type) ? type : undefined,
      status: status && Object.values(TransactionStatus).includes(status) ? status : undefined,
      search,
    });
    return NextResponse.json({ transactions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = stockTransactionSchema.parse(await req.json());
    const transaction = await recordStockTransaction(actor, parsed, meta);
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

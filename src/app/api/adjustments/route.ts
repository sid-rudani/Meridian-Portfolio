import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { balanceAdjustmentSchema } from "@/lib/validators";
import { createBalanceAdjustment } from "@/services/wallets";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = balanceAdjustmentSchema.parse(await req.json());
    const adjustment = await createBalanceAdjustment(actor, parsed, meta);
    return NextResponse.json({ adjustment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

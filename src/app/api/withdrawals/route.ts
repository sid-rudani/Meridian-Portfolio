import { NextRequest, NextResponse } from "next/server";
import { WithdrawalStatus } from "@prisma/client";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { withdrawalRequestSchema } from "@/lib/validators";
import { createWithdrawalRequest, listWithdrawals } from "@/services/wallets";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const statusParam = req.nextUrl.searchParams.get("status");
    const status =
      statusParam && Object.values(WithdrawalStatus).includes(statusParam as WithdrawalStatus)
        ? (statusParam as WithdrawalStatus)
        : undefined;
    const withdrawals = await listWithdrawals(actor, status);
    return NextResponse.json({ withdrawals });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = withdrawalRequestSchema.parse(await req.json());
    const withdrawal = await createWithdrawalRequest(actor, parsed, meta);
    return NextResponse.json({ withdrawal }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

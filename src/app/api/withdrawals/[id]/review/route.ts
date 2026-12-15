import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { reviewWithdrawalSchema } from "@/lib/validators";
import { reviewWithdrawalRequest } from "@/services/wallets";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { id } = await context.params;
    const parsed = reviewWithdrawalSchema.parse(await req.json());
    const withdrawal = await reviewWithdrawalRequest(
      actor,
      id,
      parsed.decision,
      parsed.reviewNotes,
      meta
    );
    return NextResponse.json({ withdrawal });
  } catch (err) {
    return handleApiError(err);
  }
}

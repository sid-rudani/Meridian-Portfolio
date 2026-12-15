import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { getUserWallets } from "@/services/wallets";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const { userId } = await context.params;
    const data = await getUserWallets(actor, userId);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

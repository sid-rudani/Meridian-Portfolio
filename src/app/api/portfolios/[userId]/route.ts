import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { getUserPortfolio } from "@/services/portfolio";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const { userId } = await context.params;
    const portfolio = await getUserPortfolio(actor, userId);
    return NextResponse.json(portfolio);
  } catch (err) {
    return handleApiError(err);
  }
}

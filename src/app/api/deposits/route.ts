import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { depositSchema } from "@/lib/validators";
import { recordDeposit } from "@/services/wallets";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = depositSchema.parse(await req.json());
    const deposit = await recordDeposit(actor, parsed, meta);
    return NextResponse.json({ deposit }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { transactionCorrectionSchema } from "@/lib/validators";
import { correctOrReverseTransaction } from "@/services/transactions";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { id } = await context.params;
    const parsed = transactionCorrectionSchema.parse(await req.json());
    const result = await correctOrReverseTransaction(actor, id, parsed, meta);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

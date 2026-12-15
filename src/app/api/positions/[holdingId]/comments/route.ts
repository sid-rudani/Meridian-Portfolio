import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { positionCommentSchema } from "@/lib/validators";
import { addPositionComment, listHoldingComments } from "@/services/positions";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ holdingId: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const { holdingId } = await context.params;
    const data = await listHoldingComments(actor, holdingId);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ holdingId: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { holdingId } = await context.params;
    const parsed = positionCommentSchema.parse(await req.json());
    const comment = await addPositionComment(actor, holdingId, parsed, meta);
    return NextResponse.json({ comment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

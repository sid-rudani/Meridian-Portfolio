import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { updatePositionTargetsSchema } from "@/lib/validators";
import { updatePositionTargets } from "@/services/positions";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ holdingId: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { holdingId } = await context.params;
    const body = await req.json();
    const parsed = updatePositionTargetsSchema.parse(body);
    const updated = await updatePositionTargets(
      actor,
      holdingId,
      {
        ...parsed,
        commentId: typeof body.commentId === "string" ? body.commentId : undefined,
      },
      meta
    );
    return NextResponse.json({ holding: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

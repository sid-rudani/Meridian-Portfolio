import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { updateUserSchema } from "@/lib/validators";
import { getUserPortfolio } from "@/services/portfolio";
import { updateUserAccount } from "@/services/users";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const { id } = await context.params;
    const portfolio = await getUserPortfolio(actor, id);
    return NextResponse.json({ portfolio });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const { id } = await context.params;
    const parsed = updateUserSchema.parse(await req.json());
    const updated = await updateUserAccount(actor, id, parsed, meta);
    return NextResponse.json({
      user: {
        id: updated.id,
        username: updated.username,
        fullName: updated.fullName,
        email: updated.email,
        isActive: updated.isActive,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

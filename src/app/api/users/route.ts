import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { createUserSchema } from "@/lib/validators";
import { createUserAccount, listUsers } from "@/services/users";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const users = await listUsers(actor);
    return NextResponse.json({ users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = createUserSchema.parse(await req.json());
    const user = await createUserAccount(actor, parsed, meta);
    return NextResponse.json(
      {
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          isActive: user.isActive,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

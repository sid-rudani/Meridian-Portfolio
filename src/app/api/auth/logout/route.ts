import { NextRequest, NextResponse } from "next/server";
import {
  assertSameOrigin,
  getCurrentUser,
  getRequestMeta,
  isSecureRequest,
  logoutSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await getCurrentUser(req);
    if (user) {
      const meta = await getRequestMeta(req);
      await logoutSession(user.sessionId, user.id, meta);
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      secure: isSecureRequest(req),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}

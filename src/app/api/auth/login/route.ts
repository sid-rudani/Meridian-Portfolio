import { NextRequest, NextResponse } from "next/server";
import {
  assertSameOrigin,
  getRequestMeta,
  isSecureRequest,
  loginWithCredentials,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { loginSchema } from "@/lib/validators";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = loginSchema.parse(body);
    const meta = await getRequestMeta(req);

    const { user, cookieValue, expiresAt } = await loginWithCredentials(
      parsed.username,
      parsed.password,
      meta
    );

    const response = NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        mustResetPassword: user.mustResetPassword,
        roles: user.roles,
        permissions: Array.from(user.permissions),
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      secure: isSecureRequest(req),
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}

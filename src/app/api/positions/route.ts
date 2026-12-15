import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { listOpenPositionsForCollaboration } from "@/services/positions";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const positions = await listOpenPositionsForCollaboration(actor);
    return NextResponse.json({ positions }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

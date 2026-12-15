import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { getGlobalDashboard } from "@/services/portfolio";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const dashboard = await getGlobalDashboard(actor);
    return NextResponse.json(dashboard);
  } catch (err) {
    return handleApiError(err);
  }
}

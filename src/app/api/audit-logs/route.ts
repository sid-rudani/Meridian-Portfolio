import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { queryAuditLogs } from "@/services/audit-query";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const sp = req.nextUrl.searchParams;
    const logs = await queryAuditLogs(actor, {
      userId: sp.get("userId") ?? undefined,
      eventType: sp.get("eventType") ?? undefined,
      entityType: sp.get("entityType") ?? undefined,
      dateFrom: sp.get("dateFrom") ?? undefined,
      dateTo: sp.get("dateTo") ?? undefined,
      search: sp.get("search") ?? undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    });
    return NextResponse.json({ logs });
  } catch (err) {
    return handleApiError(err);
  }
}

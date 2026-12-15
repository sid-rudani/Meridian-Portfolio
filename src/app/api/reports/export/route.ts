import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { handleApiError, ValidationError } from "@/lib/errors";
import { buildExportBuffer, ExportFormat, ReportType } from "@/services/reports";

const VALID_TYPES: ReportType[] = [
  "individual",
  "global",
  "indian",
  "us",
  "consolidated",
  "transactions",
];
const VALID_FORMATS: ExportFormat[] = ["csv", "xlsx"];

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const sp = req.nextUrl.searchParams;

    const reportType = (sp.get("type") ?? "individual") as ReportType;
    const format = (sp.get("format") ?? "csv") as ExportFormat;
    const userId = sp.get("userId") ?? undefined;

    if (!VALID_TYPES.includes(reportType)) {
      throw new ValidationError("Invalid report type");
    }
    if (!VALID_FORMATS.includes(format)) {
      throw new ValidationError("Invalid export format (use csv or xlsx)");
    }

    const { buffer, contentType, filename } = await buildExportBuffer(actor, {
      reportType,
      format,
      userId,
    });

    await recordAuditLog(prisma, {
      actorUserId: actor.id,
      affectedUserId: userId ?? null,
      eventType: "REPORT_EXPORTED",
      entityType: "Report",
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reportType, format, filename },
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

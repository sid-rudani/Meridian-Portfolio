import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { fxRateUpdateSchema } from "@/lib/validators";
import { setManualUsdInrRate } from "@/services/fx";
import { getActiveUsdInrRate } from "@/services/portfolio";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req);
    const fx = await getActiveUsdInrRate();
    return NextResponse.json({ fx });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = fxRateUpdateSchema.parse(await req.json());
    const fx = await setManualUsdInrRate(actor, parsed.rate, parsed.notes, meta);
    return NextResponse.json({ fx }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

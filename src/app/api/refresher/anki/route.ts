import { buildAnkiCsv, SYSTEMS_10W_CURRICULUM } from "@/domain/refresher/curriculum";
import { requireAuth, serverErrorResponse } from "../../_lib/http";
import { ensureAndLoadRefresher } from "../../_lib/refresher";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: false });
    if (!auth.ok) return auth.response;

    const snapshot = await ensureAndLoadRefresher(ctx, auth.session.userId);
    const csv = buildAnkiCsv(SYSTEMS_10W_CURRICULUM, snapshot.misconceptions);

    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="systems-10w-anki.csv"',
        "cache-control": "no-store",
        "set-cookie": auth.refreshedCookie,
      },
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "REFRESHER_ANKI_EXPORT_FAILED",
      publicMessage: "Could not export Anki CSV.",
    });
  }
}

// src/app/api/capabilities/route.ts — Reports which optional paid integrations are configured on this instance.
import { createAiProvider, isAiConfigured, isTranscriptConfigured } from "@/infrastructure/ai/provider";
import { jsonResponse } from "../_lib/http";
import { getConfiguredPistonUrl } from "../execute/route";

export async function GET(): Promise<Response> {
  const aiConfigured = isAiConfigured();
  const provider = aiConfigured ? createAiProvider() : null;
  return jsonResponse({
    aiConfigured,
    aiProvider: provider?.name ?? null,
    aiModel: provider?.model ?? null,
    transcriptConfigured: isTranscriptConfigured(),
    sandboxConfigured: Boolean(getConfiguredPistonUrl()),
  });
}

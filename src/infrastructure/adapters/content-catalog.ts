import type { ContentCatalogPort } from "@/application/ports/adapters";
import type {
  UserContentEdgeRecord,
  UserContentItemRecord,
  UserContentNodeRecord,
} from "@/application/ports/repositories";
import type { ContentItemMeta, SkillDag, SkillDagNode } from "@/domain/engine";
import { loadAllContentPacks } from "../content/loader";

export function createFileContentCatalog(rootDir?: string): ContentCatalogPort {
  const loaded = loadAllContentPacks(rootDir);

  return {
    dag: loaded.dag,
    tracks: loaded.tracks,
    loopProfiles: loaded.loopProfiles,
    dsaProblems: loaded.dsaProblems,
    sqlDrills: loaded.sqlDrills,
    coreCsCards: loaded.coreCsCards,
    mcqDiagnostic: loaded.mcqDiagnostic,
    codingProbes: loaded.codingProbes,
    machineCodingSpecs: loaded.machineCodingSpecs,

    getTrackWeights(trackId: string): Record<string, number> {
      const track = loaded.tracks[trackId] ?? loaded.tracks["systems-backend"];
      return track ? { ...track.interview_weights } : {};
    },

    buildEffectiveDag(
      userNodes: readonly UserContentNodeRecord[],
      userEdges: readonly UserContentEdgeRecord[],
    ): SkillDag {
      const nodeMap = new Map<string, SkillDagNode>();
      for (const n of loaded.dag.nodes) {
        nodeMap.set(n.id, {
          ...n,
          prerequisites: [...n.prerequisites],
          aliases: [...n.aliases],
          interview_weights: { ...n.interview_weights },
        });
      }

      for (const un of userNodes) {
        if (!nodeMap.has(un.nodeId)) {
          nodeMap.set(un.nodeId, {
            id: un.nodeId,
            name: un.name,
            domain: un.domain,
            category: un.category,
            prerequisites: [...un.prerequisites],
            aliases: [...un.aliases],
            interview_weights: { "systems-backend": 0.5, "general-sde": 0.5 },
            language_instantiated: false,
          });
        }
      }

      for (const ue of userEdges) {
        const target = nodeMap.get(ue.toNodeId);
        if (target && !target.prerequisites.includes(ue.fromPrereqId)) {
          target.prerequisites.push(ue.fromPrereqId);
        }
      }

      return {
        version: loaded.dag.version,
        nodes: [...nodeMap.values()],
      };
    },

    buildEffectiveItems(
      userItems: readonly UserContentItemRecord[],
      flaggedIds: readonly string[],
    ): ContentItemMeta[] {
      const flagged = new Set(flaggedIds);
      const result: ContentItemMeta[] = [];

      for (const p of loaded.dsaProblems) {
        if (flagged.has(p.id)) continue;
        result.push({
          id: p.id,
          domain: "dsa",
          subskills: [...p.subskills],
          archetype: p.archetype,
          difficulty_elo: p.difficulty_elo,
          par_minutes: p.par_minutes,
          tags: [...p.tags],
          tier_availability: ["T1", "T2", "T3", "T4"],
          url: p.url,
          title: p.title,
        });
      }

      for (const d of loaded.sqlDrills) {
        if (flagged.has(d.id)) continue;
        result.push({
          id: d.id,
          domain: "sql",
          subskills: [...d.subskills],
          archetype: d.archetype,
          difficulty_elo: d.difficulty_elo,
          par_minutes: d.par_minutes,
          tags: [...d.tags],
          tier_availability: ["T1", "T3"],
          title: d.title,
        });
      }

      for (const c of loaded.coreCsCards) {
        if (flagged.has(c.id)) continue;
        result.push({
          id: c.id,
          domain: "core_cs",
          subskills: [c.subskill_id],
          archetype: c.language === "any" ? "concept" : `lang_${c.language}`,
          difficulty_elo: c.difficulty_elo,
          par_minutes: 5,
          tags: [...c.tags],
          tier_availability: ["T3"],
          title: c.prompt,
        });
      }

      for (const ui of userItems) {
        if (flagged.has(ui.itemId)) continue;
        let statementMd: string | undefined;
        let hints: string[] | undefined;
        if (ui.notes) {
          const sepIdx = ui.notes.indexOf("---HINTS---");
          if (sepIdx >= 0) {
            statementMd = ui.notes.slice(0, sepIdx).trim();
            hints = ui.notes
              .slice(sepIdx + "---HINTS---".length)
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => line.replace(/^\d+[.)]\s*/, "").trim())
              .filter(Boolean);
          } else {
            statementMd = ui.notes.trim();
          }
        }
        result.push({
          id: ui.itemId,
          domain: ui.domain,
          subskills: [...ui.subskills],
          archetype: ui.archetype,
          difficulty_elo: ui.difficultyElo,
          par_minutes: ui.parMinutes,
          tags: [...ui.tags],
          tier_availability: ["T1", "T3"],
          title: ui.title,
          ...(ui.url ? { url: ui.url } : {}),
          ...(statementMd ? { statement_md: statementMd } : {}),
          ...(hints && hints.length > 0 ? { hints } : {}),
        });
      }

      return result;
    },
  };
}

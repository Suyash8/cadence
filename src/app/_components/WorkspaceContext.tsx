"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, setCsrfToken } from "./api-client";
import type { SqlDrillSpec } from "./sql-runner-utils";

export interface AuthMeResponse {
  userId: string;
  email: string;
  csrfToken: string;
  profile: {
    id: string;
    email: string;
    target_language: "python" | "cpp" | "java" | "go";
    track_id: string;
    loop_profile_id: string;
    sprint_days: number;
    sprint_daily_minutes: number;
    maintenance_daily_minutes: number;
    timezone: string;
    rollover_hour: number;
    leetcode_username: string | null;
    onboarding_completed: boolean;
  };
}

export interface PlanItemDto {
  item_id: string;
  position?: number;
  subskills: string[];
  block: "recall" | "core" | "verify_remedial" | "timed_stretch";
  badge: "CORE" | "REMEDIAL" | "VERIFY-PROBE" | "FAST-TRACK" | "CARRIED-OVER" | "FSRS-DUE";
  expected_minutes: number;
  difficulty_elo: number;
  completed: boolean;
}

export interface PlanDayDto {
  local_date: string;
  day_number: number;
  phase: "sprint" | "maintenance";
  planned_minutes: number;
  completed_minutes: number;
  throttle_percent: number;
  is_recovery_day: boolean;
  closed: boolean;
  slipped: boolean;
  blocks: Record<string, number>;
  items: PlanItemDto[];
}

export interface PlanTodaySummary {
  sprintDays: number;
  dayNumber: number;
  streakDays: number;
  overallMasteryPct: number | null;
  assessedSkillCount?: number;
  confirmedCount: number;
  totalSkills: number;
}

export interface PlanFsrsCardDto {
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  due_ms: number;
  scheduled_days: number;
  state: string;
}

export interface PlanTodayResponse {
  localDate: string;
  plan: PlanDayDto | null;
  plans: PlanDayDto[];
  cards?: Record<string, PlanFsrsCardDto>;
  carryOver: PlanItemDto[];
  probeQueue: Array<{ id: string; target_subskill_id: string; reason: string }>;
  bridgeRequests: Array<{ prompt_id: string; trigger: string; scope: string }>;
  summary?: PlanTodaySummary;
  recentFailuresBySkill?: Record<string, { tag: string; daysAgo: number }>;
}

export interface CatalogItemDto {
  id: string;
  domain: "dsa" | "sql" | "core_cs";
  title: string;
  url?: string | null;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  tags: string[];
  verified_at: string | null;
  locked?: boolean;
  requiredTier?: "pro" | "elite" | null;
  statement_md?: string;
  hints?: string[];
  starter_code?: Record<string, string>;
  judge_spec?: { entry_fn: string; comparator?: "exact" | "unordered_list" | "unordered_nested" | "float_1e5" };
  test_cases?: Array<{
    name: string;
    args?: unknown[];
    input?: string;
    expected: unknown;
    visibility?: "public" | "hidden";
  }>;
}

export interface DagNodeDto {
  id: string;
  name: string;
  domain: "dsa" | "sql" | "core_cs";
  category: string;
  prerequisites: string[];
  tier?: number;
  locked?: boolean;
  requiredTier?: "pro" | "elite" | null;
}

export interface CoreCsCardDto {
  id: string;
  subskill_id: string;
  language: "any" | "python" | "cpp" | "java" | "go";
  difficulty_elo: number;
  prompt: string;
  answer: string;
  key_points: string[];
  tags: string[];
  verified_at: string | null;
  source: string;
}

export interface MachineCodingDto {
  id: string;
  title: string;
  excluded_from_mastery: true;
  summary: string;
  functional_requirements: string[];
  non_functional_requirements: string[];
  design_checklist: string[];
  edge_cases: string[];
}

export interface CatalogPayload {
  entitlementTier?: "starter" | "pro" | "elite";
  dagNodes: DagNodeDto[];
  items: CatalogItemDto[];
  sqlDrills: SqlDrillSpec[];
  coreCsCards: CoreCsCardDto[];
  machineCodingSpecs: MachineCodingDto[];
  flaggedItemIds: string[];
  tracks: Array<{ id: string; name: string; description: string }>;
  loopProfiles: Array<{ id: string; name: string; description: string }>;
}

export interface BootstrapResponse extends AuthMeResponse {
  stateVersion?: number;
  skillBlobBase64?: string | null;
  mlWeightsBase64?: string | null;
  learningProfile?: {
    startingFloorBand: number;
    explanationDepth: "concise" | "step_by_step";
    targetCompanyCode: number;
  };
  dashboard?: {
    streakDays: number;
    confirmedCount: number;
    overallMasteryPct: number;
    todayPlan: unknown;
    recentFailures: Record<string, unknown>;
  };
  catalogVersion?: string;
}

interface WorkspaceContextValue {
  me: AuthMeResponse | null;
  bootstrapMeta: Pick<
    BootstrapResponse,
    "stateVersion" | "skillBlobBase64" | "learningProfile" | "dashboard" | "catalogVersion"
  > | null;
  authLoading: boolean;
  catalog: CatalogPayload | null;
  catalogItemMap: Map<string, CatalogItemDto>;
  skillNameMap: Map<string, string>;
  planToday: PlanTodayResponse | null;
  planLoading: boolean;
  profileCache: unknown;
  practiceCache: unknown;
  bridgeCache: unknown;
  setProfileCache: (data: unknown) => void;
  setPracticeCache: (data: unknown) => void;
  setBridgeCache: (data: unknown) => void;
  refreshMe: () => Promise<AuthMeResponse | null>;
  refreshCatalog: () => Promise<CatalogPayload | null>;
  refreshPlan: () => Promise<PlanTodayResponse | null>;
  refreshAll: () => Promise<void>;
  optimisticCompletePlanItem: (itemId: string) => void;
  optimisticFlagItem: (itemId: string) => void;
  updateMeProfile: (patch: Partial<AuthMeResponse["profile"]>) => void;
  clearWorkspace: () => void;
  developerMode: boolean;
  setDeveloperMode: (enabled: boolean) => void;
  openCommandPalette: () => void;
  openShortcuts: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  }
  return ctx;
}

export function WorkspaceProvider({
  children,
  onOpenCommandPalette,
  onOpenShortcuts,
  onAuthFailure,
  onNeedsOnboarding,
}: {
  children: ReactNode;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  onAuthFailure: () => void;
  onNeedsOnboarding: () => void;
}) {
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [bootstrapMeta, setBootstrapMeta] = useState<WorkspaceContextValue["bootstrapMeta"]>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [planToday, setPlanToday] = useState<PlanTodayResponse | null>(null);
  const [planLoading, setPlanLoading] = useState(false);

  const [profileCache, setProfileCache] = useState<unknown>(null);
  const [practiceCache, setPracticeCache] = useState<unknown>(null);
  const [bridgeCache, setBridgeCache] = useState<unknown>(null);
  const [developerMode, setDeveloperModeState] = useState(false);

  useEffect(() => {
    try {
      setDeveloperModeState(window.localStorage.getItem("cadence-dev-mode") === "true");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const setDeveloperMode = useCallback((enabled: boolean) => {
    setDeveloperModeState(enabled);
    try {
      window.localStorage.setItem("cadence-dev-mode", enabled ? "true" : "false");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const authFailRef = useRef(onAuthFailure);
  const needsOnboardRef = useRef(onNeedsOnboarding);
  useEffect(() => {
    authFailRef.current = onAuthFailure;
    needsOnboardRef.current = onNeedsOnboarding;
  }, [onAuthFailure, onNeedsOnboarding]);

  const refreshMe = useCallback(async (): Promise<BootstrapResponse | null> => {
    // Single-roundtrip CQRS bootstrap hydration (< 35ms P95) replacing legacy /api/auth/me waterfall
    const res = await apiFetch<BootstrapResponse>("/api/bootstrap");
    if (!res.ok || !res.data || !res.data.profile) {
      setMe(null);
      setBootstrapMeta(null);
      setAuthLoading(false);
      authFailRef.current();
      return null;
    }
    setCsrfToken(res.data.csrfToken);
    setBootstrapMeta({
      ...(res.data.stateVersion !== undefined ? { stateVersion: res.data.stateVersion } : {}),
      ...(res.data.skillBlobBase64 !== undefined
        ? { skillBlobBase64: res.data.skillBlobBase64 }
        : {}),
      ...(res.data.learningProfile !== undefined
        ? { learningProfile: res.data.learningProfile }
        : {}),
      ...(res.data.dashboard !== undefined ? { dashboard: res.data.dashboard } : {}),
      ...(res.data.catalogVersion !== undefined ? { catalogVersion: res.data.catalogVersion } : {}),
    });
    if (!res.data.profile.onboarding_completed) {
      setMe(res.data);
      setAuthLoading(false);
      needsOnboardRef.current();
      return null;
    }
    setMe(res.data);
    setAuthLoading(false);
    return res.data;
  }, []);

  const refreshCatalog = useCallback(async (): Promise<CatalogPayload | null> => {
    const res = await apiFetch<CatalogPayload>("/api/catalog");
    if (res.ok && res.data) {
      setCatalog(res.data);
      return res.data;
    }
    return null;
  }, []);

  const refreshPlan = useCallback(async (): Promise<PlanTodayResponse | null> => {
    setPlanLoading(true);
    const res = await apiFetch<PlanTodayResponse>("/api/plan/today");
    setPlanLoading(false);
    if (res.ok && res.data) {
      setPlanToday(res.data);
      return res.data;
    }
    return null;
  }, []);

  const refreshAll = useCallback(async (): Promise<void> => {
    await Promise.all([refreshCatalog(), refreshPlan()]);
  }, [refreshCatalog, refreshPlan]);

  // BUG-10: Zero redundant /api/catalog or /api/plan/today calls on warm cache / pre-projected boot
  useEffect(() => {
    let active = true;
    (async () => {
      const boot = await refreshMe();
      if (!active || !boot) return;

      let loadedFromCache = false;
      if (boot.catalogVersion) {
        try {
          const cachedVer = window.localStorage.getItem(`cadence-catalog-ver:${boot.userId}`);
          const cachedRaw = window.localStorage.getItem(`cadence-catalog-json:${boot.userId}`);
          if (cachedVer === boot.catalogVersion && cachedRaw) {
            setCatalog(JSON.parse(cachedRaw) as CatalogPayload);
            loadedFromCache = true;
          }
        } catch {
          loadedFromCache = false;
        }
      }

      const pending: Array<Promise<unknown>> = [];
      if (!loadedFromCache) {
        pending.push(
          refreshCatalog().then((fresh) => {
            if (fresh && boot.catalogVersion) {
              try {
                window.localStorage.setItem(`cadence-catalog-ver:${boot.userId}`, boot.catalogVersion);
                window.localStorage.setItem(`cadence-catalog-json:${boot.userId}`, JSON.stringify(fresh));
              } catch {
                // Ignore localStorage quota errors
              }
            }
          }),
        );
      }

      if (boot.dashboard?.todayPlan) {
        setPlanToday(boot.dashboard.todayPlan as PlanTodayResponse);
      } else {
        pending.push(refreshPlan());
      }

      if (pending.length > 0) {
        await Promise.all(pending);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshMe, refreshCatalog, refreshPlan]);

  const optimisticCompletePlanItem = useCallback((itemId: string) => {
    setPlanToday((prev) => {
      if (!prev || !prev.plan) return prev;
      let addedMinutes = 0;
      const items = prev.plan.items.map((it) => {
        if (it.item_id === itemId && !it.completed) {
          addedMinutes += it.expected_minutes;
          return { ...it, completed: true };
        }
        return it;
      });
      return {
        ...prev,
        plan: {
          ...prev.plan,
          items,
          completed_minutes: Math.min(
            prev.plan.planned_minutes,
            prev.plan.completed_minutes + addedMinutes,
          ),
        },
      };
    });
  }, []);

  const optimisticFlagItem = useCallback((itemId: string) => {
    setCatalog((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.filter((i) => i.id !== itemId),
        sqlDrills: prev.sqlDrills.filter((d) => d.id !== itemId),
        coreCsCards: prev.coreCsCards.filter((c) => c.id !== itemId),
        flaggedItemIds: [...prev.flaggedItemIds, itemId],
      };
    });
  }, []);

  const updateMeProfile = useCallback((patch: Partial<AuthMeResponse["profile"]>) => {
    setMe((prev) => (prev ? { ...prev, profile: { ...prev.profile, ...patch } } : prev));
  }, []);

  const clearWorkspace = useCallback(() => {
    setMe(null);
    setBootstrapMeta(null);
    setCatalog(null);
    setPlanToday(null);
    setProfileCache(null);
    setPracticeCache(null);
    setBridgeCache(null);
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith("cadence-catalog-") || k.startsWith("cadence-bandit-"))) {
          window.localStorage.removeItem(k);
        }
      }
    } catch { /* ignore */ }
  }, []);

  const catalogItemMap = useMemo(() => {
    const map = new Map<string, CatalogItemDto>();
    if (catalog) {
      for (const item of catalog.items) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [catalog]);

  const skillNameMap = useMemo(() => {
    const map = new Map<string, string>();
    if (catalog) {
      for (const node of catalog.dagNodes) {
        map.set(node.id, node.name);
      }
    }
    return map;
  }, [catalog]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      me,
      bootstrapMeta,
      authLoading,
      catalog,
      catalogItemMap,
      skillNameMap,
      planToday,
      planLoading,
      profileCache,
      practiceCache,
      bridgeCache,
      setProfileCache,
      setPracticeCache,
      setBridgeCache,
      refreshMe,
      refreshCatalog,
      refreshPlan,
      refreshAll,
      optimisticCompletePlanItem,
      optimisticFlagItem,
      updateMeProfile,
      clearWorkspace,
      developerMode,
      setDeveloperMode,
      openCommandPalette: onOpenCommandPalette,
      openShortcuts: onOpenShortcuts,
    }),
    [
      me,
      bootstrapMeta,
      authLoading,
      catalog,
      catalogItemMap,
      skillNameMap,
      planToday,
      planLoading,
      profileCache,
      practiceCache,
      bridgeCache,
      refreshMe,
      refreshCatalog,
      refreshPlan,
      refreshAll,
      optimisticCompletePlanItem,
      optimisticFlagItem,
      updateMeProfile,
      clearWorkspace,
      developerMode,
      setDeveloperMode,
      onOpenCommandPalette,
      onOpenShortcuts,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

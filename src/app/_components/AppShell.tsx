"use client";

import type { ReactNode } from "react";
import { WorkspaceSkeleton } from "./Skeleton";
import { useWorkspace, type AuthMeResponse } from "./WorkspaceContext";

export type { AuthMeResponse };

/**
 * Compatibility wrapper for views rendered inside the persistent `(workspace)` layout.
 */
export function AppShell({ children }: { children: (me: AuthMeResponse) => ReactNode }) {
  const { me, authLoading } = useWorkspace();
  if (authLoading || !me) {
    return <WorkspaceSkeleton />;
  }
  return <>{children(me)}</>;
}

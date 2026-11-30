import { useEffect, useState } from "react";

import { agentSettingsApi } from "./agentSettings";

/**
 * The local folder bound to a TAPD project, or `null` while it loads. The same
 * `agent_settings.projects[workspaceId].repoPath` the projects page edits, so a
 * folder set here is a folder agent sessions and worktree tasks can use.
 */
export function useProjectRepoPath(workspaceId: string | null | undefined) {
  const [repoPath, setRepoPath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRepoPath(null);
    if (!workspaceId) return;

    void agentSettingsApi
      .get()
      .then((config) => {
        if (cancelled) return;
        setRepoPath((config.projects?.[workspaceId]?.repoPath ?? "").trim());
      })
      .catch(() => {
        // An unreadable config is the same as an unbound folder for this hint.
        if (!cancelled) setRepoPath("");
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  return repoPath;
}

/**
 * Binds a folder to one project, keeping its name and agent rules. Saving goes
 * through the same command the projects page uses, so both stay in sync.
 */
export async function bindProjectDir(workspaceId: string, path: string) {
  const config = await agentSettingsApi.get();
  const current = config.projects?.[workspaceId];
  return agentSettingsApi.set({
    ...config,
    projects: {
      ...(config.projects ?? {}),
      [workspaceId]: {
        ...(current ?? { repoPath: "", rule: "" }),
        repoPath: path,
      },
    },
  });
}

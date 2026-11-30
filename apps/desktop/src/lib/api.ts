import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { localeTag, t } from "./i18n";

export type AppPaths = {
  dataDir: string;
  logsDir: string;
  capturesDir: string;
  exportsDir: string;
  runtimeFile: string;
  configFile: string;
};

export type AppInfo = {
  version: string;
  paths: AppPaths;
  loggedIn: boolean;
  me: string | null;
  meAvatar: string | null;
  lastWorkspaceId: string | null;
  runtimePort: number | null;
  /** Port and capability of the local media proxy (images/videos). */
  mediaPort: number | null;
  mediaToken: string | null;
  sessionUrl: string | null;
  hiddenWorkspaceIds: string[];
  onboarded: boolean;
};

export type CapturedRequest = {
  id: number;
  ts: string;
  method: string;
  url: string;
  status: number | null;
  contentType: string | null;
  requestBody: string | null;
  responseBody: string | null;
  size: number | null;
  durationMs: number | null;
  error: string | null;
  truncated: boolean;
};

/** Login-page state mirrored from the hidden TAPD webview. */
export type LoginQrState = {
  phase: "loading" | "qr" | "scanned" | "expired" | "error" | "logged_in";
  qrUrl: string | null;
  name: string | null;
  avatarUrl: string | null;
  corp: string | null;
  message: string | null;
};

export type UserProfile = {
  nick: string;
  userId: string;
  company: string;
};

export type Workspace = {
  id: string;
  name: string;
  prettyName: string;
  category: string;
  status: string;
  logoColor: string | null;
  lastVisitedTime: string | null;
  jumpUrl: string | null;
};

export type WorkspaceContext = {
  user: UserProfile;
  workspaces: Workspace[];
};

export type BugQuery = {
  workspaceId: string;
  /** 处理人 nicknames; several match with OR. */
  owners: string[];
  /** Creator (TAPD `reporter`) nickname. */
  creator: string | null;
  statuses: string[];
  priorities: string[];
  severities: string[];
  keyword: string | null;
  modifiedAfter: string | null;
  createdAfter: string | null;
  sortName: string;
  order: string;
  page: number;
  perpage: number;
  confId: string | null;
};

export type BugSummary = {
  id: string;
  shortId: string;
  workspaceId: string;
  title: string;
  status: string;
  statusLabel: string;
  priority: string;
  priorityLabel: string;
  severity: string;
  severityLabel: string;
  owner: string;
  creator: string;
  created: string;
  modified: string;
  due: string;
  iterationId: string;
  iterationName: string;
  module: string;
  versionReport: string;
  storyId: string;
  storyName: string;
  bugUrl: string;
};

export type BugListPage = {
  page: number;
  perpage: number;
  total: number;
  statusMap: Record<string, string>;
  /** Status keys in the workspace's configured workflow order. */
  statusOrder: string[];
  bugs: BugSummary[];
};

export type Comment = {
  id: string;
  author: string;
  created: string;
  descriptionHtml: string;
  plainText: string;
  isDeleted: boolean;
  replies: Comment[];
};

export type Attachment = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  filetype: string;
  owner: string;
  created: string;
  entryId: string;
  videoPoster: string;
  videoOriginFile: string;
  downloadUrl: string;
};

export type MediaKind = "image" | "video" | "file";

/** Resource embedded in the rich-text description or a comment. */
export type MediaRef = {
  url: string;
  kind: MediaKind;
  filenameHint: string;
  /** Size TAPD reported for an inline attachment card; 0 when unknown. */
  size: number;
};

export type ChangeField = {
  field: string;
  before: string;
  after: string;
};

export type ChangeEntry = {
  seq: number;
  time: string;
  author: string;
  kind: string;
  fields: ChangeField[];
};

export type ChangeHistory = {
  total: number;
  changes: ChangeEntry[];
  error: string | null;
};

/** A person who can be picked as owner / developer in a workspace. */
export type WorkspaceMember = {
  nick: string;
  userId: string;
  name: string;
  avatar: string;
};

export type BugTransitionChoice = {
  key: string;
  label: string;
};

export type BugTransitionInfo = {
  currentStatus: string;
  currentLabel: string;
  transitions: BugTransitionChoice[];
};

export type BugTransitionResult = {
  from: string;
  status: string;
  label: string;
  changed: boolean;
};

export type BugTransitionFieldOption = { value: string; label: string };

export type BugTransitionField = {
  name: string;
  label: string;
  htmlType: string;
  value: string;
  required: boolean;
  disabled: boolean;
  options: BugTransitionFieldOption[];
};

export type BugTransitionForm = {
  from: string;
  status: string;
  label: string;
  fields: BugTransitionField[];
};

export type BugDetail = BugSummary & {
  descriptionHtml: string;
  descriptionText: string;
  platform: string;
  os: string;
  testtype: string;
  testphase: string;
  source: string;
  resolution: string;
  resolved: string;
  closed: string;
  reopenTime: string;
  fixer: string;
  de: string;
  te: string;
  participants: string;
  cc: string;
  follower: string;
  releaseName: string;
  workspaceName: string;
  customFields: Record<string, string>;
  comments: Comment[];
  attachments: Attachment[];
  embeddedMedia: MediaRef[];
  changes: ChangeHistory;
};

export type McpClientId =
  | "opencode"
  | "zcode"
  | "claude"
  | "cursor"
  | "codex"
  | "omp"
  | "kimi"
  | "gemini"
  | "qwen";

/** Per-client one-click import status. */
export type McpClientStatus = {
  id: McpClientId;
  /** User-scope config file, when it can be located. */
  path: string | null;
  /** Whether the config already registers tapd-mcp. */
  imported: boolean;
};

export type McpToolInfo = {
  name: string;
  description: string;
  /** `inputSchema` JSON text, parsed by the API docs dialog. */
  schema: string;
};

export type McpConfigInfo = {
  commandPath: string;
  snippet: string;
  transport: string;
  readOnly: boolean;
  tools: McpToolInfo[];
  port: number | null;
  clients: McpClientStatus[];
};

/** User-configurable capability boundary for MCP tool calls. */
export type McpPolicy = {
  writesEnabled: boolean;
  auditEnabled: boolean;
  /** Empty = every project. */
  allowedWorkspaceIds: string[];
  /** Status keys/labels; empty = TAPD workflow decides. */
  allowedStatuses: string[];
};

export type McpAuditEntry = {
  id: string;
  ts: string;
  tool: string;
  client: string;
  decision: "allowed" | "denied" | "error";
  ok: boolean;
  durationMs: number;
  workspaceId: string | null;
  bugId: string | null;
  error: string | null;
  summary: Record<string, unknown>;
};

/** A redacted support bundle written to the local diagnostics directory. */
export type DiagnosticsResult = {
  /** The zip when compression succeeded, otherwise the folder. */
  path: string;
  /** Directory to reveal in Finder. */
  folder: string;
  files: number;
  bytes: number;
  zipped: boolean;
};

/** One phone paired with the desktop companion server. */
export type CompanionDevice = {
  id: string;
  name: string;
  pairedAt: string;
  /** A heartbeat arrived within the last minute. */
  online: boolean;
  lastSeenAt?: string | null;
  /** May manage other devices from the phone. */
  canManage: boolean;
};

/** A locally installed cloudflared binary, detected via the user's PATH. */
export type CloudflaredInfo = {
  installed: boolean;
  path?: string | null;
  version?: string | null;
};

export type CompanionTunnelState = "stopped" | "starting" | "running" | "failed";

/** Quick Tunnel lifecycle; `url` is only set while running. */
export type CompanionTunnel = {
  state: CompanionTunnelState;
  url?: string | null;
  error?: string | null;
  startedAt?: string | null;
};

export type CompanionStatus = {
  enabled: boolean;
  running: boolean;
  requirePairingCode: boolean;
  /** Paired phones may edit project text files (default false). */
  allowFileWrite: boolean;
  port?: number;
  lanIp?: string | null;
  devices: CompanionDevice[];
  cloudflared: CloudflaredInfo;
  tunnel: CompanionTunnel;
};

/** Where the pairing QR points: the public tunnel (default) or LAN (test). */
export type PairingMode = "lan" | "tunnel";

/** One-time pairing code: single use, no time-based expiry. */
export type PairingCode = {
  code: string;
  url: string;
};

export type OpenMediaMode = "file" | "browser" | "reveal" | "path";

export type DirEntryInfo = { name: string; path: string };

/** One folder level for the folder picker. */
export type DirListing = {
  path: string;
  parent: string | null;
  entries: DirEntryInfo[];
};

/** One selectable "open with" app. `icon` is a data URL when available. */
export type OpenTarget = {
  id: string;
  label: string;
  icon: string | null;
};

export type OpenTargetSet = {
  selected: string;
  targets: OpenTarget[];
};

export type ExportResult = {
  dir: string;
  bugJson: string;
  assetCount: number;
  downloadedBytes: number;
  warnings: string[];
};

/**
 * One `export://progress` frame. `fetch` = reading the bug from TAPD, `media` =
 * downloading file `index` of `total` (`length` is 0 when TAPD omitted it).
 */
export type ExportProgress = {
  workspaceId: string;
  bugId: string;
  phase: "fetch" | "media";
  index: number;
  total: number;
  filename: string;
  bytes: number;
  length: number;
};

export const api = {
  appInfo: () => invoke<AppInfo>("app_info"),
  sessionShow: () => invoke<void>("session_show"),
  loginState: () => invoke<LoginQrState>("session_login_state"),
  reloadLogin: () => invoke<void>("session_reload_login"),
  cacheAvatar: (avatarUrl: string) =>
    invoke<void>("session_cache_avatar", { avatarUrl }),
  logout: () => invoke<void>("session_logout"),
  captures: () => invoke<CapturedRequest[]>("capture_snapshot"),
  clearCaptures: () => invoke<void>("capture_clear"),
  exportCaptures: (targetDir?: string | null) =>
    invoke<string>("capture_export", { targetDir: targetDir ?? null }),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  /** Opens the containing folder with the item selected (Finder reveal). */
  revealPath: (path: string) => invoke<void>("reveal_path", { path }),
  /** One local image as a `data:` URL, for inline previews. */
  imageDataUrl: (path: string) => invoke<string>("image_data_url", { path }),
  /** One prompt attachment (dsh's content-addressed store) as a `data:` URL. */
  attachmentImage: (attachmentId: string, mediaType: string) =>
    invoke<string>("dsh_attachment_image", { attachmentId, mediaType }),
  /** Opens a local file with the saved "打开方式" app for `kind`. */
  openFile: (path: string, kind?: string, target?: string) =>
    invoke<void>("open_file", {
      path,
      kind: kind ?? null,
      target: target ?? null,
    }),
  /** Opens a bound project folder in the saved editor (or `target`). */
  openDirectory: (path: string, target?: string) =>
    invoke<void>("open_directory", { path, target: target ?? null }),
  listDirs: (path?: string) => invoke<DirListing>("list_dirs", { path: path ?? null }),
  openMedia: (url: string, mode: OpenMediaMode, kind?: string, target?: string) =>
    invoke<string>("open_media", {
      url,
      mode,
      kind: kind ?? null,
      target: target ?? null,
    }),
  openTargets: (kind: string) => invoke<OpenTargetSet>("open_targets", { kind }),
  setOpenTarget: (kind: string, id: string) =>
    invoke<void>("set_open_target", { kind, id }),
  workspaceContext: () => invoke<WorkspaceContext>("workspace_context"),
  bugList: (query: BugQuery, observe = false) =>
    invoke<BugListPage>("bug_list", { query, observe }),
  bugDetail: (workspaceId: string, bugId: string) =>
    invoke<BugDetail>("bug_detail", { workspaceId, bugId }),
  /** Summary fields only: the 处理中 list does not need history/description. */
  bugSummary: (workspaceId: string, bugId: string) =>
    invoke<BugSummary>("bug_summary", { workspaceId, bugId }),
  workspaceMembers: (workspaceId: string) =>
    invoke<WorkspaceMember[]>("workspace_members", { workspaceId }),
  bugAddComment: (workspaceId: string, bugId: string, comment: string) =>
    invoke<void>("bug_add_comment", { workspaceId, bugId, comment }),
  bugUpdateField: (
    workspaceId: string,
    bugId: string,
    field: string,
    value: string,
    /** `true` for "认领": the assignment is our own write, no notification. */
    claim = false,
  ) => invoke<void>("bug_update_field", { workspaceId, bugId, field, value, claim }),
  bugTransitions: (workspaceId: string, bugId: string) =>
    invoke<BugTransitionInfo>("bug_transitions", { workspaceId, bugId }),
  bugTransitionForm: (workspaceId: string, bugId: string, status: string) =>
    invoke<BugTransitionForm>("bug_transition_form", { workspaceId, bugId, status }),
  bugTransition: (
    workspaceId: string,
    bugId: string,
    status: string,
    fields?: Record<string, string>,
  ) =>
    invoke<BugTransitionResult>("bug_transition", {
      workspaceId,
      bugId,
      status,
      fields: fields ?? null,
    }),
  exportBug: (workspaceId: string, bugId: string, workspaceName: string | null) =>
    invoke<ExportResult>("export_bug", { workspaceId, bugId, workspaceName }),
  setCurrentUser: (nick: string) =>
    invoke<void>("set_current_user", { nick }),
  /** Grows the window to `minWidth` (leftwards) if the detail panel needs room. */
  ensureWindowWidth: (minWidth: number) =>
    invoke<number>("ensure_window_width", { minWidth }),
  setLastWorkspace: (workspaceId: string) =>
    invoke<void>("set_last_workspace", { workspaceId }),
  setHiddenWorkspaces: (ids: string[]) =>
    invoke<void>("set_hidden_workspaces", { ids }),
  mcpConfig: () => invoke<McpConfigInfo>("mcp_config"),
  completeOnboarding: () => invoke<void>("complete_onboarding"),
  resetOnboarding: () => invoke<void>("reset_onboarding"),
  mcpPolicyGet: () => invoke<McpPolicy>("mcp_policy_get"),
  mcpPolicySet: (policy: McpPolicy) =>
    invoke<McpPolicy>("mcp_policy_set", { policy }),
  mcpAuditList: (limit?: number) =>
    invoke<McpAuditEntry[]>("mcp_audit_list", { limit: limit ?? null }),
  mcpAuditClear: () => invoke<void>("mcp_audit_clear"),
  mcpAuditExport: () => invoke<string>("mcp_audit_export"),
  exportDiagnostics: (targetDir?: string | null) =>
    invoke<DiagnosticsResult>("export_diagnostics", {
      targetDir: targetDir ?? null,
    }),
  /** Wipes the app data directory and restarts the app. */
  clearAppData: () => invoke<void>("clear_app_data"),
};

/** Mobile companion server: status, enablement, tunnel and pairing. */
export const companionApi = {
  status: () => invoke<CompanionStatus>("companion_status"),
  setRequireCode: (require: boolean) =>
    invoke<void>("companion_set_require_code", { require }),
  /** Toggles phone-side text editing; off by default. */
  setFileWrite: (allow: boolean) =>
    invoke<void>("companion_set_file_write", { allow }),
  setEnabled: (enabled: boolean) =>
    invoke<void>("companion_set_enabled", { enabled }),
  /** `tunnel` needs a live Quick Tunnel URL; `lan` is the test fallback. */
  pairingCode: (mode: PairingMode = "lan") =>
    invoke<PairingCode>("companion_pairing_code", { mode }),
  unpair: (deviceId: string) => invoke<void>("companion_unpair", { deviceId }),
  /** Toggles whether a phone may manage other paired devices. */
  setDeviceManage: (deviceId: string, canManage: boolean) =>
    invoke<void>("companion_set_device_manage", { deviceId, canManage }),
  /** Re-detects cloudflared (after the user installs it). */
  cloudflaredCheck: () => invoke<CloudflaredInfo>("companion_cloudflared_check"),
  tunnelStart: () => invoke<CompanionTunnel>("companion_tunnel_start"),
  tunnelStop: () => invoke<CompanionTunnel>("companion_tunnel_stop"),
};

export const onSessionChanged = (callback: () => void): Promise<UnlistenFn> =>
  listen("session://changed", () => callback());

let mediaBase: string | null = null;

const buildMediaBase = (port: number, token: string): string =>
  `http://127.0.0.1:${port}/media?token=${encodeURIComponent(token)}&url=`;

/** Remembers the media proxy base URL once `app_info` has been loaded. */
export const setMediaEndpoint = (
  info: Pick<AppInfo, "mediaPort" | "mediaToken">,
): void => {
  mediaBase =
    info.mediaPort && info.mediaToken
      ? buildMediaBase(info.mediaPort, info.mediaToken)
      : null;
};

/**
 * Fetches the media proxy endpoint on demand. `app_info` can be read before the
 * loopback server has written its runtime info, which would leave every
 * thumbnail/preview without a URL.
 */
export const ensureMediaEndpoint = async (): Promise<void> => {
  if (mediaBase) return;
  try {
    const endpoint = await invoke<{ port: number; token: string }>("media_endpoint");
    mediaBase = buildMediaBase(endpoint.port, endpoint.token);
  } catch {
    // The server is still starting; the next open will retry.
  }
};

/**
 * Local proxy URL for a TAPD resource. The main window has no tapd.cn cookies,
 * so images/videos are served by the app's loopback media proxy.
 */
export const mediaSrc = (url: string): string | undefined =>
  mediaBase ? `${mediaBase}${encodeURIComponent(url)}` : undefined;

/**
 * Avatar URL for `<img>`: TAPD-hosted avatars need the session cookie, so they
 * go through the media proxy. WeCom/CDN avatars are public and load directly.
 */
export const avatarSrc = (url: string | null | undefined): string | undefined => {
  const trimmed = url?.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\/(?:[^/]*\.)?tapd\.cn(?::\d+)?(?:\/|$)/i.test(trimmed)) {
    return mediaSrc(trimmed) ?? trimmed;
  }
  return trimmed;
};

export const formatBytes = (bytes: number | null | undefined): string => {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export const relativeTime = (iso: string): string => {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return iso;
  const delta = Date.now() - timestamp;
  if (delta < 60_000) {
    return t("bugs.secondsAgo", { n: Math.max(1, Math.round(delta / 1000)) });
  }
  if (delta < 3_600_000) {
    return t("bugs.minutesAgo", { n: Math.round(delta / 60_000) });
  }
  if (delta < 86_400_000) {
    return t("bugs.hoursAgo", { n: Math.round(delta / 3_600_000) });
  }
  if (delta < 30 * 86_400_000) {
    return t("bugs.daysAgo", { n: Math.round(delta / 86_400_000) });
  }
  return new Date(timestamp).toLocaleString(localeTag(), { hour12: false });
};

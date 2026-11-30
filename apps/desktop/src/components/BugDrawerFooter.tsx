import { Download, UserPlus } from "lucide-react";

import type { BugDetail, ExportProgress, ExportResult } from "../lib/api";
import { formatBytes } from "../lib/format";
import { t } from "../lib/i18n";
import { EnqueueControl } from "../agent/EnqueuePopover";
import { Button } from "./ui";

type Props = {
  detail: BugDetail;
  mine: boolean;
  /** The single write action currently in flight (claim/comment/field/status). */
  busy: string | null;
  exporting: boolean;
  /** Latest progress frame while `exporting`; a static spinner otherwise. */
  exportProgress: ExportProgress | null;
  lastExport: ExportResult | null;
  onOpenPath: (path: string) => void;
  onCopy: (text: string) => void;
  onClaim: () => void;
  onExport: (detail: BugDetail) => void;
};

/** Sticky action footer: last export, claim, Agent hand-over and bug.json export. */
export function BugDrawerFooter(props: Props) {
  const {
    detail,
    mine,
    busy,
    exporting,
    exportProgress,
    lastExport,
    onOpenPath,
    onCopy,
    onClaim,
    onExport,
  } = props;

  // A large attachment can take minutes; the label then says which file and
  // how far it got, so the button never reads as a dead spinner.
  const exportLabel = !exporting
    ? t("bugs.export")
    : !exportProgress
      ? t("bugs.exporting")
      : exportProgress.phase === "fetch"
        ? t("bugs.exportFetching")
        : t("bugs.exportingItem", {
            index: String(exportProgress.index),
            total: String(exportProgress.total),
            size: formatBytes(exportProgress.bytes),
          });
  const exportTitle =
    exporting && exportProgress?.phase === "media" && exportProgress.filename
      ? exportProgress.length > 0
        ? `${exportProgress.filename} · ${formatBytes(exportProgress.bytes)} / ${formatBytes(exportProgress.length)}`
        : `${exportProgress.filename} · ${formatBytes(exportProgress.bytes)}`
      : undefined;

  return (
    <div data-component="BugDrawerFooter" className="shrink-0 border-t border-slate-100 bg-surface px-4 py-3">
      {lastExport ? (
        <div className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-ui-xs leading-4 text-emerald-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-normal">
              {t("bugs.exported", {
                count: lastExport.assetCount,
                size: formatBytes(lastExport.downloadedBytes),
              })}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenPath(lastExport.dir)}
                className="rounded border border-emerald-300 bg-surface px-1.5 py-0.5"
              >
                {t("bugs.openFolder")}
              </button>
              <button
                type="button"
                onClick={() => onCopy(lastExport.bugJson)}
                className="rounded border border-emerald-300 bg-surface px-1.5 py-0.5"
              >
                {t("bugs.copyPath")}
              </button>
            </div>
          </div>
          <div className="mt-0.5 truncate font-mono text-emerald-700" title={lastExport.bugJson}>
            {lastExport.bugJson}
          </div>
          {lastExport.warnings.length > 0 ? (
            <div className="mt-1 truncate text-amber-700" title={lastExport.warnings.join("；")}>
              {lastExport.warnings.length > 1
                ? t("bugs.warningsMore", {
                    first: lastExport.warnings[0],
                    count: lastExport.warnings.length,
                  })
                : lastExport.warnings[0]}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!mine ? (
          <Button
            size="sm"
            variant="primary"
            icon={<UserPlus size={13} />}
            loading={busy === "claim"}
            disabled={busy !== null && busy !== "claim"}
            onClick={onClaim}
          >
            {t("bugs.claim")}
          </Button>
        ) : (
          <EnqueueControl
            target={{
              kind: "bug",
              workspaceId: detail.workspaceId,
              bugId: detail.id,
              title: detail.title,
            }}
            variant="primary"
          />
        )}
        <Button
          size="sm"
          variant="secondary"
          icon={<Download size={13} />}
          loading={exporting}
          title={exportTitle}
          className="tabular-nums"
          onClick={() => onExport(detail)}
        >
          {exportLabel}
        </Button>
      </div>
    </div>
  );
}

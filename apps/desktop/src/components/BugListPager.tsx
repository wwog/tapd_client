import type { Dispatch, SetStateAction } from "react";
import { ChevronLeft, ChevronRight, FolderPlus, RefreshCw } from "lucide-react";
import clsx from "clsx";

import type { BugListPage } from "../lib/api";
import { t } from "../lib/i18n";
import { Button } from "./ui";

/** Bottom pager; hidden while the list is empty (unless a hint is due). */
export function BugListPager(props: {
  page: BugListPage | null;
  pageNo: number;
  loading: boolean;
  onRefresh: () => void;
  onPageChange: Dispatch<SetStateAction<number>>;
  /** The project has no local folder bound; the status bar offers to set one. */
  missingDir?: boolean;
  onSetDir?: () => void;
}) {
  const { page, pageNo, loading, onRefresh, onPageChange, missingDir, onSetDir } =
    props;
  const hasRows = page !== null && page.total > 0;
  if (!hasRows && !missingDir) return null;

  const totalPages = hasRows
    ? Math.max(1, Math.ceil(page.total / Math.max(1, page.perpage)))
    : 1;

  return (
    <div data-component="BugListPager" className="flex shrink-0 items-center justify-between border-t border-border bg-surface px-5 py-2.5 text-ui-sm text-slate-500">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          title={t("bugs.refreshList")}
          aria-label={t("bugs.refreshList")}
          onClick={onRefresh}
          className={clsx(
            "shrink-0 text-slate-400 transition hover:text-slate-700",
            loading && "pointer-events-none animate-spin",
          )}
        >
          <RefreshCw size={13} />
        </button>
        {hasRows ? (
          <span className="tabular-nums">
            {t("bugs.pager.summary", {
              page: pageNo,
              total: totalPages,
              count: page.total,
            })}
          </span>
        ) : null}
        {missingDir && onSetDir ? (
          <button
            type="button"
            onClick={onSetDir}
            title={t("bugs.projectDir.hint")}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-ui-xs text-amber-700 transition hover:bg-amber-100"
          >
            <FolderPlus size={11} />
            {t("bugs.projectDir.set")}
          </button>
        ) : null}
      </div>
      {/* A single page has nothing to page through: the buttons would only
          ever render disabled. */}
      {hasRows && totalPages > 1 ? (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={pageNo <= 1 || loading}
            onClick={() => onPageChange((current) => Math.max(1, current - 1))}
            icon={<ChevronLeft size={13} />}
          >
            {t("bugs.pager.previous")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pageNo >= totalPages || loading}
            onClick={() => onPageChange((current) => Math.min(totalPages, current + 1))}
          >
            {t("bugs.pager.next")}
            <ChevronRight size={13} />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

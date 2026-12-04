import { ReviewerShell, ReviewerQueue } from "./ReviewerWorkspace";
import { reportMetrics } from "./reportMetrics";
import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Eye,
  FileText,
  Filter,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  Loader,
  LogIn,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Send,
  Settings2,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import PdfAnnotationReview from "./PdfAnnotationReview";

import { InteractionStatus } from "@azure/msal-browser";

import { useIsAuthenticated, useMsal } from "@azure/msal-react";

import { getUserRoles, loginRequest } from "./auth";

import { memoApi } from "./api";

import Toast from "./Toast";

import ActivitySessionGuard from "./ActivitySessionGuard";

// Memo presentation and deadline helpers.
const isClosed = (memo) => ["APPROVED", "DECLINED"].includes(memo.status);

const sentenceCase = (value = "") =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase());

const statusLabel = (status) =>
  ({
    SECRETARIAT_REVIEW: "Legal review",
    AWAITING_ROUTE: "Awaiting route",
    PENDING_ROUTE_STEP: "Committee review",
    RETURNED_TO_ORIGINATOR: "Returned for changes",
    BOARD_REVIEW: "Board review",
  })[status] || sentenceCase(status);

const formatDate = (value) =>
  value && Number.isFinite(new Date(value).getTime())
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(value))
    : "Not set";

const workflowHidden = (memo, viewerEmail, secretariat) =>
  !secretariat &&
  memo.hideWorkflowFromOwner &&
  memo.ownerEmail?.toLowerCase() === viewerEmail?.toLowerCase();

const currentStage = (memo) => {
  if (isClosed(memo)) return "Complete";
  if (memo.status === "SECRETARIAT_REVIEW") return "Secretariat";
  if (memo.status === "AWAITING_ROUTE") return "Not assigned";
  if (memo.status === "RETURNED_TO_ORIGINATOR") return "Originator";
  if (memo.status === "BOARD_REVIEW") return "Board";
  return (
    memo.route?.find((step) => ["ACTIVE", "DEFERRED"].includes(step.status))
      ?.targetName || statusLabel(memo.status)
  );
};

function deadline(memo, now = Date.now()) {
  if (isClosed(memo))
    return {
      tone: "neutral",
      label: "Completed",
      date: memo.closedAt || memo.dueAt,
    };
  const due = new Date(memo.dueAt || "").getTime();
  if (!Number.isFinite(due))
    return { tone: "neutral", label: "No deadline", date: null };
  const days = Math.max(1, Math.ceil(Math.abs(due - now) / 86400000));
  if (due < now)
    return {
      tone: "danger",
      label: `Overdue ${days} day${days === 1 ? "" : "s"}`,
      date: memo.dueAt,
    };
  const started = new Date(memo.stageStartedAt || "").getTime();
  const atRisk =
    Number.isFinite(started) &&
    (now - started) / Math.max(1, due - started) >= 0.7;
  return {
    tone: atRisk ? "warning" : "success",
    label: `${atRisk ? "At risk · " : ""}${days === 1 ? "Due within a day" : `${days} days left`}`,
    date: memo.dueAt,
  };
}

function attentionPriority(memo, now = Date.now()) {
  if (isClosed(memo)) return Infinity;
  const due = new Date(memo.dueAt || "").getTime();
  if (due < now) return 0;
  if (memo.status === "RETURNED_TO_ORIGINATOR") return 1;
  if (memo.attachmentPending) return 2;
  return due <= now + 7 * 86400000 ? 3 : Infinity;
}

function attentionMemos(memos, now = Date.now()) {
  return [...new Map(memos.map((memo) => [memo.reference, memo])).values()]
    .filter((memo) => Number.isFinite(attentionPriority(memo, now)))
    .sort(
      (left, right) =>
        attentionPriority(left, now) - attentionPriority(right, now) ||
        new Date(left.dueAt || 8640000000000000) -
          new Date(right.dueAt || 8640000000000000),
    );
}

function approvedThisMonth(memo, now = new Date()) {
  return (
    memo.status === "APPROVED" &&
    new Date(memo.closedAt).getTime() >=
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
}

// Portal navigation and unsaved-change protection.
const viewPaths = {
  dashboard: "/",
  memos: "/memos",
  mine: "/my-submissions",
  reports: "/reports",
  directory: "/committees",
  settings: "/reminders",
};

const readLocation = () => ({
  pathname: window.location.pathname.replace(/\/$/, "") || "/",
  search: window.location.search,
  state: window.history.state || {},
});

const memoReference = (pathname) => {
  const match = pathname.match(/^\/memos\/([^/]+)$/);
  try {
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

function usePortalNavigation({ canViewAll, secretariat }) {
  const [location, setLocation] = useState(readLocation);
  const [pending, setPending] = useState(null);
  const current = useRef(location);
  const blocker = useRef(() => false);
  const restoring = useRef(false);
  const afterRestore = useRef(null);
  const bypassPop = useRef(false);
  current.current = location;

  useEffect(() => {
    if (!Number.isInteger(window.history.state?.portalIndex)) {
      window.history.replaceState(
        { ...window.history.state, portalIndex: 0 },
        "",
      );
      current.current = readLocation();
      setLocation(current.current);
    }
    const onPop = () => {
      if (restoring.current) {
        restoring.current = false;
        const proceed = afterRestore.current;
        afterRestore.current = null;
        proceed?.();
        return;
      }
      const next = readLocation();
      const delta =
        (next.state.portalIndex ?? 0) -
        (current.current.state.portalIndex ?? 0);
      if (!bypassPop.current && blocker.current() && delta) {
        restoring.current = true;
        window.history.go(-delta);
        setPending({
          run: () => {
            const proceed = () => {
              bypassPop.current = true;
              window.history.go(delta);
            };
            if (restoring.current) afterRestore.current = proceed;
            else proceed();
          },
        });
        return;
      }
      bypassPop.current = false;
      current.current = next;
      setLocation(next);
      window.requestAnimationFrame(() =>
        window.scrollTo({ top: next.state.scrollY || 0 }),
      );
    };
    const onUnload = (event) => {
      if (blocker.current()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  const navigate = useCallback((href, options = {}) => {
    const commit = () => {
      const previous = readLocation();
      window.history.replaceState(
        { ...previous.state, scrollY: window.scrollY },
        "",
      );
      const state = {
        ...(options.replace ? previous.state : {}),
        ...options.state,
        portalIndex:
          (previous.state.portalIndex || 0) + (options.replace ? 0 : 1),
      };
      window.history[options.replace ? "replaceState" : "pushState"](
        state,
        "",
        href,
      );
      const next = readLocation();
      current.current = next;
      setLocation(next);
      if (!options.preserveScroll)
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: 0 });
          document
            .getElementById("main-content")
            ?.focus({ preventScroll: true });
        });
    };
    if (!options.force && blocker.current()) setPending({ run: commit });
    else commit();
  }, []);

  const reference = memoReference(location.pathname);
  const requestedView = Object.entries(viewPaths).find(
    ([, path]) => path === location.pathname,
  )?.[0];
  const fallback = canViewAll ? "memos" : "mine";
  let active = reference
    ? location.state.returnTo?.active || fallback
    : location.pathname === "/committee-docket" ? fallback : requestedView || "dashboard";
  if (!canViewAll && ["memos", "reports"].includes(active))
    active = "mine";
  if (!secretariat && ["directory", "settings"].includes(active))
    active = "dashboard";
  const openMemo = (ref) =>
    navigate(`/memos/${encodeURIComponent(ref)}`, {
      state: {
        returnTo: { href: `${location.pathname}${location.search}`, active },
        fromIndex: location.state.portalIndex,
      },
    });
  const goBack = () => {
    if (location.state.returnTo && Number.isInteger(location.state.fromIndex))
      window.history.back();
    else navigate(viewPaths[fallback]);
  };
  const setActive = (view) => navigate(viewPaths[view] || "/");
  const confirmLeave = () => {
    const task = pending;
    setPending(null);
    task?.run();
  };
  return {
    location,
    reference,
    active,
    navigate,
    openMemo,
    goBack,
    setActive,
    blocker,
    pending,
    confirmLeave,
    cancelLeave: () => setPending(null),
  };
}

// Modal.
function Modal({
  title,
  titleId,
  description,
  onClose,
  busy = false,
  closeDisabled = false,
  role = "dialog",
  className = "",
  actions,
  children,
}) {
  return (
    <div className="modal-bg">
      <section
        className={`modal ${className}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? `${titleId}-description` : undefined}
        aria-busy={busy}
      >
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && (
              <p id={`${titleId}-description`} className="modal-description">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            className="icon"
            aria-label={`Close ${title}`}
            disabled={closeDisabled}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </section>
    </div>
  );
}

// EditorDialog.
function EditorDialog({
  dirty,
  busy,
  onDirtyChange,
  onClose,
  children,
  ...props
}) {
  const [confirmClose, setConfirmClose] = useState(false);
  useEffect(() => {
    onDirtyChange?.(dirty || busy);
    return () => onDirtyChange?.(false);
  }, [dirty, busy, onDirtyChange]);
  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };
  return (
    <>
      <Modal
        {...props}
        busy={busy}
        closeDisabled={busy}
        onClose={requestClose}
        actions={
          <>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={requestClose}
            >
              Cancel
            </button>
            {props.actions}
          </>
        }
      >
        <fieldset className="editor-fields" disabled={busy}>
          {children}
        </fieldset>
      </Modal>
      {confirmClose && (
        <Modal
          title="Discard changes?"
          titleId={`${props.titleId}-discard`}
          role="alertdialog"
          className="compact"
          onClose={() => setConfirmClose(false)}
          actions={
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmClose(false)}
              >
                Keep editing
              </button>
              <button type="button" className="danger-button" onClick={onClose}>
                Discard changes
              </button>
            </>
          }
        >
          <p className="dialog-copy">Your unsaved changes will be lost.</p>
        </Modal>
      )}
    </>
  );
}

// DialogManager.
function DialogManager() {
  useEffect(() => {
    let active = null;
    let outside = document.activeElement;
    const returnTo = new WeakMap();
    const isolated = new Map();
    const restoreBackground = () => {
      isolated.forEach((value, element) => {
        if (value === null) element.removeAttribute("inert");
        else element.setAttribute("inert", value);
      });
      isolated.clear();
    };
    const isolateBackground = (dialog) => {
      restoreBackground();
      // A dialog may live inside the workspace: disable sibling branches,
      // never an ancestor that also contains the active dialog.
      let branch = dialog;
      while (branch?.parentElement) {
        for (const sibling of branch.parentElement.children) {
          if (
            sibling === branch ||
            ["SCRIPT", "STYLE", "LINK"].includes(sibling.tagName)
          )
            continue;
          isolated.set(sibling, sibling.getAttribute("inert"));
          sibling.setAttribute("inert", "");
        }
        if (branch.parentElement === document.body) break;
        branch = branch.parentElement;
      }
    };
    const controls = (dialog) =>
      [
        ...dialog.querySelectorAll(
          'button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
        ),
      ].filter((element) => {
        if (element.closest("[hidden]")) return false;
        const disclosure = element.closest("details:not([open])");
        return !disclosure || element === disclosure.querySelector("summary");
      });
    const focusDialog = (dialog) => {
      const heading = dialog.querySelector("h2");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      } else controls(dialog)[0]?.focus();
    };
    const sync = () => {
      const next =
        [...document.querySelectorAll('[aria-modal="true"]')]
          .filter((dialog) => !dialog.closest("[hidden]"))
          .at(-1) || null;
      if (next === active) {
        if (active) isolateBackground(active);
        return;
      }
      const previous = active;
      active = next;
      document.body.classList.toggle("dialog-open", !!next);
      if (next) {
        if (!returnTo.has(next))
          returnTo.set(
            next,
            previous?.contains(document.activeElement)
              ? document.activeElement
              : outside,
          );
        isolateBackground(next);
        const target = previous && returnTo.get(previous);
        if (
          previous &&
          !previous.isConnected &&
          target?.isConnected &&
          next.contains(target)
        )
          target.focus({ preventScroll: true });
        else if (!next.contains(document.activeElement)) focusDialog(next);
      } else {
        restoreBackground();
        const target = previous && returnTo.get(previous);
        if (target?.isConnected) target.focus({ preventScroll: true });
      }
    };
    const onFocus = (event) => {
      if (!active) outside = event.target;
      else if (!active.contains(event.target)) focusDialog(active);
    };
    const onKey = (event) => {
      if (!active) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const close = [
          ...active.querySelectorAll("button:not(:disabled)"),
        ].find(
          (button) =>
            /^Close/.test(button.getAttribute("aria-label") || "") ||
            /^(Cancel|Keep editing)$/.test(button.textContent.trim()),
        );
        close?.click();
      }
      if (event.key !== "Tab") return;
      const items = controls(active),
        first = items[0],
        last = items.at(-1);
      if (!items.length) {
        event.preventDefault();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !items.includes(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !items.includes(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-modal", "hidden"],
    });
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKey, true);
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKey, true);
      restoreBackground();
      document.body.classList.remove("dialog-open");
    };
  }, []);
  return null;
}

// FileDropzone.
function FileDropzone({
  title,
  description,
  inputRef,
  multiple = false,
  accept,
  disabled = false,
  dragging = false,
  onFiles,
  onDrop,
  onDragEnter,
  onDragLeave,
  children,
}) {
  const localInput = useRef(null);
  const ref = inputRef || localInput;
  const id = useId();
  const selection = Children.toArray(children);
  return (
    <div
      className={`memo-pdf-dropzone file-dropzone${dragging ? " dragging" : ""}`}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (onDrop) onDrop(event);
        else onFiles(event.dataTransfer.files);
      }}
    >
      <input
        className="file-dropzone-input"
        type="file"
        hidden
        ref={ref}
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-label={`${title} files`}
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        className="file-dropzone-trigger"
        disabled={disabled}
        aria-describedby={`${id}-help`}
        onClick={() => ref.current?.click()}
      >
        <Upload size={24} aria-hidden="true" />
        <strong>{title}</strong>
        <span>Choose files or drag and drop</span>
        <small id={`${id}-help`}>{description}</small>
      </button>
      {selection.length > 0 && (
        <div className="file-dropzone-selection">{selection}</div>
      )}
    </div>
  );
}

// MemoTable.
function StatusBadge({ status }) {
  const tone =
    status === "APPROVED"
      ? "success"
      : status === "DECLINED"
        ? "danger"
        : ["DEFERRED", "RETURNED_TO_ORIGINATOR"].includes(status)
          ? "warning"
          : "neutral";
  return <span className={`badge ${tone}`}>{statusLabel(status)}</span>;
}

function DeadlineGuide({ onOpen }) {
  return (
    <button
      type="button"
      className="column-guide"
      aria-label="Deadline guide"
      title="Deadline guide"
      onClick={onOpen}
    >
      <HelpCircle size={16} aria-hidden="true" />
    </button>
  );
}

function DeadlineGuideDialog({ onClose }) {
  return (
    <Modal
      title="Deadline guide"
      titleId="deadline-guide-title"
      description="Review timing is measured against each memo's configured deadline."
      className="compact deadline-guide-modal"
      onClose={onClose}
    >
      <div className="deadline-guide-states">
        <div>
          <span className="guide-dot success" />
          <div>
            <h3>On track</h3>
            <p>Less than 70% of the available review time has been used.</p>
          </div>
        </div>
        <div>
          <span className="guide-dot warning" />
          <div>
            <h3>At risk</h3>
            <p>
              70–99% of the review time has been used. The deadline is
              approaching.
            </p>
          </div>
        </div>
        <div>
          <span className="guide-dot danger" />
          <div>
            <h3>Overdue</h3>
            <p>The review deadline has passed.</p>
          </div>
        </div>
      </div>
      <p className="guide-footnote">
        Completed memos are excluded from overdue counts.
      </p>
    </Modal>
  );
}

function Pagination({ page, size, total, onChange, allowPageSize = true }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const safePage = Math.min(pages, Math.max(1, page));
  return (
    <div className="pagination">
      <span role="status">
        {total
          ? `${(safePage - 1) * size + 1}–${Math.min(safePage * size, total)}`
          : "0"}{" "}
        of {total}
      </span>
      {total > 10 && (
        <div className="pagination-controls">
          {allowPageSize && (
            <label>
              Rows per page
              <select
                aria-label="Rows per page"
                value={size}
                onChange={(event) =>
                  onChange({ size: Number(event.target.value), page: 1 })
                }
              >
                {[10, 25, 50].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="icon"
            disabled={safePage === 1}
            aria-label="Previous page"
            onClick={() => onChange({ page: safePage - 1 })}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            Page {safePage} of {pages}
          </span>
          <button
            type="button"
            className="icon"
            disabled={safePage === pages}
            aria-label="Next page"
            onClick={() => onChange({ page: safePage + 1 })}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

function MemoTable({
  memos,
  open,
  preview = false,
  page: suppliedPage,
  size: suppliedSize,
  sort: suppliedSort,
  onChange,
  viewerEmail,
  secretariat = false,
  caption = "Memos",
  emptyMessage = "No memos are available for this report.",
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [local, setLocal] = useState({ page: 1, size: 10, sort: "newest" });
  const page = suppliedPage ?? local.page,
    size = suppliedSize ?? local.size,
    sort = suppliedSort ?? local.sort;
  const change = (values) =>
    onChange
      ? onChange(values)
      : setLocal((current) => ({ ...current, ...values }));
  const ordered = preview
    ? memos
    : [...memos].sort((a, b) => {
        if (sort.startsWith("title"))
          return (
            a.title.localeCompare(b.title) * (sort.endsWith("desc") ? -1 : 1)
          );
        if (sort.startsWith("due"))
          return (
            (new Date(a.dueAt || 8640000000000000).getTime() -
              new Date(b.dueAt || 8640000000000000).getTime()) *
            (sort.endsWith("desc") ? -1 : 1)
          );
        return (
          new Date(b.submittedAt || b.createdAt || 0) -
          new Date(a.submittedAt || a.createdAt || 0)
        );
      });
  const safePage = Math.min(
    Math.max(1, page),
    Math.max(1, Math.ceil(ordered.length / size)),
  );
  const rows = preview
    ? ordered.slice(0, 5)
    : ordered.slice((safePage - 1) * size, safePage * size);
  const sortHeader = (label, key) => (
    <th
      scope="col"
      aria-sort={
        sort.startsWith(key)
          ? sort.endsWith("desc")
            ? "descending"
            : "ascending"
          : "none"
      }
    >
      <div className="table-heading-group">
        <button
          type="button"
          className="column-sort"
          onClick={() =>
            change({
              sort: sort === `${key}-asc` ? `${key}-desc` : `${key}-asc`,
              page: 1,
            })
          }
        >
          {label}
          {sort.startsWith(key) &&
            (sort.endsWith("desc") ? (
              <ArrowDown size={14} />
            ) : (
              <ArrowUp size={14} />
            ))}
        </button>
        {key === "due" && <DeadlineGuide onOpen={() => setGuideOpen(true)} />}
      </div>
    </th>
  );
  if (!memos.length)
    return (
      <div className="empty-state" role="status">
        <FileText size={24} aria-hidden="true" />
        <strong>No memos to show</strong>
        <p>{emptyMessage}</p>
      </div>
    );
  return (
    <>
      <div
        className="table-wrap"
        role="region"
        aria-label={caption}
        tabIndex={0}
      >
        <table className="memo-table">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="serial-column"
                aria-label="Serial number"
              >
                S/N
              </th>
              {preview ? (
                <th scope="col">Memo</th>
              ) : (
                sortHeader("Memo", "title")
              )}
              <th scope="col">Submitted by</th>
              <th scope="col">Current stage</th>
              {preview ? (
                <th scope="col">Due date</th>
              ) : (
                sortHeader("Due date", "due")
              )}
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((memo, index) => {
              const hidden = workflowHidden(memo, viewerEmail, secretariat);
              const due = deadline(memo);
              return (
                <tr key={memo.reference} className="memo-row">
                  <td className="serial-number">
                    {(preview ? 0 : (safePage - 1) * size) + index + 1}
                  </td>
                  <td>
                    <a
                      className="memo-link"
                      href={`/memos/${encodeURIComponent(memo.reference)}`}
                      onClick={(event) => {
                        if (
                          !event.ctrlKey &&
                          !event.metaKey &&
                          !event.shiftKey &&
                          event.button === 0
                        ) {
                          event.preventDefault();
                          open(memo.reference);
                        }
                      }}
                    >
                      <span className="memo-title">{memo.title}</span>
                      <span className="ref">{memo.reference}</span>
                    </a>
                  </td>
                  <td>
                    <span>{memo.ownerName}</span>
                    <small>{memo.department}</small>
                  </td>
                  <td>
                    <span
                      className="stage-name"
                      title={hidden ? undefined : currentStage(memo)}
                    >
                      {hidden ? "Under review" : currentStage(memo)}
                    </span>
                  </td>
                  <td>
                    {hidden ? (
                      <span className="muted">—</span>
                    ) : (
                      <div className={`deadline ${due.tone}`}>
                        <span>{due.date ? formatDate(due.date) : "—"}</span>
                        <small>{due.label}</small>
                      </div>
                    )}
                  </td>
                  <td>
                    <StatusBadge
                      status={
                        hidden && !isClosed(memo) ? "UNDER_REVIEW" : memo.status
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!preview && (
        <Pagination
          page={safePage}
          size={size}
          total={memos.length}
          onChange={change}
        />
      )}
      {guideOpen && <DeadlineGuideDialog onClose={() => setGuideOpen(false)} />}
    </>
  );
}

// Portal shell.
const initials = (name) =>
  (name || "?")
    .split(" ")
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function PortalShell({
  active,
  setActive,
  user,
  logout,
  children,
  onNew,
  secretariat,
  canViewAll,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(
    ["directory", "settings"].includes(active),
  );
  const menuButton = useRef(null);
  const nav = [
    ["dashboard", "Dashboard", LayoutDashboard],
    ...(canViewAll ? [["memos", "Memo register", FileText]] : []),
    ["mine", "My submissions", FolderOpen],
    ...(canViewAll
      ? [
          ["reports", "Reports", Archive],
        ]
      : []),
  ];
  useEffect(() => {
    if (["directory", "settings"].includes(active)) setAdminOpen(true);
  }, [active]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onResize = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    desktop.addEventListener("change", onResize);
    return () => desktop.removeEventListener("change", onResize);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.querySelector("#portal-sidebar [aria-current='page']")?.focus();
    const close = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
      if (event.key === "Tab") {
        const buttons = [
          ...document.querySelectorAll(
            ".mobile-header button, #portal-sidebar button:not(:disabled)",
          ),
        ].filter((button) => !button.closest("[hidden]"));
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", close);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const navigate = (view) => {
    setActive(view);
    setMenuOpen(false);
  };
  const create = () => {
    setMenuOpen(false);
    onNew();
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="mobile-header">
        <img src="/nova-logo.png" alt="NOVA Bank" />
        <span>Memo Portal</span>
        <button type="button" className="mobile-create" onClick={create}>
          <Plus size={17} />
          Create memo
        </button>
        <button
          ref={menuButton}
          type="button"
          className="icon"
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={menuOpen}
          aria-controls="portal-sidebar"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>
      {menuOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => {
            setMenuOpen(false);
            menuButton.current?.focus();
          }}
        />
      )}
      <aside
        id="portal-sidebar"
        className={`sidebar${menuOpen ? " is-open" : ""}`}
      >
        <div className="side-top">
          <div className="brand">
            <img src="/nova-logo.png" alt="NOVA Bank" />
            <span>Memo Portal</span>
          </div>
        </div>

        <nav aria-label="Main navigation">
          {nav.map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              className={active === id ? "active" : ""}
              aria-current={active === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          {secretariat && (
            <div className="administration-nav">
              <button
                type="button"
                aria-expanded={adminOpen}
                aria-controls="administration-links"
                className={
                  ["directory", "settings"].includes(active)
                    ? "administration-selected"
                    : ""
                }
                onClick={() => setAdminOpen(!adminOpen)}
              >
                <Settings2 size={17} />
                <span>Administration</span>
                <ChevronDown
                  size={15}
                  className={adminOpen ? "expanded" : ""}
                />
              </button>
              <div id="administration-links" hidden={!adminOpen}>
                {[
                  ["directory", "Committees", Users],
                  ["settings", "Reminders", Bell],
                ].map(([id, label, Icon]) => (
                  <button
                    type="button"
                    key={id}
                    className={active === id ? "active" : ""}
                    aria-current={active === id ? "page" : undefined}
                    onClick={() => navigate(id)}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </nav>
        <div className="sidebar-create-wrap">
          <button type="button" className="sidebar-create" onClick={create}>
            <Plus size={18} />
            Create memo
          </button>
        </div>
        <div className="side-bottom">
          <div className="side-user">
            <div className="avatar">{initials(user.name)}</div>
            <div>
              <strong>{user.name}</strong>
              <small>{secretariat ? "Secretariat" : "Organisation user"}</small>
            </div>
          </div>
          <button type="button" className="logout-button" onClick={logout}>
            <LogOut size={17} aria-hidden="true" /> Logout
          </button>
        </div>
      </aside>
      <div className="content" inert={menuOpen ? "" : undefined}>
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

// Dashboard.
function Dashboard({
  data,
  memos,
  open,
  canViewAll,
  viewRegister,
  viewerEmail,
}) {
  const cards = [
    ["Active memos", data?.active || 0, FileText, "ACTIVE"],
    ["Overdue", data?.overdue || 0, Clock3, "OVERDUE"],
    ["Deferred", data?.deferred || 0, CalendarDays, "DEFERRED"],
    [
      "Approved this month",
      data?.approvedThisMonth || 0,
      CheckCircle2,
      "APPROVED_MONTH",
    ],
  ];
  const attention = attentionMemos(memos);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{canViewAll ? "Overview" : "My overview"}</h1>
          <p>Your memo activity at a glance.</p>
        </div>
      </div>
      <section className="stats" aria-label="Memo summary">
        {cards.map(([label, value, Icon, filter]) => (
          <button
            type="button"
            className="stat-card stat-drilldown"
            key={label}
            onClick={() => viewRegister(filter)}
          >
            <Icon className="stat-icon" size={18} aria-hidden="true" />
            <small>{label}</small>
            <strong>{value}</strong>
          </button>
        ))}
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Needs attention</h2>
            <p>
              {attention.length
                ? attention.length > 5
                  ? `Showing 5 of ${attention.length} memos needing follow-up`
                  : `${attention.length} memo${attention.length === 1 ? "" : "s"} needing follow-up`
                : "You’re up to date"}
            </p>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => viewRegister("ATTENTION")}
          >
            View all
          </button>
        </div>
        {attention.length ? (
          <MemoTable
            memos={attention}
            open={open}
            preview
            viewerEmail={viewerEmail}
            secretariat={canViewAll}
            caption="Memos needing attention"
          />
        ) : (
          <div className="empty-state">
            <CheckCircle2 size={26} aria-hidden="true" />
            <strong>No follow-up needed</strong>
            <p>Your active memos are on track.</p>
          </div>
        )}
      </section>
    </>
  );
}

// MemoRegister.
function MemoRegister({
  memos,
  open,
  active,
  search,
  onQueryChange,
  viewerEmail,
  secretariat,
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const params = new URLSearchParams(search);
  const view = ["active", "attention", "all"].includes(params.get("view"))
    ? params.get("view")
    : "active";
  const q = params.get("q") || "",
    status = params.get("status") || "",
    committee = params.get("committee") || "",
    due = params.get("due") || "",
    preset = params.get("preset") || "";
  useEffect(() => {
    if (status || committee || due) setFiltersOpen(true);
  }, [status, committee, due]);
  const size = [10, 25, 50].includes(Number(params.get("size")))
    ? Number(params.get("size"))
    : 10;
  const page = Math.max(1, parseInt(params.get("page"), 10) || 1);
  const sort = [
    "newest",
    "title-asc",
    "title-desc",
    "due-asc",
    "due-desc",
  ].includes(params.get("sort"))
    ? params.get("sort")
    : "newest";
  const change = (values, resetPage = true) => {
    const next = new URLSearchParams(params);
    if (resetPage) next.delete("page");
    Object.entries(values).forEach(([key, value]) =>
      value && !(key === "page" && String(value) === "1")
        ? next.set(key, String(value))
        : next.delete(key),
    );
    onQueryChange(next.toString());
  };
  const attention = attentionMemos(memos);
  const now = Date.now();
  const filtered = memos.filter((memo) => {
    if (view === "active" && isClosed(memo)) return false;
    if (view === "attention" && !Number.isFinite(attentionPriority(memo, now)))
      return false;
    if (
      q &&
      !`${memo.reference} ${memo.title} ${memo.department} ${memo.ownerName}`
        .toLowerCase()
        .includes(q.toLowerCase())
    )
      return false;
    if (status && memo.status !== status) return false;
    if (committee && !memo.route.some((step) => step.targetName === committee))
      return false;
    const date = new Date(memo.dueAt || "").getTime();
    if (due === "overdue" && (isClosed(memo) || !(date < now))) return false;
    if (
      due === "week" &&
      (isClosed(memo) || !(date >= now && date <= now + 7 * 86400000))
    )
      return false;
    if (preset === "approved-month" && !approvedThisMonth(memo)) return false;
    if (preset === "attachment" && !memo.attachmentPending) return false;
    return true;
  });
  const filterCount = [status, committee, due, preset].filter(Boolean).length;
  const committees = [
    ...new Set(
      memos.flatMap((memo) =>
        memo.route
          .filter((step) => step.type === "COMMITTEE")
          .map((step) => step.targetName),
      ),
    ),
  ].sort();
  const title =
    active === "mine"
      ? "My submissions"
      : "Memo register";
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>
            {active === "mine"
              ? "Memos you have submitted."
              : "Find a memo and continue its review."}
          </p>
        </div>
      </div>
      <section className="panel register-panel">
        <div className="register-controls">
          <div className="register-views" role="group" aria-label="Memo views">
            {[
              [
                "active",
                "Active",
                memos.filter((memo) => !isClosed(memo)).length,
              ],
              ["attention", "Needs attention", attention.length],
              ["all", "All memos", memos.length],
            ].map(([id, label, count]) => (
              <button
                type="button"
                key={id}
                className={view === id ? "selected" : ""}
                aria-pressed={view === id}
                onClick={() =>
                  change({ view: id, status: "", due: "", preset: "" })
                }
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>
          <div className="register-search-actions">
            <div className="search-box">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search memos"
                value={q}
                placeholder="Search memos"
                onChange={(event) => change({ q: event.target.value })}
              />
            </div>
            <button
              type="button"
              className="filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls="register-filter-fields"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <Filter size={16} aria-hidden="true" />
              Filters{filterCount > 0 && <span>({filterCount})</span>}
            </button>
            {(q || filterCount > 0) && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  change({
                    q: "",
                    status: "",
                    committee: "",
                    due: "",
                    preset: "",
                  })
                }
              >
                Clear filters
              </button>
            )}
          </div>
          <div
            className="filter-fields"
            id="register-filter-fields"
            hidden={!filtersOpen}
          >
            <label>
              Status
              <select
                value={status}
                aria-label="Filter by memo status"
                onChange={(event) =>
                  change(
                    ["APPROVED", "DECLINED"].includes(event.target.value)
                      ? {
                          status: event.target.value,
                          view: "all",
                          due: "",
                          preset: "",
                        }
                      : { status: event.target.value },
                  )
                }
              >
                <option value="">Any status</option>
                {[
                  ["SECRETARIAT_REVIEW", "Legal review"],
                  ["AWAITING_ROUTE", "Awaiting route"],
                  ["PENDING_ROUTE_STEP", "Committee review"],
                  ["BOARD_REVIEW", "Board review"],
                  ["RETURNED_TO_ORIGINATOR", "Returned for changes"],
                  ["DEFERRED", "Deferred"],
                  ["APPROVED", "Approved"],
                  ["DECLINED", "Declined"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Committee
              <select
                value={committee}
                aria-label="Filter by committee"
                onChange={(event) => change({ committee: event.target.value })}
              >
                <option value="">All committees</option>
                {committees.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Deadline
              <select
                value={due}
                aria-label="Filter by due date"
                onChange={(event) => change({ due: event.target.value })}
              >
                <option value="">Any deadline</option>
                <option value="overdue">Overdue</option>
                <option value="week">Due in 7 days</option>
              </select>
            </label>
          </div>
        </div>
        {preset && (
          <p className="register-context">
            {preset === "approved-month"
              ? "Approved this month"
              : "Missing memo PDF"}
          </p>
        )}
        <MemoTable
          memos={filtered}
          open={open}
          page={page}
          size={size}
          sort={sort}
          onChange={(values) => change(values, false)}
          viewerEmail={viewerEmail}
          secretariat={secretariat}
          caption={title}
          emptyMessage={
            q || filterCount
              ? "Try a different search or remove a filter."
              : !memos.length
                ? active === "mine"
                  ? "You haven’t submitted any memos yet. Use Create memo to get started."
                  : "Memos will appear here once submitted."
                : view === "active"
                  ? "No active memos. Choose All memos to see completed submissions."
                  : view === "attention"
                    ? "Your active memos are on track."
                    : "Memos will appear here once submitted."
          }
        />
      </section>
    </>
  );
}

// Reports.
function Reports({ memos, notify }) {
  const [exporting, setExporting] = useState(false);
  const charts = reportMetrics(memos);
  const exportReport = async () => {
    setExporting(true);
    try {
      const { utils, writeFile } = await import("xlsx");
      const book = utils.book_new();
      const addSheet = (name, headings, rows) =>
        utils.book_append_sheet(book, utils.aoa_to_sheet([headings, ...rows]), name);
      for (const chart of charts) {
        const headers = ["Group", chart.unit, ...(chart.sample ? ["Sample size"] : [])];
        addSheet(chart.title, headers, chart.rows.map(({ label, value, count }) =>
          chart.sample ? [label, value, count] : [label, value]
        ));
      }
      writeFile(book, `memo-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
      notify("Memo report exported successfully.");
    } catch {
      notify("Could not export the report. Please try again.", "error");
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="reports-page">
      <div className="page-heading reports-heading">
        <div>
          <p className="eyebrow">Secretariat reporting</p>
          <h1>Memo reports</h1>
          <p>
            Reporting across {memos.length} {memos.length === 1 ? "memo" : "memos"}.
          </p>
        </div>
        <button className="primary" onClick={exportReport} disabled={exporting}>
          {exporting ? "Exporting…" : "Export XLSX"}
        </button>
      </div>
      <section className="report-insights">
        {charts.map(({ title, description, unit, sample, rows }) => {
          const maximum = unit === "%" ? 100 : Math.max(...rows.map(row => row.value), 0);
          return (
            <article className="panel report-insight" key={title}>
              <div className="panel-head"><div><h2>{title}</h2><p>{description}</p></div></div>
              <div className="report-bars timing-bars">
                {rows.map(({ label, value, count }) => (
                  <div key={label}>
                    <span title={label}>{label}{sample && <small>{count} {sample}</small>}</span>
                    <b aria-hidden="true"><i style={{ width: maximum ? `${value / maximum * 100}%` : "0%" }} /></b>
                    <strong>{value.toLocaleString(undefined, { maximumFractionDigits: 2 })} {unit}</strong>
                  </div>
                ))}
                {!rows.length && <p className="report-empty">No qualifying records yet.</p>}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
// MemoWorkspace.
function MemoWorkspace({
  memo,
  section,
  onSectionChange,
  onBack,
  backLabel = "Back to memos",
  canManageVisibility,
  canManageSettings,
  onOpenVisibility,
  hidden,
  overview,
  review,
  documents,
  activity,
  settings,
}) {
  const sections = [
    ["overview", "Overview"],
    ["documents", "Documents"],
    ["activity", "Activity"],
    ...(canManageSettings ? [["settings", "Settings"]] : []),
  ];
  const selected = sections.some(([id]) => id === section)
    ? section
    : "overview";
  useEffect(() => {
    if (selected !== section) onSectionChange(selected);
  }, [selected, section]);
  const title = useRef(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, [memo.reference]);
  const due = deadline(memo);
  return (
    <article className="memo-workspace">
      <button type="button" className="back-button" onClick={onBack}>
        <ArrowLeft size={17} />
        {backLabel}
      </button>
      <div className="workspace-heading">
        <div className="workspace-title">
          <p className="memo-reference">{memo.reference}</p>
          <h1 ref={title} tabIndex={-1}>
            {memo.title}
          </h1>
          <p className="memo-byline">
            {memo.ownerName}
            <span aria-hidden="true"> · </span>
            {memo.department}
          </p>
        </div>
        {canManageVisibility && (
          <button
            type="button"
            className="secondary visibility-shortcut"
            onClick={onOpenVisibility}
          >
            <Eye size={17} />
            Owner visibility
          </button>
        )}
      </div>
      <div className="workspace-meta">
        <StatusBadge
          status={hidden && !isClosed(memo) ? "UNDER_REVIEW" : memo.status}
        />
        {!hidden && (
          <>
            {!isClosed(memo) &&
              currentStage(memo) !== statusLabel(memo.status) && (
                <span>{currentStage(memo)}</span>
              )}
            {memo.dueAt && (
              <span className={`deadline ${due.tone}`}>
                Due {formatDate(memo.dueAt)}
                <span className="meta-separator" aria-hidden="true">
                  {" "}
                  ·{" "}
                </span>
                {due.label}
              </span>
            )}
          </>
        )}
      </div>
      <nav className="workspace-tabs" aria-label="Memo sections">
        {sections.map(([id, label]) => (
          <button
            type="button"
            id={`memo-tab-${id}`}
            key={id}
            className={selected === id ? "selected" : ""}
            aria-current={selected === id ? "page" : undefined}
            onClick={() => onSectionChange(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <section
        className={`workspace-section workspace-${selected}`}
        aria-labelledby={`memo-tab-${selected}`}
      >
        {selected === "overview" && (
          <div
            className={
              review
                ? "workspace-overview-grid"
                : "workspace-overview-grid read-only"
            }
          >
            <div className="workspace-content">{overview}</div>
            {review && (
              <aside className="workspace-review" aria-label="Review actions">
                {review}
              </aside>
            )}
          </div>
        )}
        {selected === "documents" && documents}
        {selected === "activity" && activity}
        {selected === "settings" && settings}
      </section>
    </article>
  );
}

function OwnerVisibility({
  hideWorkflow,
  hideComments,
  onWorkflowChange,
  onCommentsChange,
  secretariat,
  saving,
  error,
  errorView,
  onSave,
  changed,
  inModal = false,
}) {
  return (
    <section
      className={`owner-settings${inModal ? " owner-settings-modal" : " workspace-card"}`}
      aria-labelledby={inModal ? undefined : "owner-settings-title"}
      aria-label={inModal ? "Owner visibility settings" : undefined}
    >
      {!inModal && (
        <div className="section-heading">
          <div>
            <h2 id="owner-settings-title" tabIndex={-1}>
              Owner visibility
            </h2>
            <p>Choose what the memo owner can see.</p>
          </div>
          <Eye size={20} aria-hidden="true" />
        </div>
      )}
      {error && errorView}
      <div className="visibility-setting">
        <div>
          <strong>Workflow progress</strong>
          <p>
            {hideWorkflow ? "Hidden from the owner" : "Visible to the owner"}
          </p>
        </div>
        {secretariat ? (
          <label className="visibility-checkbox">
            <input
              type="checkbox"
              checked={!hideWorkflow}
              disabled={saving}
              onChange={(event) => onWorkflowChange(!event.target.checked)}
            />
            Show workflow to owner
          </label>
        ) : (
          <span className="muted">Managed by Secretariat</span>
        )}
      </div>
      <div className="visibility-setting">
        <div>
          <strong>Reviewer comments</strong>
          <p>
            {hideComments
              ? "Only owner-facing notes are visible"
              : "Reviewer comments are visible"}
          </p>
        </div>
        <label className="visibility-checkbox">
          <input
            type="checkbox"
            checked={!hideComments}
            disabled={saving}
            onChange={(event) => onCommentsChange(!event.target.checked)}
          />
          Show reviewer comments to owner
        </label>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="primary"
          disabled={saving || !changed}
          onClick={onSave}
        >
          {saving ? "Saving…" : "Save visibility"}
        </button>
      </div>
    </section>
  );
}

function MemoDocuments({
  documents,
  supporting,
  finalDocument,
  canUpload,
  onOpen,
  onDownload,
  onUpload,
  onSupportingUpload,
  onPrint,
  publish,
}) {
  const [previousOpen, setPreviousOpen] = useState(false);
  const sourceDocuments = documents.filter(
    (document) => document.id !== finalDocument?.id,
  );
  const latest = sourceDocuments[0];
  const row = (document, latestVersion = false) => (
    <div className="document-row" key={document.id}>
      <FileText size={22} aria-hidden="true" />
      <div>
        <strong>{document.fileName}</strong>
        <small>
          {document.versionNumber ? `Version ${document.versionNumber} · ` : ""}
          {document.uploadedAt
            ? formatDate(document.uploadedAt)
            : latestVersion
              ? "Latest version"
              : ""}
        </small>
      </div>
      <div className="document-actions">
        {document.contentType === "application/pdf" && (
          <button
            type="button"
            className="secondary"
            onClick={() => onOpen(document)}
          >
            Open PDF
          </button>
        )}
        <button
          type="button"
          className="icon"
          aria-label={`Download ${document.fileName}`}
          onClick={() => onDownload(document)}
        >
          <Download size={18} />
        </button>
      </div>
    </div>
  );
  return (
    <div className="workspace-documents-grid">
      {finalDocument && (
        <section className="workspace-card final-document">
          <div className="section-heading">
            <h2>Final memo</h2>
          </div>
          {row(finalDocument)}
          <button type="button" className="text-button" onClick={onPrint}>
            Open final PDF to print
          </button>
        </section>
      )}
      <section className="workspace-card">
        <div className="section-heading">
          <h2>Memo PDF</h2>
          {canUpload && (
            <button type="button" className="secondary" onClick={onUpload}>
              <Upload size={16} />
              Upload PDF
            </button>
          )}
        </div>
        {latest ? (
          row(latest, true)
        ) : (
          <p className="quiet-empty">No memo PDF has been uploaded.</p>
        )}
        {sourceDocuments.length > 1 && (
          <details
            className="previous-versions"
            open={previousOpen}
            onToggle={(event) => setPreviousOpen(event.currentTarget.open)}
          >
            <summary>Previous versions ({sourceDocuments.length - 1})</summary>
            {sourceDocuments.slice(1).map((document) => row(document))}
          </details>
        )}
      </section>
      <section className="workspace-card">
        <div className="section-heading">
          <h2>Supporting documents</h2>
          {canUpload && (
            <button
              type="button"
              className="secondary"
              onClick={onSupportingUpload}
            >
              <Upload size={16} />
              Add files
            </button>
          )}
        </div>
        {supporting.length ? (
          supporting.map((document) => row(document))
        ) : (
          <p className="quiet-empty">No supporting files.</p>
        )}
      </section>
      {publish}
    </div>
  );
}

function MemoActivity({
  comments,
  auditTrail,
  hidden,
  canComment,
  comment,
  onCommentChange,
  onAddComment,
  saving,
  canRefine,
  onRefine,
  notifications,
  loading,
  error,
  onRetry,
}) {
  const [commentPage, setCommentPage] = useState(1),
    [historyPage, setHistoryPage] = useState(1);
  const [commentSize, setCommentSize] = useState(10),
    [historySize, setHistorySize] = useState(10);
  const pageRows = (rows, page, size) =>
    rows.slice(
      (Math.min(page, Math.max(1, Math.ceil(rows.length / size))) - 1) * size,
      Math.min(page, Math.max(1, Math.ceil(rows.length / size))) * size,
    );
  return (
    <div className="workspace-activity-grid">
      <section className="workspace-card">
        <div className="section-heading">
          <h2>Comments</h2>
          <MessageSquare size={20} aria-hidden="true" />
        </div>
        {loading && <p role="status">Loading activity…</p>}
        {error && (
          <div className="inline-error" role="alert">
            <p>{error.message}</p>
            <button type="button" className="text-button" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
        {!loading && !comments.length && (
          <p className="quiet-empty">No comments yet.</p>
        )}
        {pageRows(comments, commentPage, commentSize).map((item) => (
          <article className="activity-entry" key={item.id}>
            <div className="activity-entry-heading">
              <strong>{item.author}</strong>
              {item.createdAt && <time>{formatDate(item.createdAt)}</time>}
            </div>
            <p>{item.text}</p>
            {item.refinedText && canRefine && (
              <div className="refined-note">
                <strong>Owner-facing note</strong>
                <p>{item.refinedText}</p>
              </div>
            )}
            {canRefine && (
              <button
                type="button"
                className="text-button"
                disabled={saving}
                onClick={() => onRefine(item)}
              >
                Edit owner-facing note
              </button>
            )}
          </article>
        ))}
        {comments.length > 10 && (
          <Pagination
            page={commentPage}
            size={commentSize}
            total={comments.length}
            onChange={({ page, size }) => {
              if (page) setCommentPage(page);
              if (size) setCommentSize(size);
            }}
          />
        )}
        {canComment && (
          <div className="comment-form">
            <label htmlFor="memo-comment">Add a comment</label>
            <textarea
              id="memo-comment"
              value={comment}
              disabled={saving}
              onChange={(event) => onCommentChange(event.target.value)}
              rows={4}
            />
            <div className="form-actions">
              <button
                type="button"
                className="primary"
                disabled={saving || !comment.trim()}
                onClick={onAddComment}
              >
                Add comment
              </button>
            </div>
          </div>
        )}
      </section>
      {!hidden && (
        <section className="workspace-card">
          <div className="section-heading">
            <h2>History</h2>
          </div>
          {auditTrail.length ? (
            pageRows([...auditTrail].reverse(), historyPage, historySize).map(
              (event, index) => (
                <article className="activity-entry" key={event.id || index}>
                  <div className="activity-entry-heading">
                    <strong>{sentenceCase(event.action)}</strong>
                    <time>{formatDate(event.occurredAt)}</time>
                  </div>
                  <small>{event.actor}</small>
                  {event.comment && <p>{event.comment}</p>}
                </article>
              ),
            )
          ) : (
            <p className="quiet-empty">No history yet.</p>
          )}
          {auditTrail.length > 10 && (
            <Pagination
              page={historyPage}
              size={historySize}
              total={auditTrail.length}
              onChange={({ page, size }) => {
                if (page) setHistoryPage(page);
                if (size) setHistorySize(size);
              }}
            />
          )}
        </section>
      )}
      {notifications}
    </div>
  );
}

const Shell = PortalShell;

// Authentication, API orchestration and memo workflows.
const hasRole = (roles, role) =>
  roles.some((value) => String(value).replace(/^ROLE_/, "") === role);
const isSecretariat = (roles) => hasRole(roles, "MEMO_SECRETARIAT");
const canViewAllMemos = (roles) => isSecretariat(roles);
const isExpiredSession = (error) =>
  error?.status === 401 || error?.code === "TOKEN_INVALID";
const logoutEventKey = "nova-memo-portal:logout";
const NotificationContext = createContext(() => {});
const MAX_UPLOAD_MB = 50;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const SUPPORTING_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "png",
  "jpg",
  "jpeg",
];
const SUPPORTING_ACCEPT = SUPPORTING_EXTENSIONS.map((ext) => `.${ext}`).join(
  ",",
);
const isPdf = (file) =>
  file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
const isSupportingFile = (file) =>
  SUPPORTING_EXTENSIONS.includes(file.name.split(".").pop().toLowerCase()) &&
  file.size > 0 &&
  file.size <= MAX_UPLOAD_BYTES;
const formatFileSize = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const reportClientValidation = (setError, notify, message, inputRef) => {
  setError(new Error(message));
  notify?.(message, "error");
  window.requestAnimationFrame(() => {
    let input =
      typeof inputRef === "string"
        ? document.querySelector(inputRef)
        : inputRef?.current;
    if (!input) return;
    if (input.type === "file" && input.hidden)
      input =
        input
          .closest(".file-dropzone")
          ?.querySelector(".file-dropzone-trigger") || input;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ behavior: "smooth", block: "center" });
  });
};
// Redirect only once per tab session. This prevents a cancelled Microsoft prompt,
// unavailable network, or explicit sign-out from bouncing the user straight back
// into another redirect.
const automaticLoginAttemptKey = "nova-memo-portal:automatic-login-attempted";
const memoDeepLinkReturnKey = "nova-memo-portal:memo-deep-link-return";
const hasAttemptedAutomaticLogin = () =>
  window.sessionStorage.getItem(automaticLoginAttemptKey) === "true";
const preventAutomaticLogin = () =>
  window.sessionStorage.setItem(automaticLoginAttemptKey, "true");
const memoReferenceFromPath = (path) => {
  const match = path.match(/^\/memos\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};
const rememberMemoDeepLink = () => {
  if (!memoReferenceFromPath(window.location.pathname)) return;
  window.sessionStorage.setItem(
    memoDeepLinkReturnKey,
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
  );
};
const restoreMemoDeepLink = () => {
  const destination = window.sessionStorage.getItem(memoDeepLinkReturnKey);
  window.sessionStorage.removeItem(memoDeepLinkReturnKey);
  if (!destination || !memoReferenceFromPath(destination.split(/[?#]/, 1)[0]))
    return;
  window.history.replaceState(null, "", destination);
};
function OperationOverlay({ label }) {
  if (!label) return null;
  return (
    <div
      className="operation-overlay"
      role="status"
      aria-live="assertive"
      aria-label={label}
    >
      <div className="operation-overlay-card">
        <Loader className="spin" size={24} aria-hidden="true" />
        <div>
          <strong>{label}</strong>
          <span>Please wait. Other actions are temporarily unavailable.</span>
        </div>
      </div>
    </div>
  );
}
function AuthLoadingScreen({ message = "Signing you in…" }) {
  return (
    <main className="auth-loading" aria-live="polite" aria-busy="true">
      <section>
        <img src="/nova-logo-dark.png" alt="NOVA Bank" />
        <strong>Memo Portal</strong>
        <Loader className="spin" size={28} aria-hidden="true" />
        <p>{message}</p>
      </section>
    </main>
  );
}
function SignInScreen({ onSignIn, retryRequired = false }) {
  return (
    <main className="auth-loading auth-sign-in">
      <section>
        <img src="/nova-logo-dark.png" alt="NOVA Bank" />
        <strong>Memo Portal</strong>
        <p>
          {retryRequired
            ? "Your session has expired. Sign in again to continue."
            : "Sign in with your NOVA account to manage memos."}
        </p>
        <button className="primary" type="button" onClick={onSignIn}>
          <LogIn size={16} /> Sign in with Microsoft
        </button>
      </section>
    </main>
  );
}
function SessionVerificationError({ error, onRetry, onSignOut }) {
  return (
    <main className="auth-loading auth-sign-in" role="alert">
      <section>
        <img src="/nova-logo-dark.png" alt="NOVA Bank" />
        <strong>We could not verify your session</strong>
        <p>
          {error?.message ||
            "The Memo Portal is temporarily unavailable. Check your connection and try again."}
        </p>
        <button className="primary" type="button" onClick={onRetry}>
          Try again
        </button>
        <button
          className="secondary auth-secondary"
          type="button"
          onClick={onSignOut}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}
function RouteEditor({
  loadRouteOptions,
  route,
  setRoute,
  allowSlaOverrides = false,
}) {
  const [dragIndex, setDragIndex] = useState(null);
  const [options, setOptions] = useState([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError("");
    loadRouteOptions().then(value => {
      if (!cancelled) setOptions(value);
    }).catch(() => {
      if (!cancelled) setError("Could not load the committee directory.");
    });
    return () => { cancelled = true; };
  }, [loadRouteOptions, attempt]);
  const update = (i, key, value) =>
    setRoute(
      route.map((x, n) =>
        n === i
          ? {
              ...x,
              [key]: value,
            }
          : x,
      ),
    );
  const move = (from, to) => {
    if (from === to || to < 0 || to >= route.length) return;
    const reordered = [...route];
    const [step] = reordered.splice(from, 1);
    reordered.splice(to, 0, step);
    setRoute(reordered);
  };
  return (
    <fieldset>
      <legend>Approval route</legend>
      <div className="committee-tabs">
        {options.map(({ code, name, defaultSlaDays }) => (
          <button className="secondary" type="button" key={code}
            title={defaultSlaDays ? `${name} · ${defaultSlaDays} calendar days` : name}
            disabled={route.some(step => step.targetName === name)}
            onClick={() => setRoute([...route, { type: "COMMITTEE", targetName: name }])}>
            {code}
          </button>
        ))}
        {error && <span role="alert">{error} <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry</button></span>}
      </div>
      <div className="approval-order" aria-label="Approval route order">
        {route.map((s, i) => (
          <div
            key={`${s.type}-${i}`}
            draggable
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null) move(dragIndex, i);
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
            className={dragIndex === i ? "dragging" : ""}
          >
            <b>{i + 1}</b>
            <span>
              <strong>{s.type}</strong>
              <select value={s.targetName} aria-label={`Route step ${i + 1} committee`}
                onChange={e => setRoute(route.map((step, index) => index === i
                  ? { ...step, targetName: e.target.value, slaDays: null } : step))}>
                {!options.some(option => option.name === s.targetName) && <option>{s.targetName}</option>}
                {options.map(({ name }) => <option key={name} disabled={route.some((step, index) => index !== i && step.targetName === name)}>{name}</option>)}
              </select>
            </span>
            {allowSlaOverrides && (
              <label className="route-sla">
                Step SLA (days)
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={s.slaDays || ""}
                  onChange={(e) =>
                    update(
                      i,
                      "slaDays",
                      e.target.value ? +e.target.value : null,
                    )
                  }
                  placeholder="Inherited"
                  aria-label={`SLA override for route step ${i + 1}`}
                />
              </label>
            )}
            <div className="route-order-actions">
              <button
                type="button"
                className="route-move"
                onClick={() => move(i, i - 1)}
                disabled={i === 0}
                aria-label={`Move route step ${i + 1} up`}
              >
                ↑
              </button>
              <button
                type="button"
                className="route-move"
                onClick={() => move(i, i + 1)}
                disabled={i === route.length - 1}
                aria-label={`Move route step ${i + 1} down`}
              >
                ↓
              </button>
            </div>
            <button
              type="button"
              onClick={() => setRoute(route.filter((_, n) => n !== i))}
              aria-label={`Remove route step ${i + 1}`}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
const DELIVERY_STATUS = {
  PENDING: "Waiting to send",
  SENDING: "Sending",
  SENT: "Sent",
  FAILED: "Not sent yet, will try again",
  UNDELIVERABLE: "Could not be delivered",
  ABANDONED: "Gave up after repeated failures",
};
const deliveryFailed = (status) => status === "UNDELIVERABLE" || status === "ABANDONED";
function DeliveryResend({ delivery, onResend }) {
  const [open, setOpen] = useState(false);
  const [recipient, setRecipient] = useState(delivery.recipient);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  if (!open)
    return (
      <button
        type="button"
        className="text-button"
        onClick={() => setOpen(true)}
      >
        Correct address and send again
      </button>
    );
  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await onResend(delivery, recipient.trim());
      setOpen(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setSending(false);
    }
  };
  return (
    <span className="delivery-resend">
      {error && <SubmissionError error={error} />}
      <label>
        Send to
        <input
          type="email"
          value={recipient}
          disabled={sending}
          onChange={(event) => setRecipient(event.target.value)}
        />
      </label>
      <small>Sending again takes this address off the do-not-send list.</small>
      <span className="delivery-resend-actions">
        <button
          type="button"
          className="secondary"
          disabled={sending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={sending || !recipient.trim()}
          onClick={send}
        >
          {sending ? "Sending…" : "Send again"}
        </button>
      </span>
    </span>
  );
}
function SubmissionError({ error }) {
  const guidance =
    error?.code === "AUTHENTICATION_UNAVAILABLE"
      ? "Connect to the NOVA network, then retry."
      : error?.status === 401
        ? "Sign in again, then retry."
        : error?.status === 502
          ? "The document service could not complete this request. Retry, and contact support if the problem continues."
          : error?.status === 503
            ? "A required service is temporarily unavailable. Retry when the dependency banner is healthy."
            : null;
  const message = error?.message || "We could not complete your request.";
  // Raw database or server traces mean nothing to the person submitting; keep
  // them out of the way but available for IT support.
  const technical =
    /ORA-\d|SQL \[|could not execute statement|constraint \[|Exception/.test(
      message,
    ) || message.length > 240;
  const banner = useRef(null);
  useEffect(() => {
    banner.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);
  return (
    <div className="submission-error" role="alert" ref={banner}>
      <AlertTriangle size={18} />
      <div>
        <strong>
          {technical ? "Your memo was not submitted" : "Action needs attention"}
        </strong>
        <p>
          {technical
            ? "Something went wrong on our side. Nothing you entered has been lost. Please try again, or contact IT support if this keeps happening."
            : message}
        </p>
        {guidance && <small>{guidance}</small>}
        {technical && (
          <details className="technical-details">
            <summary>Technical details for IT support</summary>
            <code>{message}</code>
          </details>
        )}
      </div>
    </div>
  );
}
function useDepartments(loadDepartments, currentDepartment) {
  const [attempt, setAttempt] = useState(0);
  const [directory, setDirectory] = useState({ options: [], loading: true });
  useEffect(() => {
    let cancelled = false;
    setDirectory({ options: [], loading: true });
    loadDepartments()
      .then((options) => {
        if (!cancelled)
          setDirectory({
            options,
            loading: false,
            error: options.length
              ? ""
              : "No departments were found in the bank directory.",
          });
      })
      .catch(() => {
        if (!cancelled)
          setDirectory({
            options: [],
            loading: false,
            error: "Could not load departments from the bank directory.",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [loadDepartments, attempt]);

  const current = currentDepartment.trim().toLowerCase();
  return {
    ...directory,
    selected:
      directory.options.find((name) => name.toLowerCase() === current) || "",
    retry: () => setAttempt((value) => value + 1),
  };
}

function DepartmentField({ directory, inputRef, onChange, disabled }) {
  const { options, selected, loading, error, retry } = directory;
  return (
    <div>
      <label>
        Originating department
        <select
          ref={inputRef}
          disabled={disabled || loading || !!error}
          value={selected}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">
            {loading
              ? "Loading departments…"
              : error
                ? "Departments unavailable"
                : "Select an originating department"}
          </option>
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <>
          <small role="status">{error}</small>{" "}
          <button type="button" className="text-button" onClick={retry}>
            Retry
          </button>
        </>
      )}
    </div>
  );
}

function NewMemo({
  loadRouteOptions,
  close,
  save,
  retryUpload,
  loadDepartments,
  user,
  ready,
  checkConnection,
  onComplete,
  notify,
}) {
  const toastNotify = useContext(NotificationContext);
  const draftKey = `nova-memo-portal:new-memo-draft:${user.email.toLowerCase()}`;
  const emptyForm = {
    title: "",
    department: "",
    departmentEdited: false,
    description: "",
    structuredRequest: "",
    sourceDocumentMode: "GENERATED",
    decisionRequested: "",
    boardEscalationRequired: false,
    route: [],
  };
  const [form, setForm] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(draftKey) || "{}");
      return {
        ...emptyForm,
        ...saved,
        department: saved.departmentEdited
          ? saved.department || ""
          : user.department || "",
      };
    } catch {
      return { ...emptyForm, department: user.department || "" };
    }
  });
  const departments = useDepartments(loadDepartments, form.department);
  useEffect(() => {
    if (user.department)
      setForm((current) =>
        current.departmentEdited
          ? current
          : { ...current, department: user.department },
      );
  }, [user.department]);
  const [file, setFile] = useState(null);
  const [supportingFiles, setSupportingFiles] = useState([]);
  const [draggingPdf, setDraggingPdf] = useState(false);
  const [draggingSupporting, setDraggingSupporting] = useState(false);
  const dragDepth = useRef(0);
  const supportingInput = useRef(null);
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const titleInput = useRef(null);
  const departmentInput = useRef(null);
  const fileInput = useRef(null);
  const validMemoPdf = (candidate) =>
    isPdf(candidate) &&
    candidate.size > 0 &&
    candidate.size <= MAX_UPLOAD_BYTES;
  const selectPdf = (selected) => {
    if (!selected) return;
    if (!validMemoPdf(selected)) {
      reportClientValidation(
        setError,
        notify || toastNotify,
        `Select a PDF no larger than ${MAX_UPLOAD_MB} MB.`,
        fileInput,
      );
      return;
    }
    setFile(selected);
    setSupportingFiles((current) =>
      current.filter(
        (item) => item.name !== selected.name || item.size !== selected.size,
      ),
    );
    setError(null);
  };
  const chooseMemoPdf = (selected) => {
    setSupportingFiles((current) => {
      const remaining = current.filter(
        (item) => item.name !== selected.name || item.size !== selected.size,
      );
      return file &&
        file !== selected &&
        !remaining.some(
          (item) => item.name === file.name && item.size === file.size,
        )
        ? [...remaining, file]
        : remaining;
    });
    setFile(selected);
    setError(null);
  };
  const addSupporting = (selected) => {
    const candidates = Array.from(selected || []);
    if (!candidates.length) return;
    const accepted = candidates.filter(isSupportingFile);
    setSupportingFiles((current) => [
      ...current,
      ...accepted.filter(
        (candidate) =>
          !current.some(
            (item) =>
              item.name === candidate.name && item.size === candidate.size,
          ),
      ),
    ]);
    if (accepted.length < candidates.length)
      reportClientValidation(
        setError,
        notify || toastNotify,
        `Some files were not added. Supporting documents must be PDF, Word, Excel, PNG or JPEG, and no larger than ${MAX_UPLOAD_MB} MB each.`,
        supportingInput,
      );
    else setError(null);
  };
  const selectDocuments = (selected) => {
    const candidates = Array.from(selected || []);
    if (!candidates.length) return;
    const memoPdfs = candidates.filter(validMemoPdf);
    if (memoPdfs.length === 1) {
      selectPdf(memoPdfs[0]);
      addSupporting(
        candidates.filter((candidate) => candidate !== memoPdfs[0]),
      );
    } else if (memoPdfs.length > 1) {
      addSupporting(file ? [file, ...candidates] : candidates);
      setFile(null);
    } else {
      addSupporting(candidates);
    }
    if (!memoPdfs.length && !file) {
      reportClientValidation(
        setError,
        notify || toastNotify,
        "Add a controlled memo PDF to continue. Any valid other files were added as supporting documents.",
        fileInput,
      );
    }
  };
  const memoPdfOptions = [file, ...supportingFiles.filter(validMemoPdf)].filter(
    Boolean,
  );
  const onSupportingDrop = (event) => {
    event.preventDefault();
    setDraggingSupporting(false);
    if (!submitting) addSupporting(event.dataTransfer.files);
  };
  const onPdfDragEnter = (event) => {
    event.preventDefault();
    if (submitting) return;
    dragDepth.current += 1;
    setDraggingPdf(true);
  };
  const onPdfDragLeave = (event) => {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDraggingPdf(false);
  };
  const onPdfDrop = (event) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDraggingPdf(false);
    if (submitting) return;
    selectDocuments(event.dataTransfer.files);
    if (fileInput.current) fileInput.current.value = "";
  };
  const nextStep = () => {
    if (step === 0 && (!form.title.trim() || !departments.selected)) {
      reportClientValidation(
        setError,
        notify || toastNotify,
        !form.title.trim()
          ? "Enter a memo title to continue."
          : "Select an originating department to continue.",
        !form.title.trim() ? titleInput : departmentInput,
      );
      return;
    }
    if (step === 0 && form.sourceDocumentMode === "UPLOADED" && !file) {
      reportClientValidation(
        setError,
        notify || toastNotify,
        "Select the controlled memo PDF to continue.",
        fileInput,
      );
      return;
    }
    setError(null);
    setStep((value) => Math.min(2, value + 1));
  };
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !submitting) requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, submitting]);
  useEffect(() => {
    window.localStorage.setItem(draftKey, JSON.stringify(form));
  }, [form]);
  const hasDraft = () =>
    Boolean(
      form.title ||
        form.departmentEdited ||
        form.description ||
        form.structuredRequest ||
        form.decisionRequested ||
        form.sourceDocumentMode === "UPLOADED" ||
        form.route.length ||
        file ||
        supportingFiles.length,
    );
  const requestClose = () => {
    if (hasDraft()) setConfirmClose(true);
    else close();
  };
  const discardDraft = () => {
    window.localStorage.removeItem(draftKey);
    close();
  };
  const submit = async () => {
    // The only create path is the Review-step click handler below. Suppressing
    // the native form submit prevents Enter from creating a memo.
    if (step !== 2) return;
    if (submitting || !ready || !departments.selected) return;
    if (form.sourceDocumentMode === "UPLOADED" && !file) {
      setError(
        new Error(
          "Select the controlled PDF before submitting an uploaded-source memo.",
        ),
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { departmentEdited, ...memoForm } = form;
      const result = await save(
        {
          ...memoForm,
          department: departments.selected,
          route: form.route.filter((x) => x.targetName.trim()),
        },
        file,
        supportingFiles,
      );
      if (result.uploadError) setPending(result);
      else {
        window.localStorage.removeItem(draftKey);
        onComplete();
      }
    } catch (failure) {
      setError(failure);
    } finally {
      setSubmitting(false);
    }
  };
  const retry = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await retryUpload(
        pending.memo.reference,
        pending.pendingFiles,
      );
      if (result.uploadError) {
        setPending(result);
        setError(result.uploadError);
        return;
      }
      window.localStorage.removeItem(draftKey);
      onComplete();
    } catch (failure) {
      setError(failure);
    } finally {
      setSubmitting(false);
    }
  };
  if (pending)
    return (
      <div className="modal-bg">
        <section
          className="modal compact"
          role="dialog"
          aria-modal="true"
          aria-labelledby="attachment-pending-title"
          aria-live="polite"
        >
          <div className="modal-head">
            <div>
              <p className="eyebrow">Attachment pending</p>
              <h2 id="attachment-pending-title">
                Memo {pending.memo.reference} was created
              </h2>
              <span>
                Some files did not upload. Your memo is safe; retry the
                attachments below.
              </span>
            </div>
            <button
              type="button"
              className="icon"
              onClick={requestClose}
              disabled={submitting}
              aria-label="Close attachment pending dialog"
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-body">
            {error && <SubmissionError error={error} />}
            <p className="pending-copy">
              The memo is in the register, but these files are still missing.
              You can retry now, or reopen the memo later and upload them.
            </p>
            <ul className="pending-files">
              {pending.pendingFiles.pdf && (
                <li>{pending.pendingFiles.pdf.name} (memo PDF)</li>
              )}
              {pending.pendingFiles.supporting.map((item) => (
                <li key={`${item.name}-${item.size}`}>
                  {item.name} (supporting document)
                </li>
              ))}
            </ul>
          </div>
          <div className="modal-actions">
            <button
              className="secondary"
              onClick={requestClose}
              disabled={submitting}
            >
              Close
            </button>
            <button className="primary" onClick={retry} disabled={submitting}>
              {submitting ? (
                <Loader className="spin" size={16} />
              ) : (
                <Upload size={16} />
              )}{" "}
              Retry upload
            </button>
          </div>
        </section>
      </div>
    );
  return (
    <div className="modal-bg">
      <form
        className="modal"
        onSubmit={(event) => event.preventDefault()}
        aria-busy={submitting}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-memo-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="new-memo-title">Create memo</h2>
          </div>
          <button
            type="button"
            className="icon"
            onClick={requestClose}
            disabled={submitting}
            aria-label="Close new memo dialog"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {error && <SubmissionError error={error} />}{" "}
          {!ready && (
            <div className="submission-error" role="alert">
              <AlertTriangle size={18} />
              <div>
                <strong>Submission temporarily unavailable</strong>
                <p>
                  We will recheck automatically. You can also check now without
                  losing this form.
                </p>
                <button
                  className="secondary readiness-button"
                  type="button"
                  onClick={checkConnection}
                >
                  Check connection
                </button>
              </div>
            </div>
          )}
          <div
            className="submission-steps"
            aria-label={`Step ${step + 1} of 3`}
          >
            <span className={step === 0 ? "active" : "done"}>
              Details &amp; PDF
            </span>
            <i />
            <span className={step === 1 ? "active" : step > 1 ? "done" : ""}>
              Routing
            </span>
            <i />
            <span className={step === 2 ? "active" : ""}>Review</span>
          </div>
          {step === 0 && (
            <>
              <label>
                Memo title / subject
                <input
                  ref={titleInput}
                  disabled={submitting}
                  value={form.title}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      title: e.target.value,
                    })
                  }
                />
              </label>
            </>
          )}
          {step === 0 && (
            <DepartmentField
              directory={departments}
              inputRef={departmentInput}
              disabled={submitting}
              onChange={(department) =>
                setForm({ ...form, department, departmentEdited: true })
              }
            />
          )}
          {step === 0 && (
            <>
              <label>
                Source document
                <select
                  value={form.sourceDocumentMode}
                  disabled={submitting}
                  onChange={(event) =>
                    setForm({ ...form, sourceDocumentMode: event.target.value })
                  }
                >
                  <option value="GENERATED">
                    Generate memo PDF from entered details
                  </option>
                  <option value="UPLOADED">Upload an existing memo PDF</option>
                </select>
              </label>
              {form.sourceDocumentMode === "UPLOADED" && (
                <FileDropzone
                  title="Memo PDF"
                  description="Select a main PDF. Other selected files become supporting documents. Up to 50 MB each."
                  inputRef={fileInput}
                  multiple
                  disabled={submitting}
                  accept={SUPPORTING_ACCEPT}
                  onDragEnter={onPdfDragEnter}
                  onDragLeave={onPdfDragLeave}
                  onDrop={onPdfDrop}
                  dragging={draggingPdf}
                  onFiles={(files) => {
                    selectDocuments(files);
                  }}
                >
                  {file && (
                    <small className="selected-file-name" role="status">
                      Main memo: {file.name} (
                      {(file.size / 1024 / 1024).toFixed(1)} MB)
                    </small>
                  )}
                  {memoPdfOptions.length > 1 ||
                  (!file && memoPdfOptions.length > 0) ? (
                    <fieldset className="memo-pdf-options">
                      <legend>Choose the main memo PDF</legend>
                      {memoPdfOptions.map((candidate, index) => (
                        <label
                          key={`${candidate.name}-${candidate.size}-${index}`}
                        >
                          <input
                            type="radio"
                            name="main-memo-pdf"
                            checked={file === candidate}
                            disabled={submitting}
                            onChange={() => chooseMemoPdf(candidate)}
                          />
                          <span>
                            {candidate.name} ({formatFileSize(candidate.size)})
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  ) : null}
                </FileDropzone>
              )}
              {form.sourceDocumentMode === "UPLOADED" && (
                <p className="step-copy">
                  The PDF contains your memo. You can leave the description and
                  request details empty.
                </p>
              )}
              <FileDropzone
                title="Supporting documents (optional)"
                description="PDF, Word, Excel or images · up to 50 MB each"
                inputRef={supportingInput}
                multiple
                disabled={submitting}
                accept={SUPPORTING_ACCEPT}
                onDragEnter={(event) => {
                  event.preventDefault();
                  if (!submitting) setDraggingSupporting(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    setDraggingSupporting(false);
                }}
                onDrop={onSupportingDrop}
                dragging={draggingSupporting}
                onFiles={(files) => {
                  addSupporting(files);
                }}
              >
                {supportingFiles.length > 0 && (
                  <ul
                    className="supporting-file-list"
                    aria-label="Selected supporting documents"
                  >
                    {supportingFiles.map((item, index) => (
                      <li key={`${item.name}-${item.size}`}>
                        <FileText size={16} aria-hidden="true" />
                        <span>
                          {item.name}{" "}
                          <small>({formatFileSize(item.size)})</small>
                        </span>
                        <button
                          type="button"
                          className="text-button"
                          disabled={submitting}
                          aria-label={`Remove ${item.name}`}
                          onClick={() =>
                            setSupportingFiles((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </FileDropzone>
              <label>
                Description (optional)
                <textarea
                  disabled={submitting}
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </label>
              <label>
                Request details (optional)
                <textarea
                  disabled={submitting}
                  value={form.structuredRequest}
                  onChange={(e) =>
                    setForm({ ...form, structuredRequest: e.target.value })
                  }
                  placeholder="Recommendation, financial value, recipients and supporting context"
                />
              </label>
            </>
          )}
          {step === 1 && (
            <>
              <p className="step-copy">
                <strong>Choose the approval order.</strong> Add committees from
                the first reviewer to the final reviewer. Each committee reviews
                the memo in turn, and the Board reviews it last if Board
                approval is selected. You can leave this empty for Secretariat
                to set later.
              </p>
              <RouteEditor
                loadRouteOptions={loadRouteOptions}
                route={form.route}
                setRoute={(route) =>
                  setForm({
                    ...form,
                    route,
                  })
                }
              />
              <label className="route-checkbox">
                <input
                  type="checkbox"
                  checked={form.boardEscalationRequired}
                  disabled={submitting}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      boardEscalationRequired: event.target.checked,
                    })
                  }
                />
                <span>
                  <strong>Escalate to Board after committee review</strong>
                  <small>
                    Board members will be notified after all committee stages
                    complete.
                  </small>
                </span>
              </label>
            </>
          )}
          {step === 2 && (
            <section className="submission-review">
              <p className="step-copy">
                <strong>Review before submitting.</strong> The memo will be sent
                to Secretariat for Legal review.
              </p>
              <dl>
                <dt>Memo</dt>
                <dd>
                  {form.title || "Not provided"}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStep(0)}
                  >
                    Edit
                  </button>
                </dd>
                <dt>Department</dt>
                <dd>{departments.selected || "Not selected"}</dd>
                <dt>Request details</dt>
                <dd>{form.structuredRequest || "Not provided"}</dd>
                <dt>Description</dt>
                <dd>{form.description || "Not provided"}</dd>
                <dt>Route</dt>
                <dd>
                  {form.route
                    .filter((item) => item.targetName.trim())
                    .map((item) => item.targetName)
                    .join(" → ") || "Secretariat will assign the route"}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStep(1)}
                  >
                    Edit
                  </button>
                </dd>
                <dt>Board escalation</dt>
                <dd>
                  {form.boardEscalationRequired
                    ? "Required after committee review"
                    : "Not requested"}
                </dd>
                <dt>Supporting documents</dt>
                <dd>
                  {supportingFiles.length
                    ? supportingFiles.map((item) => item.name).join(", ")
                    : "None"}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStep(0)}
                  >
                    Edit
                  </button>
                </dd>
                <dt>Attachment</dt>
                <dd>
                  {form.sourceDocumentMode === "GENERATED"
                    ? "Generated from entered details"
                    : file
                      ? file.name
                      : "PDF required"}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStep(0)}
                  >
                    Edit
                  </button>
                </dd>
              </dl>
            </section>
          )}
        </div>
        <div className="modal-actions">
          <button
            className="secondary"
            type="button"
            onClick={
              step
                ? () => {
                    setError(null);
                    setStep((value) => value - 1);
                  }
                : requestClose
            }
            disabled={submitting}
          >
            {step ? "Back" : "Cancel"}
          </button>
          {step < 2 ? (
            <button
              className="primary"
              type="button"
              disabled={
                submitting ||
                !ready ||
                (step === 0 && (departments.loading || !!departments.error))
              }
              onClick={nextStep}
            >
              Continue
            </button>
          ) : (
            <button
              className="primary"
              type="button"
              disabled={submitting || !ready || !departments.selected}
              onClick={submit}
            >
              {submitting ? (
                <Loader className="spin" size={16} />
              ) : (
                <Send size={16} />
              )}{" "}
              {submitting ? "Submitting memo…" : "Submit memo"}
            </button>
          )}
        </div>
      </form>

      {confirmClose && (
        <div className="modal-bg">
          <section
            className="modal compact"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-draft-title"
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">Unsaved draft</p>
                <h2 id="discard-draft-title">Discard this memo draft?</h2>
                <span>
                  Your entered details will be removed from this browser.
                </span>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmClose(false)}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={discardDraft}
              >
                Discard draft
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function UploadDocumentModal({
  secretariat,
  onClose,
  onUpload,
  notify,
  supporting = false,
}) {
  if (supporting)
    return (
      <SupportingUploadModal
        onClose={onClose}
        onUpload={onUpload}
        notify={notify}
      />
    );
  return (
    <MemoPdfUploadModal
      secretariat={secretariat}
      onClose={onClose}
      onUpload={onUpload}
      notify={notify}
    />
  );
}
function SupportingUploadModal({ onClose, onUpload, notify }) {
  const toastNotify = useContext(NotificationContext);
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const fileInput = useRef(null);
  const select = (selected) => {
    const candidates = Array.from(selected || []);
    const accepted = candidates.filter(isSupportingFile);
    setFiles((current) => [
      ...current,
      ...accepted.filter(
        (item) =>
          !current.some(
            (existing) =>
              existing.name === item.name && existing.size === item.size,
          ),
      ),
    ]);
    if (accepted.length < candidates.length)
      reportClientValidation(
        setError,
        notify || toastNotify,
        `Some files were not added. Use PDF, Word, Excel, PNG or JPEG files no larger than ${MAX_UPLOAD_MB} MB each.`,
        fileInput,
      );
    else setError(null);
  };
  const upload = async () => {
    if (!files.length || uploading) return;
    setUploading(true);
    setError(null);
    const failed = [];
    let lastError = null;
    for (const item of files) {
      try {
        await onUpload(item, false, true);
      } catch (failure) {
        failed.push(item);
        lastError = failure;
      }
    }
    setUploading(false);
    if (!failed.length) return onClose();
    setFiles(failed);
    setError(lastError);
  };
  return (
    <div
      className="modal-bg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-supporting-title"
    >
      <section className="modal compact">
        <div className="modal-head">
          <div>
            <p className="eyebrow">Supporting documents</p>
            <h2 id="upload-supporting-title">Add supporting documents</h2>
            <span>
              These are kept with the memo. They do not replace the memo PDF.
            </span>
          </div>
          <button
            type="button"
            className="icon"
            aria-label="Close supporting documents dialog"
            onClick={onClose}
            disabled={uploading}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {error && <SubmissionError error={error} />}
          <FileDropzone
            title="Supporting documents"
            description="PDF, Word, Excel or images · up to 50 MB each"
            inputRef={fileInput}
            multiple
            accept={SUPPORTING_ACCEPT}
            disabled={uploading}
            onDrop={(event) => {
              event.preventDefault();
              if (!uploading) select(event.dataTransfer.files);
            }}
            onFiles={(files) => {
              select(files);
            }}
          ></FileDropzone>
          {files.length > 0 && (
            <ul className="supporting-file-list">
              {files.map((item, index) => (
                <li key={`${item.name}-${item.size}`}>
                  <FileText size={16} aria-hidden="true" />
                  <span>
                    {item.name} <small>({formatFileSize(item.size)})</small>
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    disabled={uploading}
                    aria-label={`Remove ${item.name}`}
                    onClick={() =>
                      setFiles((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={onClose}
            disabled={uploading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            onClick={upload}
            disabled={!files.length || uploading}
          >
            {uploading ? (
              <Loader className="spin" size={16} />
            ) : (
              <Upload size={16} />
            )}{" "}
            {uploading
              ? "Uploading…"
              : `Upload ${files.length || ""} ${files.length === 1 ? "document" : "documents"}`}
          </button>
        </div>
      </section>
    </div>
  );
}
function MemoPdfUploadModal({ secretariat, onClose, onUpload, notify }) {
  const toastNotify = useContext(NotificationContext);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const fileInput = useRef(null);
  const upload = async (signed) => {
    if (!file || uploading) return;
    setUploading(true);
    setError(null);
    try {
      await onUpload(file, signed);
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setUploading(false);
    }
  };
  return (
    <div
      className="modal-bg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-document-title"
    >
      <section className="modal compact">
        <div className="modal-head">
          <div>
            <p className="eyebrow">Controlled document</p>
            <h2 id="upload-document-title">Upload memo PDF</h2>
            <span>
              The document will be added as the next controlled version.
            </span>
          </div>
          <button
            type="button"
            className="icon"
            aria-label="Close upload document dialog"
            onClick={onClose}
            disabled={uploading}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {error && <SubmissionError error={error} />}
          <FileDropzone
            title="Memo PDF"
            description="PDF · up to 50 MB"
            inputRef={fileInput}
            accept="application/pdf,.pdf"
            disabled={uploading}
            onFiles={(files) => {
              const selected = files[0] || null;
              if (
                selected &&
                (!(
                  selected.type === "application/pdf" ||
                  selected.name.toLowerCase().endsWith(".pdf")
                ) ||
                  selected.size > MAX_UPLOAD_BYTES)
              ) {
                setFile(null);
                reportClientValidation(
                  setError,
                  notify || toastNotify,
                  `Select a PDF no larger than ${MAX_UPLOAD_MB} MB.`,
                  fileInput,
                );
              } else {
                setFile(selected);
                setError(null);
              }
            }}
          ></FileDropzone>
          {file && (
            <div className="selected-file">
              <FileText size={18} />
              <div>
                <strong>{file.name}</strong>
                <small>
                  {(file.size / 1024).toFixed(1)} KB - ready to upload
                </small>
              </div>
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            onClick={onClose}
            disabled={uploading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => upload(false)}
            disabled={!file || uploading}
          >
            {uploading ? (
              <Loader className="spin" size={16} />
            ) : (
              <Upload size={16} />
            )}{" "}
            {uploading ? "Uploading PDF…" : "Upload PDF"}
          </button>
          {secretariat && (
            <button
              type="button"
              className="secondary"
              onClick={() => upload(true)}
              disabled={!file || uploading}
            >
              Upload signed PDF
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function RevisionModal({
  memo,
  loadDepartments,
  onClose,
  onSave,
  onDirtyChange,
}) {
  const notify = useContext(NotificationContext);
  const [form, setForm] = useState({
    title: memo.title || "",
    department: memo.department || "",
    description: memo.description || "",
    decisionRequested: memo.decisionRequested || "",
  });
  const departments = useDepartments(loadDepartments, form.department);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const titleInput = useRef(null);
  const departmentInput = useRef(null);
  const fileInput = useRef(null);
  const original = useRef(form);
  const dirty = Boolean(
    file ||
      Object.keys(form).some((key) => form[key] !== original.current[key]),
  );
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  const submit = async () => {
    if (!form.title.trim() || !departments.selected)
      return reportClientValidation(
        setError,
        notify,
        !form.title.trim()
          ? "Enter a memo title."
          : "Select an originating department.",
        !form.title.trim() ? titleInput : departmentInput,
      );
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          ...form,
          title: form.title.trim(),
          department: departments.selected,
          description: form.description.trim(),
          decisionRequested: form.decisionRequested.trim(),
        },
        file,
      );
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  };
  const selectFile = (event) => {
    const selected = event.target.files[0] || null;
    if (
      selected &&
      (!(
        selected.type === "application/pdf" ||
        selected.name.toLowerCase().endsWith(".pdf")
      ) ||
        selected.size > MAX_UPLOAD_BYTES)
    ) {
      setFile(null);
      reportClientValidation(
        setError,
        notify,
        `Select a PDF no larger than ${MAX_UPLOAD_MB} MB.`,
        fileInput,
      );
      event.target.value = "";
    } else {
      setFile(selected);
      setError(null);
    }
  };
  return (
    <>
      <div
        className="modal-bg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="revision-title"
      >
        <section className="modal compact">
          <div className="modal-head">
            <div>
              <p className="eyebrow">Returned memo</p>
              <h2 id="revision-title">Revise memo</h2>
              <span>
                Update the memo details and optionally attach a new controlled
                PDF before resubmitting.
              </span>
            </div>
            <button
              type="button"
              className="icon"
              aria-label="Close memo revision"
              onClick={requestClose}
              disabled={saving}
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-body">
            {error && <SubmissionError error={error} />}
            <label>
              Memo title / subject
              <input
                ref={titleInput}
                value={form.title}
                disabled={saving}
                onChange={(event) =>
                  setForm({ ...form, title: event.target.value })
                }
              />
            </label>
            <div className="form-grid">
              <DepartmentField
                directory={departments}
                inputRef={departmentInput}
                disabled={saving}
                onChange={(department) => setForm({ ...form, department })}
              />
              <label>
                Decision requested
                <input
                  value={form.decisionRequested}
                  disabled={saving}
                  onChange={(event) =>
                    setForm({ ...form, decisionRequested: event.target.value })
                  }
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                value={form.description}
                disabled={saving}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </label>
            <FileDropzone
              title="Replacement memo PDF (optional)"
              description="PDF · up to 50 MB"
              inputRef={fileInput}
              accept="application/pdf,.pdf"
              disabled={saving}
              onFiles={(files) => selectFile({ target: { files, value: "" } })}
            >
              {file && (
                <small className="selected-file-name">
                  Selected: {file.name}
                </small>
              )}
            </FileDropzone>
          </div>
          <div className="modal-actions">
            <button
              type="button"
              className="secondary"
              onClick={requestClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              onClick={submit}
              disabled={saving || departments.loading || !!departments.error}
            >
              {saving ? (
                <Loader className="spin" size={16} />
              ) : (
                <Send size={16} />
              )}{" "}
              {saving ? "Saving revision…" : "Save and resubmit"}
            </button>
          </div>
        </section>
      </div>
      {confirmDiscard && (
        <>
          <div className="modal-bg">
            <section
              className="modal compact"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="discard-revision-title"
            >
              <div className="modal-head">
                <div>
                  <h2 id="discard-revision-title">Discard these changes?</h2>
                  <span>Your saved memo will remain unchanged.</span>
                </div>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  className="danger-button"
                  onClick={onClose}
                >
                  Discard changes
                </button>
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}

function EnhancedDetails({
  loadRouteOptions,
  details,
  loadDepartments,
  secretariat,
  viewerEmail,
  run,
  refresh,
  close,
  backLabel,
  onChairReviewed,
  onDownload,
  loadNotificationDeliveries,
  notify,
  section,
  onSectionChange,
  onDirtyChange,
}) {
  const { memo, auditTrail } = details;
  const documents = details.documents.filter((d) => !d.supportingDocument);
  const supportingDocuments = details.documents.filter(
    (d) => d.supportingDocument,
  );
  const finalOutcome = {
    APPROVED: "approval",
    DECLINED: "decline",
    SECRETARIAT_REVIEW: memo.conditionalConditions ? "advisory" : null,
  }[memo.status];
  const finalDocument =
    finalOutcome &&
    documents.find(
      (item) =>
        item.signedDocument &&
        item.contentType === "application/pdf" &&
        item.fileName === `${memo.reference}-${finalOutcome}.pdf`,
    );
  const memoOwner =
    !!viewerEmail &&
    memo.ownerEmail?.toLowerCase() === viewerEmail.toLowerCase();
  const [comment, setComment] = useState("");
  const [date, setDate] = useState("");
  const [route, setRoute] = useState(
    memo.route
      .filter((x) => x.type === "COMMITTEE")
      .map((x) => ({
        type: x.type,
        targetName: x.targetName,
        slaDays: x.slaDays || null,
      })),
  );
  const [memoSlaDays, setMemoSlaDays] = useState(memo.slaDays || "");
  const [board, setBoard] = useState(memo.boardEscalationRequired);
  const [hideWorkflow, setHideWorkflow] = useState(
    !!memo.hideWorkflowFromOwner,
  );
  const [hideRawComments, setHideRawComments] = useState(
    !!memo.hideRawCommentsFromOwner,
  );
  const [visibilityError, setVisibilityError] = useState(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [supportingUploadOpen, setSupportingUploadOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionDirty, setRevisionDirty] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [acting, setActing] = useState(false);
  const [routeReason, setRouteReason] = useState("");
  const [savingRoute, setSavingRoute] = useState(false);
  const [pendingDecision, setPendingDecision] = useState(null);
  const [notificationHistory, setNotificationHistory] = useState(
    details.notificationHistory || null,
  );
  const [loadingMoreDeliveries, setLoadingMoreDeliveries] = useState(false);
  const [deliveryHistoryError, setDeliveryHistoryError] = useState(null);
  const [memberNote, setMemberNote] = useState("");
  const [comments, setComments] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(null);
  const [activityAttempt, setActivityAttempt] = useState(0);
  const [refinement, setRefinement] = useState(null);
  const [reviewConfirmation, setReviewConfirmation] = useState(null);
  const [deferOpen, setDeferOpen] = useState(false);
  const [annotations, setAnnotations] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [finalNote, setFinalNote] = useState("");
  const [reviewDocumentUrl, setReviewDocumentUrl] = useState("");
  const [reviewDocumentName, setReviewDocumentName] = useState("");
  const documentRequest = useRef(0);
  const selectedDocument = useRef(null);
  const [documentOpen, setDocumentOpen] = useState(false);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [documentError, setDocumentError] = useState(null);
  const [annotationError, setAnnotationError] = useState(null);
  const [annotationsReady, setAnnotationsReady] = useState(false);
  const [annotationAttempt, setAnnotationAttempt] = useState(0);
  const [pendingStroke, setPendingStroke] = useState(null);
  const [annotationSaving, setAnnotationSaving] = useState(false);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [confirmVisibilityClose, setConfirmVisibilityClose] = useState(false);
  useEffect(
    () => () => {
      documentRequest.current += 1;
    },
    [],
  );
  useEffect(
    () => () => {
      if (reviewDocumentUrl) URL.revokeObjectURL(reviewDocumentUrl);
    },
    [reviewDocumentUrl],
  );
  const active = memo.route.find(
    (s) => s.status === "ACTIVE" || s.status === "DEFERRED",
  );
  useEffect(() => {
    setNotificationHistory(details.notificationHistory || null);
    setDeliveryHistoryError(null);
  }, [details.notificationHistory]);
  useEffect(() => {
    if (actionError) setActionError(null);
  }, [routeReason, date]);
  const resendDelivery = async (delivery, recipient) => {
    await run("resendNotification", memo.reference, delivery.id, recipient);
    setNotificationHistory(await loadNotificationDeliveries(0));
    notify(`Email queued for ${recipient}.`);
  };
  const loadDeliveryPage = async (page) => {
    if (
      !notificationHistory ||
      loadingMoreDeliveries ||
      page < 0 ||
      page >= notificationHistory.totalPages
    )
      return;
    setLoadingMoreDeliveries(true);
    setDeliveryHistoryError(null);
    try {
      setNotificationHistory(await loadNotificationDeliveries(page));
    } catch (error) {
      setDeliveryHistoryError(error);
    } finally {
      setLoadingMoreDeliveries(false);
    }
  };
  const hidden = workflowHidden(memo, viewerEmail, secretariat);
  const canManageVisibility =
    secretariat ||
    (!memoOwner && Boolean(active || memo.status === "BOARD_REVIEW"));
  const visibilityChanged =
    hideWorkflow !== !!memo.hideWorkflowFromOwner ||
    hideRawComments !== !!memo.hideRawCommentsFromOwner;
  const savedRoute = memo.route
    .filter((step) => step.type === "COMMITTEE")
    .map((step) => ({
      type: step.type,
      targetName: step.targetName,
      slaDays: step.slaDays || null,
    }));
  const routeChanged =
    JSON.stringify(route) !== JSON.stringify(savedRoute) ||
    String(memoSlaDays) !== String(memo.slaDays || "") ||
    board !== memo.boardEscalationRequired;
  const dirty = Boolean(
    pendingStroke || revisionDirty ||
      comment.trim() ||
      memberNote.trim() ||
      newComment.trim() ||
      finalNote.trim() ||
      date ||
      routeReason.trim() ||
      visibilityChanged ||
      routeChanged ||
      refinement,
  );
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (section !== "activity") return;
    let cancelled = false;
    setActivityLoading(true);
    setActivityError(null);
    Promise.allSettled([
      run("comments", memo.reference),
      secretariat ? loadNotificationDeliveries(0) : Promise.resolve(null),
    ])
      .then(([loadedComments, deliveries]) => {
        if (cancelled) return;
        if (loadedComments.status === "fulfilled")
          setComments(loadedComments.value);
        else setActivityError(loadedComments.reason);
        if (deliveries.status === "fulfilled") {
          setNotificationHistory(deliveries.value);
          setDeliveryHistoryError(null);
        } else setDeliveryHistoryError(deliveries.reason);
      })
      .finally(() => {
        if (!cancelled) setActivityLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memo.reference, section, activityAttempt]);
  const needsAnnotations = details.canReviewStage || Boolean(reviewDocumentUrl);
  useEffect(() => {
    if (!needsAnnotations) return;
    let cancelled = false;
    setAnnotationsReady(false);
    setAnnotationError(null);
    run("annotations", memo.reference)
      .then((items) => {
        if (!cancelled) { setAnnotations(items); setAnnotationsReady(true); }
      })
      .catch(error => {
        if (!cancelled) setAnnotationError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [memo.reference, needsAnnotations, annotationAttempt]);
  const requestReview = (kind, decision) => {
    if (!annotationsReady || pendingStroke || annotationSaving) {
      setActionError(new Error("Load review annotations and resolve unsaved handwriting before recording a decision."));
      return;
    }
    if (
      (decision === "CONDITIONAL_APPROVED" || kind === "chair") &&
      !memberNote.trim()
    ) {
      setActionError(
        new Error("Enter a rationale or conditions before continuing."),
      );
      return;
    }
    if (decision === "DEFERRED" && !date) {
      setDeferOpen(true);
      return;
    }
    setReviewConfirmation({ kind, decision });
  };
  const action = async (decision) => {
    const legalApproval =
      memo.status === "SECRETARIAT_REVIEW" &&
      (decision === "APPROVED" || decision === "CLEAR");
    if (!legalApproval && !comment.trim())
      return reportClientValidation(
        setActionError,
        notify,
        "Enter a decision rationale before recording this action.",
        'textarea[placeholder="Rationale (required for return or deferment)"]',
      );
    if (
      decision === "DEFERRED" &&
      memo.status !== "SECRETARIAT_REVIEW" &&
      active &&
      !date
    )
      return reportClientValidation(
        setActionError,
        notify,
        "Choose the next meeting date before deferring this memo.",
        '.action-box input[type="date"]',
      );
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    try {
      if (memo.status !== "SECRETARIAT_REVIEW")
        throw new Error("This memo is not awaiting Legal review.");
      await run("legal", memo.reference, { decision, comment });
      setComment("");
      setDate("");
      await refresh();
      setActionMessage("Decision recorded successfully.");
      notify("Decision recorded successfully.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const confirmAction = (decision) => {
    const legalApproval =
      memo.status === "SECRETARIAT_REVIEW" &&
      (decision === "APPROVED" || decision === "CLEAR");
    if (!legalApproval && !comment.trim())
      return reportClientValidation(
        setActionError,
        notify,
        "Enter a decision rationale before recording this action.",
        'textarea[placeholder="Rationale (required for return or deferment)"]',
      );
    if (
      decision === "DEFERRED" &&
      memo.status !== "SECRETARIAT_REVIEW" &&
      !date &&
      active
    )
      return reportClientValidation(
        setActionError,
        notify,
        "Choose the next meeting date before deferring this memo.",
        '.action-box input[type="date"]',
      );
    setPendingDecision(decision);
  };
  const resubmit = async () => {
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await run("resubmit", memo.reference);
      await refresh();
      setActionMessage("Memo resubmitted to Secretariat for Legal review.");
      notify("Memo resubmitted to Secretariat for Legal review.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const revise = async (revision, file) => {
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await run("revise", memo.reference, revision);
      if (file) await run("upload", memo.reference, file, false);
      await run("resubmit", memo.reference);
      await refresh();
      setActionMessage(
        "Memo revision saved and resubmitted to Secretariat for Legal review.",
      );
      notify(
        "Memo revision saved and resubmitted to Secretariat for Legal review.",
      );
    } catch (error) {
      setActionError(error);
      throw error;
    } finally {
      setActing(false);
    }
  };
  const resume = async () => {
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await run("resume", memo.reference, active?.stepOrder || 0);
      await refresh();
      setActionMessage("Deferred review resumed successfully.");
      notify("Deferred review resumed successfully.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const upload = async (file, signed, supporting = false) => {
    await run("upload", memo.reference, file, signed, supporting);
    await refresh();
    notify(
      supporting
        ? `${file.name} added.`
        : signed
          ? "Signed PDF uploaded successfully."
          : "Controlled PDF uploaded successfully.",
    );
  };
  const memberDecision = async (decision) => {
    if (!active) return;
    if (decision === "CONDITIONAL_APPROVED" && !memberNote.trim()) {
      const error = new Error(
        "Enter the conditions before recording a conditional approval.",
      );
      setActionError(error);
      notify(error.message);
      return;
    }
    setActing(true);
    try {
      await run("memberDecision", memo.reference, active.stepOrder, {
        decision,
        comment: memberNote,
      });
      setMemberNote("");
      await (details.stageChairman && onChairReviewed ? onChairReviewed() : refresh());
      notify("Your committee decision was recorded.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const chairmanDisposition = async (decision) => {
    if (!details.stageChairman || !active) return;
    if (!memberNote.trim() || (decision === "DEFERRED" && !date)) {
      const error = new Error(
        !memberNote.trim()
          ? "Enter a rationale for this decision."
          : "Choose the next meeting date.",
      );
      setActionError(error);
      notify(error.message);
      return;
    }
    setActing(true);
    try {
      await run("stepDecision", memo.reference, active.stepOrder, {
        decision,
        comment: memberNote,
        nextMeetingDate: decision === "DEFERRED" ? date : null,
      });
      setMemberNote("");
      setDate("");
      await (details.stageChairman && onChairReviewed ? onChairReviewed() : refresh());
      notify("Chairman decision recorded.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const boardMemberDecision = async (decision) => {
    if (decision === "CONDITIONAL_APPROVED" && !memberNote.trim()) {
      const error = new Error(
        "Enter the conditions before recording a conditional approval.",
      );
      setActionError(error);
      notify(error.message);
      return;
    }
    setActing(true);
    try {
      await run("boardMemberDecision", memo.reference, {
        decision,
        comment: memberNote,
      });
      setMemberNote("");
      await (details.stageChairman && onChairReviewed ? onChairReviewed() : refresh());
      notify("Your Board decision was recorded.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const saveVisibility = async () => {
    setActing(true);
    setVisibilityError(null);
    try {
      await run("visibility", memo.reference, {
        hideWorkflowFromOwner: hideWorkflow,
        hideRawCommentsFromOwner: hideRawComments,
      });
      await refresh();
      setVisibilityOpen(false);
      notify("Owner visibility settings saved.");
    } catch (error) {
      setVisibilityError(error);
    } finally {
      setActing(false);
    }
  };
  const addTypedComment = async () => {
    if (!newComment.trim()) return;
    setActing(true);
    try {
      await run("addComment", memo.reference, {
        text: newComment,
        ownerVisible: !hideRawComments,
      });
      setNewComment("");
      setComments(await run("comments", memo.reference));
      notify("Comment added.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const refineComment = (item) =>
    setRefinement({ item, text: item.refinedText || item.text });
  const saveRefinement = async () => {
    if (!refinement?.text.trim()) return;
    setActing(true);
    try {
      await run("refineComment", memo.reference, refinement.item.id, {
        text: refinement.text,
        ownerVisible: true,
      });
      setComments(await run("comments", memo.reference));
      setRefinement(null);
      notify("Owner-facing note saved.");
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const createFinalDocument = async (outcome) => {
    setActing(true);
    setActionError(null);
    try {
      const published = await run(
        "finalDocument",
        memo.reference,
        outcome,
        finalNote,
      );
      setFinalNote("");
      onSectionChange("documents");
      notify("Final memo published.");
      await refresh(published);
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const openFinalDocumentForPrint = async () => {
    const pdfTab = window.open("about:blank", "_blank");
    if (!pdfTab) {
      notify(
        "Allow pop-ups to open the PDF for printing, or download it and print the saved file.",
        "error",
      );
      return;
    }
    pdfTab.opener = null;
    try {
      const blob = await run("download", memo.reference, finalDocument.id);
      if (pdfTab.closed) return;
      const url = URL.createObjectURL(blob);
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      pdfTab.location.replace(url);
    } catch {
      pdfTab.close();
    }
  };
  const createReplacement = async () => {
    setActing(true);
    try {
      const replacement = await run("replacement", memo.reference);
      await refresh();
      notify(`Replacement memo ${replacement.reference} was created.`);
    } catch (error) {
      setActionError(error);
    } finally {
      setActing(false);
    }
  };
  const persistStroke = async stroke => {
    setAnnotationSaving(true);
    setDocumentError(null);
    try {
      const saved = await run("addAnnotation", memo.reference, stroke);
      setAnnotations(current => [...current, saved]);
      setPendingStroke(null);
      notify("Annotation saved.");
    } catch (error) {
      setPendingStroke(stroke);
      setDocumentError(error);
    } finally {
      setAnnotationSaving(false);
    }
  };
  const retryAnnotations = annotationError && (
    <div role="alert">Review annotations could not be loaded.{" "}
      <button type="button" className="secondary" onClick={() => setAnnotationAttempt(value => value + 1)}>Retry loading annotations</button>
    </div>
  );
  const closeDocument = () => {
    documentRequest.current += 1;
    setDocumentOpen(false);
    setReviewDocumentUrl("");
    setDocumentError(null);
  };
  const openReviewDocument = async (document) => {
    const version = ++documentRequest.current;
    selectedDocument.current = document;
    setDocumentOpen(true);
    setDocumentLoading(true);
    setDocumentError(null);
    setReviewDocumentName(document.fileName);
    setReviewDocumentUrl("");
    try {
      const blob = await run("download", memo.reference, document.id);
      if (version === documentRequest.current)
        setReviewDocumentUrl(URL.createObjectURL(blob));
    } catch (error) {
      if (version === documentRequest.current) setDocumentError(error);
    } finally {
      if (version === documentRequest.current) setDocumentLoading(false);
    }
  };
  const closeVisibility = () =>
    visibilityChanged
      ? setConfirmVisibilityClose(true)
      : setVisibilityOpen(false);
  const discardVisibility = () => {
    setHideWorkflow(!!memo.hideWorkflowFromOwner);
    setHideRawComments(!!memo.hideRawCommentsFromOwner);
    setVisibilityError(null);
    setConfirmVisibilityClose(false);
    setVisibilityOpen(false);
  };
  const saveRoute = async () => {
    if (!routeReason.trim())
      return reportClientValidation(
        setActionError,
        notify,
        "Enter the reason for this route change.",
        'input[placeholder="Explain why this route is changing"]',
      );
    setSavingRoute(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await run("route", memo.reference, {
        route,
        reason: routeReason,
        boardEscalationRequired: board,
        slaDays: memoSlaDays ? +memoSlaDays : null,
      });
      setRouteReason("");
      await refresh();
      setActionMessage("Approval route updated successfully.");
      notify("Approval route updated successfully.");
    } catch (error) {
      setActionError(error);
    } finally {
      setSavingRoute(false);
    }
  };
  const routeEditable = !["APPROVED", "DECLINED", "BOARD_REVIEW"].includes(
    memo.status,
  );
  const routeEditor = secretariat && (
    <section
      className="workspace-card route-editor-section"
      aria-busy={savingRoute}
    >
      <div className="route-editor-heading">
        <div>
          <h2>Approval route</h2>
        </div>
      </div>{" "}
      {!routeEditable && (
        <p className="email-helper">
          The route is locked while Board review is active and after the final
          outcome.
        </p>
      )}
      {routeEditable && (
        <fieldset
          className="route-edit-fields"
          disabled={!routeEditable || savingRoute}
        >
          <RouteEditor loadRouteOptions={loadRouteOptions} route={route} setRoute={setRoute} allowSlaOverrides />
          <div className="route-editor-options">
            <label>
              Memo SLA (calendar days)
              <input
                type="number"
                min="1"
                max="365"
                value={memoSlaDays}
                disabled={savingRoute}
                onChange={(e) => setMemoSlaDays(e.target.value)}
                placeholder="Use committee or portal default"
              />
              <small>
                Applies to future route steps unless that step has its own
                override.
              </small>
            </label>
            <label className="route-checkbox">
              <input
                type="checkbox"
                checked={board}
                disabled={savingRoute}
                onChange={(e) => setBoard(e.target.checked)}
              />
              <span>
                <strong>Board escalation</strong>
                <small>
                  Require final Board approval after the route is complete.
                </small>
              </span>
            </label>
            <label>
              Reason for route change
              <input
                value={routeReason}
                disabled={savingRoute}
                onChange={(e) => setRouteReason(e.target.value)}
                placeholder="Explain why this route is changing"
                required
              />
            </label>
          </div>
          <div className="route-editor-actions form-actions">
            {(routeChanged || routeReason) && (
              <button
                type="button"
                className="secondary"
                disabled={savingRoute}
                onClick={() => {
                  setRoute(savedRoute);
                  setMemoSlaDays(memo.slaDays || "");
                  setBoard(memo.boardEscalationRequired);
                  setRouteReason("");
                  setActionError(null);
                }}
              >
                Cancel changes
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={
                savingRoute ||
                !routeEditable ||
                (!routeChanged && !routeReason.trim())
              }
              onClick={saveRoute}
            >
              {savingRoute ? "Saving route…" : "Save route change"}
            </button>
          </div>
        </fieldset>
      )}
    </section>
  );
  return (
    <>
      <>
        {actionError && <SubmissionError error={actionError} />}
        {actionMessage && (
          <p className="success-message" role="status">
            {actionMessage}
          </p>
        )}
        <MemoWorkspace
          memo={memo}
          section={section}
          onSectionChange={onSectionChange}
          onBack={close}
          backLabel={backLabel}
          canManageVisibility={canManageVisibility}
          canManageSettings={secretariat}
          hidden={hidden}
          overview={
            <>
              <section className="workspace-card memo-summary">
                <h2>Memo summary</h2>
                {memo.decisionRequested && (
                  <div className="memo-authored">
                    <h3>Decision requested</h3>
                    <p>{memo.decisionRequested}</p>
                  </div>
                )}
                {memo.description && (
                  <div className="memo-authored">
                    <h3>Description</h3>
                    <p>{memo.description}</p>
                  </div>
                )}
                {memo.structuredRequest && (
                  <div className="memo-authored">
                    <h3>Request details</h3>
                    <p>{memo.structuredRequest}</p>
                  </div>
                )}
                {!(
                  memo.decisionRequested ||
                  memo.description ||
                  memo.structuredRequest
                ) && (
                  <p className="quiet-empty">The memo content is in its PDF.</p>
                )}
                {memo.replacesMemoReference && (
                  <p>Replaces {memo.replacesMemoReference}</p>
                )}
                {details.replacedByMemoReference && (
                  <p>Replaced by {details.replacedByMemoReference}</p>
                )}
                {documents.length > 0 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      openReviewDocument(finalDocument || documents[0]);
                    }}
                  >
                    <FileText size={17} />
                    View memo PDF
                  </button>
                )}
              </section>
              {memo.hideWorkflowFromOwner && memoOwner && !secretariat ? (
                <section className="detail-card">
                  <h2>Review progress</h2>
                  <p className="quiet-empty">
                    Workflow progress is not shared while this memo is under
                    review.
                  </p>
                </section>
              ) : (
                <section className="detail-card">
                  <h2>Review progress</h2>
                  <div className="committee-route">
                    {memo.route
                      .filter((step) => step.status !== "SUPERSEDED")
                      .map((s) => (
                        <div
                          key={s.id}
                          className={
                            s.status === "ACTIVE"
                              ? "current"
                              : s.status === "APPROVED"
                                ? "completed"
                                : ""
                          }
                        >
                          <span>{s.stepOrder}</span>
                          <p>
                            <strong>{s.targetName}</strong>
                            <small>
                              {{
                                ACTIVE: "In review",
                                QUEUED: "Up next",
                                APPROVED: "Approved",
                              }[s.status] || sentenceCase(s.status)}
                              {s.nextMeetingDate
                                ? ` · next meeting ${s.nextMeetingDate}`
                                : ""}
                            </small>
                          </p>
                        </div>
                      ))}
                  </div>
                  {!memo.route.length && (
                    <div className="drawer-empty">
                      <Users size={17} />
                      <p>
                        <strong>No route assigned</strong>
                      </p>
                    </div>
                  )}{" "}
                </section>
              )}
            </>
          }
          review={
            (secretariat &&
              ["SECRETARIAT_REVIEW", "DEFERRED", "AWAITING_ROUTE"].includes(
                memo.status,
              )) ||
            details.canReviewStage ||
            (memoOwner &&
              ["RETURNED_TO_ORIGINATOR", "DECLINED"].includes(memo.status)) ? (
              <>
                {memoOwner && memo.status === "DECLINED" && (
                  <section className="action-box">
                    <h3>Create replacement memo</h3>
                    <p>
                      Start a new memo prefilled from this declined request. The
                      original decision remains unchanged.
                    </p>
                    <div className="form-actions">
                      <button
                        className="primary"
                        disabled={acting}
                        onClick={createReplacement}
                      >
                        Create linked replacement
                      </button>
                    </div>
                  </section>
                )}
                {memoOwner &&
                  memo.status === "RETURNED_TO_ORIGINATOR" && (
                    <section className="action-box" aria-busy={acting}>
                      <h3>Revision required</h3>{" "}
                      <p>
                        Update the memo details and optionally upload a
                        replacement controlled PDF before resubmitting.
                      </p>
                      <div className="form-actions">
                        <button
                          className="secondary"
                          disabled={acting}
                          onClick={resubmit}
                        >
                          {acting
                            ? "Resubmitting…"
                            : "Resubmit without changes"}
                        </button>
                        <button
                          className="primary"
                          disabled={acting}
                          onClick={() => setRevisionOpen(true)}
                        >
                          Edit and resubmit memo
                        </button>
                      </div>
                    </section>
                  )}
                {secretariat && memo.status === "DEFERRED" && (
                  <section className="action-box" aria-busy={acting}>
                    <h3>Deferred review</h3>{" "}
                    <p>
                      {active?.nextMeetingDate
                        ? `Next committee meeting: ${active.nextMeetingDate}`
                        : "Legal review is deferred."}
                    </p>
                    <div className="form-actions">
                      <button
                        className="primary"
                        disabled={acting}
                        onClick={resume}
                      >
                        {acting ? "Resuming…" : "Resume review"}
                      </button>
                    </div>
                  </section>
                )}
                {secretariat && memo.status === "SECRETARIAT_REVIEW" && (
                  <section className="action-box" aria-busy={acting}>
                    <h3>Legal review</h3>

                    <label>
                      Rationale
                      <small className="field-hint">
                        Required when returning or deferring.
                      </small>
                      <textarea
                        value={comment}
                        disabled={acting}
                        onChange={(event) => {
                          setComment(event.target.value);
                          setActionError(null);
                        }}
                        placeholder="Rationale (required for return or deferment)"
                      />
                    </label>
                    <div className="form-actions">
                      <button
                        className="secondary"
                        disabled={acting}
                        onClick={() => confirmAction("RETURNED")}
                      >
                        Return for changes
                      </button>
                      <button
                        className="secondary"
                        disabled={acting}
                        onClick={() => confirmAction("DEFERRED")}
                      >
                        Defer review
                      </button>
                      <button
                        className="primary"
                        disabled={acting}
                        onClick={() => confirmAction("APPROVED")}
                      >
                        {acting ? "Saving…" : "Approve"}
                      </button>
                    </div>
                  </section>
                )}
                {details.canReviewStage &&
                  memo.status === "PENDING_ROUTE_STEP" &&
                  active?.type === "COMMITTEE" && (
                    <section className="action-box" aria-busy={acting}>
                      <h3>
                        {details.stageChairman
                          ? "Chair decision"
                          : "Your review"}
                      </h3>
                      <label>
                        Review notes
                        <textarea
                          value={memberNote}
                          disabled={acting}
                          onChange={(event) =>
                            setMemberNote(event.target.value)
                          }
                          placeholder="Add your review notes"
                        />
                      </label>
                      {details.stageChairman && deferOpen && (
                        <label>
                          Next meeting date
                          <input
                            type="date"
                            value={date}
                            disabled={acting}
                            onChange={(event) => setDate(event.target.value)}
                            required
                          />
                        </label>
                      )}
                      <div className="form-actions">
                        <button
                          type="button"
                          className="danger-button"
                          disabled={acting}
                          onClick={() => requestReview("committee", "DECLINED")}
                        >
                          Decline
                        </button>
                        {details.stageChairman && (
                          <>
                            <button
                              type="button"
                              className="secondary"
                              disabled={acting}
                              onClick={() => requestReview("chair", "RETURNED")}
                            >
                              Return for changes
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              disabled={acting}
                              onClick={() => requestReview("chair", "DEFERRED")}
                            >
                              Defer review
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="secondary"
                          disabled={acting}
                          onClick={() =>
                            requestReview("committee", "CONDITIONAL_APPROVED")
                          }
                        >
                          Approve with conditions
                        </button>
                        <button
                          type="button"
                          className="primary"
                          disabled={acting}
                          onClick={() => requestReview("committee", "APPROVED")}
                        >
                          Approve
                        </button>
                      </div>
                    </section>
                  )}
                {details.canReviewStage && memo.status === "BOARD_REVIEW" && (
                  <section className="action-box">
                    <h3>Board review</h3>
                    <label>
                      Review notes
                      <textarea
                        value={memberNote}
                        disabled={acting}
                        onChange={(event) => setMemberNote(event.target.value)}
                        placeholder="Add Board review notes"
                      />
                    </label>
                    <div className="form-actions">
                      <button
                        className="danger-button"
                        disabled={acting}
                        onClick={() => requestReview("board", "DECLINED")}
                      >
                        Decline
                      </button>
                      <button
                        className="secondary"
                        disabled={acting}
                        onClick={() =>
                          requestReview("board", "CONDITIONAL_APPROVED")
                        }
                      >
                        Approve with conditions
                      </button>
                      <button
                        className="primary"
                        disabled={acting}
                        onClick={() => requestReview("board", "APPROVED")}
                      >
                        Approve
                      </button>
                    </div>
                  </section>
                )}
                {secretariat && memo.status === "AWAITING_ROUTE" && (
                  <section className="action-box">
                    <h3>Assign a review route</h3>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => onSectionChange("settings")}
                      >
                        Set approval route
                      </button>
                    </div>
                  </section>
                )}
              </>
            ) : null
          }
          documents={
            <MemoDocuments
              documents={documents}
              supporting={supportingDocuments}
              finalDocument={finalDocument}
              canUpload={details.canUploadDocument}
              onOpen={openReviewDocument}
              onDownload={(document) =>
                onDownload(memo.reference, document.id, document.fileName)
              }
              onUpload={() => setUploadOpen(true)}
              onSupportingUpload={() => setSupportingUploadOpen(true)}
              onPrint={openFinalDocumentForPrint}
              publish={
                <>
                  {secretariat && finalOutcome && (
                    <section className="action-box" aria-busy={acting}>
                      <h3>Publish final memo</h3>
                      <label>
                        Final decision note
                        <textarea
                          value={finalNote}
                          disabled={acting}
                          onChange={(event) => setFinalNote(event.target.value)}
                          placeholder="Add the final approved, declined, or advisory wording"
                        />
                      </label>
                      {memo.conditionalConditions && (
                        <p className="email-helper">
                          Conditions recorded: {memo.conditionalConditions}
                        </p>
                      )}
                      <div>
                        {memo.status === "APPROVED" && (
                          <button
                            className="primary"
                            disabled={acting}
                            onClick={() => createFinalDocument("APPROVAL")}
                          >
                            Publish approval PDF
                          </button>
                        )}
                        {memo.status === "DECLINED" && (
                          <button
                            className="primary"
                            disabled={acting}
                            onClick={() => createFinalDocument("DECLINE")}
                          >
                            Publish decline PDF
                          </button>
                        )}
                        {memo.status === "SECRETARIAT_REVIEW" &&
                          memo.conditionalConditions && (
                            <button
                              className="primary"
                              disabled={acting}
                              onClick={() => createFinalDocument("ADVISORY")}
                            >
                              Publish advisory PDF
                            </button>
                          )}
                      </div>
                      {!["APPROVED", "DECLINED", "SECRETARIAT_REVIEW"].includes(
                        memo.status,
                      ) && (
                        <small>
                          A final document becomes available once a final or
                          conditional outcome is recorded.
                        </small>
                      )}
                    </section>
                  )}
                </>
              }
            />
          }
          activity={
            <MemoActivity
              comments={comments}
              auditTrail={auditTrail}
              hidden={hidden}
              canComment={!memoOwner}
              comment={newComment}
              onCommentChange={setNewComment}
              onAddComment={addTypedComment}
              saving={acting}
              canRefine={secretariat}
              onRefine={refineComment}
              notifications={
                secretariat && (
                  <>
                    <div
                      className="workspace-card notification-history"
                      id="notification-history"
                    >
                      <h2>Notification deliveries</h2>
                      {notificationHistory?.deliveries?.length ? (
                        <>
                          <div className="timeline">
                            {notificationHistory.deliveries.map((delivery) => (
                              <div
                                key={delivery.id}
                                className={
                                  deliveryFailed(delivery.status)
                                    ? "delivery-failed"
                                    : undefined
                                }
                              >
                                <span>
                                  <Mail size={13} />
                                </span>
                                <p>
                                  <strong>{delivery.subject}</strong>
                                  <small>
                                    {delivery.recipient} ·{" "}
                                    <b className="delivery-status">
                                      {DELIVERY_STATUS[delivery.status] ||
                                        delivery.status}
                                    </b>{" "}
                                    · {delivery.attempts} attempt
                                    {delivery.attempts === 1 ? "" : "s"}
                                    <br />
                                    {delivery.status === "FAILED" &&
                                    delivery.nextAttemptAt
                                      ? `Next try ${new Date(delivery.nextAttemptAt).toLocaleString()}`
                                      : delivery.lastAttemptAt
                                        ? new Date(
                                            delivery.lastAttemptAt,
                                          ).toLocaleString()
                                        : `Queued ${new Date(delivery.createdAt).toLocaleString()}`}
                                    {delivery.error && (
                                      <>
                                        <br />
                                        Reason: {delivery.error}
                                      </>
                                    )}
                                  </small>
                                  {deliveryFailed(delivery.status) && (
                                    <DeliveryResend
                                      delivery={delivery}
                                      onResend={resendDelivery}
                                    />
                                  )}
                                </p>
                              </div>
                            ))}
                          </div>
                          {notificationHistory.totalPages > 1 && (
                            <div
                              aria-busy={loadingMoreDeliveries}
                              inert={loadingMoreDeliveries ? "" : undefined}
                            >
                              <Pagination
                                page={notificationHistory.page + 1}
                                size={25}
                                total={notificationHistory.totalElements}
                                allowPageSize={false}
                                onChange={({ page }) =>
                                  loadDeliveryPage(page - 1)
                                }
                              />
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="drawer-empty">
                          <Mail size={17} />
                          <p>
                            <strong>No notification deliveries</strong>No
                            notifications have been queued for this memo.
                          </p>
                        </div>
                      )}
                      {deliveryHistoryError && (
                        <SubmissionError error={deliveryHistoryError} />
                      )}
                    </div>
                  </>
                )
              }
              loading={activityLoading}
              error={activityError}
              onRetry={() => setActivityAttempt((value) => value + 1)}
            />
          }
          settings={<>{routeEditor}</>}
          onOpenVisibility={() => {
            setVisibilityError(null);
            setVisibilityOpen(true);
          }}
        />
      </>
      {!documentOpen && retryAnnotations}
      {documentOpen && (
        <Modal
          title={reviewDocumentName || "Memo document"}
          titleId="document-viewer-title"
          className="document-viewer"
          busy={documentLoading || annotationSaving}
          closeDisabled={annotationSaving || Boolean(pendingStroke)}
          onClose={closeDocument}
        >
          {retryAnnotations}
          {pendingStroke && <div role="alert">Your handwriting has not been saved.{" "}
            <button type="button" disabled={annotationSaving} onClick={() => persistStroke(pendingStroke)}>Retry saving handwriting</button>
            <button type="button" disabled={annotationSaving} onClick={() => { setPendingStroke(null); setDocumentError(null); }}>Discard stroke</button>
          </div>}
          {documentError && <SubmissionError error={documentError} />}
          {documentLoading && (
            <div className="page-state" role="status">
              <Loader className="spin" size={24} />
              Opening document…
            </div>
          )}
          {!documentLoading && !reviewDocumentUrl && documentError && (
            <button
              type="button"
              className="secondary"
              onClick={() => openReviewDocument(selectedDocument.current)}
            >
              Try again
            </button>
          )}
          {reviewDocumentUrl && (
            <>
              <div className="document-viewer-toolbar">
                <a
                  className="secondary"
                  href={reviewDocumentUrl}
                  download={reviewDocumentName}
                >
                  <Download size={16} />
                  Download PDF
                </a>
                {!memoOwner && active && (
                  <p>Write directly on the document to add a review note.</p>
                )}
              </div>
              <PdfAnnotationReview
                key={reviewDocumentUrl}
                url={reviewDocumentUrl}
                annotations={annotations}
                onSave={(page, strokeData) => persistStroke({ page, strokeData, ownerVisible: !hideRawComments })}
                disabled={acting || !annotationsReady || Boolean(pendingStroke) || annotationSaving || memoOwner || !active}
                readOnly={acting || !annotationsReady || Boolean(pendingStroke) || annotationSaving || memoOwner || !active}
              />
            </>
          )}
        </Modal>
      )}
      {visibilityOpen && (
        <Modal
          title="Owner visibility"
          titleId="owner-visibility-title"
          description="Choose which review details the memo owner can see."
          className="visibility-modal"
          busy={acting}
          closeDisabled={acting}
          onClose={closeVisibility}
        >
          <OwnerVisibility
            inModal
            hideWorkflow={hideWorkflow}
            hideComments={hideRawComments}
            onWorkflowChange={setHideWorkflow}
            onCommentsChange={setHideRawComments}
            secretariat={secretariat}
            saving={acting}
            error={visibilityError}
            errorView={<SubmissionError error={visibilityError} />}
            onSave={saveVisibility}
            changed={visibilityChanged}
          />
        </Modal>
      )}
      {confirmVisibilityClose && (
        <Modal
          title="Discard visibility changes?"
          titleId="discard-visibility-title"
          role="alertdialog"
          className="compact"
          description="Your saved visibility settings will remain unchanged."
          onClose={() => setConfirmVisibilityClose(false)}
        >
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmVisibilityClose(false)}
            >
              Keep editing
            </button>
            <button
              type="button"
              className="danger-button"
              onClick={discardVisibility}
            >
              Discard changes
            </button>
          </div>
        </Modal>
      )}
      {refinement && (
        <div className="modal-bg">
          <form
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-labelledby="refine-note-title"
            onSubmit={(event) => {
              event.preventDefault();
              saveRefinement();
            }}
          >
            <div className="modal-head">
              <div>
                <h2 id="refine-note-title">Owner-facing note</h2>
                <span>The owner will see this wording.</span>
              </div>
            </div>
            <div className="modal-body">
              <label>
                Note
                <textarea
                  value={refinement.text}
                  disabled={acting}
                  onChange={(event) =>
                    setRefinement({ ...refinement, text: event.target.value })
                  }
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={acting}
                onClick={() => setRefinement(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary"
                disabled={acting || !refinement.text.trim()}
              >
                Save note
              </button>
            </div>
          </form>
        </div>
      )}
      {reviewConfirmation && (
        <div className="modal-bg">
          <section
            className="modal compact"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="review-confirmation-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="review-confirmation-title">
                  {
                    {
                      APPROVED: "Approve this memo?",
                      DECLINED: "Decline this memo?",
                      CONDITIONAL_APPROVED: "Approve with conditions?",
                      RETURNED: "Return for changes?",
                      DEFERRED: "Defer this review?",
                    }[reviewConfirmation.decision]
                  }
                </h2>
                <span>
                  {details.stageChairman
                    ? "This records the stage decision and updates the workflow."
                    : "This records your review. The chair’s decision advances the workflow."}
                </span>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setReviewConfirmation(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={
                  reviewConfirmation.decision === "DECLINED"
                    ? "danger-button"
                    : "primary"
                }
                onClick={() => {
                  const { kind, decision } = reviewConfirmation;
                  setReviewConfirmation(null);
                  (kind === "chair"
                    ? chairmanDisposition
                    : kind === "board"
                      ? boardMemberDecision
                      : memberDecision)(decision);
                }}
              >
                Confirm decision
              </button>
            </div>
          </section>
        </div>
      )}
      {pendingDecision && (
        <div className="modal-bg">
          <section
            className="modal compact"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-decision-title"
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">Confirm decision</p>
                <h2 id="confirm-decision-title">
                  {pendingDecision === "APPROVED"
                    ? "Approve this memo?"
                    : pendingDecision === "RETURNED"
                      ? "Return this memo for changes?"
                      : "Defer this review?"}
                </h2>
                <span>
                  This will update the workflow and notify the relevant people.
                </span>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setPendingDecision(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={
                  pendingDecision === "DECLINED" ? "danger-button" : "primary"
                }
                onClick={() => {
                  const decision = pendingDecision;
                  setPendingDecision(null);
                  action(decision);
                }}
              >
                Record decision
              </button>
            </div>
          </section>
        </div>
      )}
      {uploadOpen && (
        <UploadDocumentModal
          secretariat={secretariat}
          onClose={() => setUploadOpen(false)}
          onUpload={upload}
        />
      )}
      {supportingUploadOpen && (
        <UploadDocumentModal
          supporting
          onClose={() => setSupportingUploadOpen(false)}
          onUpload={upload}
        />
      )}{" "}
      {revisionOpen && (
        <RevisionModal
          memo={memo}
          loadDepartments={loadDepartments}
          onClose={() => setRevisionOpen(false)}
          onSave={revise}
          onDirtyChange={setRevisionDirty}
        />
      )}
    </>
  );
}

function SlaPolicySettings({ policy, savePolicy, onDirtyChange }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [days, setDays] = useState(String(policy?.defaultDays || 5));
  useEffect(() => {
    setDays(String(policy?.defaultDays || 5));
  }, [policy?.defaultDays]);
  useEffect(() => {
    onDirtyChange?.(saving || days !== String(policy?.defaultDays || 5));
    return () => onDirtyChange?.(false);
  }, [days, saving, policy?.defaultDays, onDirtyChange]);
  const saveSla = async () => {
    setSaving(true);
    setError(null);
    try {
      await savePolicy({ defaultDays: +days });
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="panel sla-policy" aria-labelledby="sla-policy-title">
      <div className="panel-head">
        <div>
          <h2 id="sla-policy-title">SLA policy</h2>
          <p>Used when a committee or memo has no SLA override.</p>
        </div>
      </div>
      <form
        className="sla-policy-body"
        onSubmit={(event) => {
          event.preventDefault();
          saveSla();
        }}
      >
        <div className="sla-policy-field">
          <label htmlFor="default-sla-days">Default review period</label>
          <div className="sla-policy-value">
            <input
              id="default-sla-days"
              type="number"
              min="1"
              max="365"
              required
              value={days}
              disabled={saving}
              aria-describedby="default-sla-hint"
              onChange={(e) => setDays(e.target.value)}
            />
            <span>days</span>
          </div>
          <p id="default-sla-hint">
            Calendar days include weekends and public holidays.
          </p>
        </div>
        <button
          type="submit"
          className="primary"
          disabled={saving || +days === policy?.defaultDays}
        >
          {saving ? "Saving…" : "Save default"}
        </button>
        {error && <SubmissionError error={error} />}
      </form>
    </section>
  );
}
function Settings({
  policies,
  save,
  remove,
  slaPolicy,
  saveSlaPolicy,
  onDirtyChange,
}) {
  const notify = useContext(NotificationContext);
  const blankRule = {
    stepType: "COMMITTEE",
    thresholdHours: 120,
    repeatHours: 24,
    recipients: "",
    enabled: true,
  };
  const [p, setP] = useState(blankRule);
  const baseline = useRef(JSON.stringify(blankRule));
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [slaDirty, setSlaDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [ruleError, setRuleError] = useState(null);
  const [busyRule, setBusyRule] = useState(null);
  const [deleting, setDeleting] = useState(null);
  useEffect(() => {
    onDirtyChange(editorDirty || slaDirty);
    return () => onDirtyChange(false);
  }, [editorDirty, slaDirty, onDirtyChange]);
  const describeHours = (hours) =>
    hours % 24 === 0
      ? `${hours / 24} day${hours === 24 ? "" : "s"}`
      : `${hours} hour${hours === 1 ? "" : "s"}`;
  const edit = (policy = blankRule) => {
    const value = { ...policy, recipients: policy.recipients || "" };
    baseline.current = JSON.stringify(value);
    setP(value);
    setError(null);
    setEditorOpen(true);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (p.stepType !== "COMMITTEE" && !p.recipients.trim()) {
      reportClientValidation(
        setError,
        notify,
        "Add at least one recipient email address.",
        "#reminder-recipients",
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await save(p);
      setEditorOpen(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (policy) => {
    setBusyRule(policy.id);
    setRuleError(null);
    try {
      await save({ ...policy, enabled: !policy.enabled });
    } catch (failure) {
      setRuleError(failure);
    } finally {
      setBusyRule(null);
    }
  };
  const deleteRule = async () => {
    setBusyRule(deleting.id);
    setRuleError(null);
    try {
      await remove(deleting.id);
      setDeleting(null);
    } catch (failure) {
      setRuleError(failure);
    } finally {
      setBusyRule(null);
    }
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Reminder settings</h1>
          <p>Manage review reminders and the default deadline.</p>
        </div>
        <button type="button" className="primary" onClick={() => edit()}>
          <Plus size={16} />
          Add reminder
        </button>
      </div>
      <section
        className="panel settings-panel"
        aria-labelledby="reminder-rules-title"
      >
        <div className="panel-head">
          <div>
            <h2 id="reminder-rules-title">Reminder rules</h2>
            <p>
              {policies.length} rule{policies.length === 1 ? "" : "s"}{" "}
              configured
            </p>
          </div>
        </div>
        {ruleError && !deleting && (
          <div className="admin-feedback">
            <SubmissionError error={ruleError} />
          </div>
        )}
        <div className="reminder-rules">
          {policies.map((policy) => (
            <article className="reminder-rule" key={policy.id}>
              <button
                type="button"
                className={`reminder-toggle${policy.enabled ? " enabled" : ""}`}
                disabled={busyRule !== null}
                onClick={() => toggle(policy)}
                aria-pressed={policy.enabled}
                aria-label={`${policy.enabled ? "Disable" : "Enable"} reminder after ${describeHours(policy.thresholdHours)}`}
              >
                <i />
              </button>
              <div className="reminder-rule-copy">
                <strong>Committee or Board review</strong>
                <span className="reminder-state">
                  {policy.enabled ? "Enabled" : "Paused"}
                </span>
                <p>
                  Notify after {describeHours(policy.thresholdHours)}, repeat
                  every {describeHours(policy.repeatHours)}.
                </p>
                <p className="reminder-recipients">
                  {policy.recipients?.trim() ||
                    "Active committee or Board members"}
                </p>
              </div>
              <div className="rule-actions">
                <button
                  type="button"
                  className="text-button"
                  disabled={busyRule !== null}
                  onClick={() => edit(policy)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="text-button danger-text"
                  disabled={busyRule !== null}
                  onClick={() => {
                    setRuleError(null);
                    setDeleting(policy);
                  }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
          {!policies.length && (
            <div className="empty-state">
              <Bell size={24} aria-hidden="true" />
              <strong>No reminder rules yet</strong>
              <p>Add a reminder to notify reviewers when a step is delayed.</p>
            </div>
          )}
        </div>
      </section>
      <SlaPolicySettings
        policy={slaPolicy}
        savePolicy={saveSlaPolicy}
        onDirtyChange={setSlaDirty}
      />
      {editorOpen && (
        <EditorDialog
          title={p.id ? "Edit reminder" : "Add reminder"}
          titleId="reminder-editor-title"
          className="reminder-editor"
          dirty={JSON.stringify(p) !== baseline.current}
          busy={saving}
          onDirtyChange={setEditorDirty}
          onClose={() => setEditorOpen(false)}
          actions={
            <button
              type="submit"
              form="reminder-rule-form"
              className="primary"
              disabled={saving}
            >
              {saving ? "Saving…" : p.id ? "Save changes" : "Add reminder"}
            </button>
          }
        >
          <form id="reminder-rule-form" onSubmit={submit}>
            {error && <SubmissionError error={error} />}
            <p className="field-context">
              Applies to committee and Board review.
            </p>
            <div className="form-grid">
              <label>
                First reminder after (hours)
                <input
                  id="reminder-threshold"
                  type="number"
                  min="1"
                  max="8760"
                  required
                  value={p.thresholdHours}
                  onChange={(event) =>
                    setP({
                      ...p,
                      thresholdHours:
                        event.target.value === "" ? "" : +event.target.value,
                    })
                  }
                />
              </label>
              <label>
                Repeat every (hours)
                <input
                  type="number"
                  min="1"
                  max="8760"
                  required
                  value={p.repeatHours}
                  onChange={(event) =>
                    setP({
                      ...p,
                      repeatHours:
                        event.target.value === "" ? "" : +event.target.value,
                    })
                  }
                />
              </label>
            </div>
            <label>
              Recipients (optional)
              <input
                id="reminder-recipients"
                value={p.recipients}
                onChange={(event) =>
                  setP({ ...p, recipients: event.target.value })
                }
                placeholder="Comma-separated emails"
                aria-describedby="reminder-recipients-hint"
              />
            </label>
            <p className="field-hint" id="reminder-recipients-hint">
              Leave blank to notify active committee or Board members.
            </p>
            <p className="reminder-preview" aria-live="polite">
              {p.thresholdHours > 0 && p.repeatHours > 0
                ? `Notify after ${describeHours(p.thresholdHours)}, then every ${describeHours(p.repeatHours)}.`
                : "Enter both intervals to preview this reminder."}
            </p>
          </form>
        </EditorDialog>
      )}
      {deleting && (
        <Modal
          title="Delete reminder rule?"
          titleId="delete-reminder-title"
          role="alertdialog"
          className="compact"
          busy={busyRule !== null}
          closeDisabled={busyRule !== null}
          onClose={() => setDeleting(null)}
          actions={
            <>
              <button
                type="button"
                className="secondary"
                disabled={busyRule !== null}
                onClick={() => setDeleting(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger-button"
                disabled={busyRule !== null}
                onClick={deleteRule}
              >
                {busyRule !== null ? "Deleting…" : "Delete rule"}
              </button>
            </>
          }
        >
          <p className="dialog-copy">
            Remove the reminder sent after{" "}
            {describeHours(deleting.thresholdHours)} and repeated every{" "}
            {describeHours(deleting.repeatHours)}?
          </p>
          {ruleError && <SubmissionError error={ruleError} />}
        </Modal>
      )}
    </>
  );
}

function CommitteeDirectory({ committees, save, searchPeople, onDirtyChange }) {
  const blankCommittee = {
    code: "",
    name: "",
    groupType: "COMMITTEE",
    chairmanEmail: "",
    defaultSlaDays: null,
    memberEmails: [],
    memberObjectIds: {},
  };
  const [item, setItem] = useState(blankCommittee);
  const baseline = useRef(JSON.stringify(blankCommittee));
  const [editorOpen, setEditorOpen] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [emailDraft, setEmailDraft] = useState("");
  const [directoryUsers, setDirectoryUsers] = useState([]);
  const [directorySearched, setDirectorySearched] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [query, setQuery] = useState("");
  const [listPage, setListPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const memberEmails = Array.isArray(item.memberEmails)
    ? item.memberEmails
    : [];
  const memberObjectIds = item.memberObjectIds || {};
  const filteredCommittees = committees.filter((committee) =>
    `${committee.code} ${committee.name} ${(committee.memberEmails || []).join(" ")}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const safeListPage = Math.min(
    listPage,
    Math.max(1, Math.ceil(filteredCommittees.length / 10)),
  );
  const clearDirectorySearch = () => {
    setEmailDraft("");
    setDirectoryUsers([]);
    setDirectorySearched(false);
    setDirectoryError("");
  };
  const choose = (committee) => {
    const value = {
      ...committee,
      groupType: committee.groupType || "COMMITTEE",
      chairmanEmail: committee.chairmanEmail || "",
      memberEmails: committee.memberEmails || [],
      memberObjectIds: committee.memberObjectIds || {},
    };
    baseline.current = JSON.stringify(value);
    setItem(value);
    setSaveError(null);
    setEditorOpen(true);
    clearDirectorySearch();
  };
  const startNew = () => {
    baseline.current = JSON.stringify(blankCommittee);
    setItem(blankCommittee);
    setSaveError(null);
    setEditorOpen(true);
    clearDirectorySearch();
  };
  useEffect(() => {
    const term = emailDraft.trim();
    if (term.length < 2) {
      setDirectoryUsers([]);
      setDirectorySearched(false);
      setDirectoryError("");
      setSearchingDirectory(false);
      return undefined;
    }
    setDirectoryUsers([]);
    setDirectorySearched(false);
    setSearchingDirectory(true);
    let current = true;
    const timer = window.setTimeout(async () => {
      setSearchingDirectory(true);
      setDirectoryError("");
      try {
        const users = await searchPeople(term);
        if (current) {
          setDirectoryUsers(users);
          setDirectorySearched(true);
        }
      } catch (error) {
        if (current) {
          setDirectoryUsers([]);
          setDirectoryError(
            error.message || "Unable to search the Microsoft Entra directory.",
          );
        }
      } finally {
        if (current) setSearchingDirectory(false);
      }
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [emailDraft, searchPeople]);
  const addDirectoryUser = (person) => {
    const email = person.email.toLowerCase();
    if (memberEmails.some((existing) => existing.toLowerCase() === email)) {
      setDirectoryError("That person has already been added.");
      return;
    }
    setItem({
      ...item,
      memberEmails: [...memberEmails, email],
      memberObjectIds: { ...memberObjectIds, [email]: person.id },
    });
    clearDirectorySearch();
  };
  const removeEmail = (email) => {
    const { [email]: removed, ...remainingObjectIds } = memberObjectIds;
    setItem({
      ...item,
      memberEmails: memberEmails.filter((member) => member !== email),
      memberObjectIds: remainingObjectIds,
      chairmanEmail: item.chairmanEmail === email ? "" : item.chairmanEmail,
    });
  };
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await save({
        ...item,
        code: item.code.trim().toUpperCase(),
        name: item.name.trim(),
        memberEmails,
        memberObjectIds,
      });
      setEditorOpen(false);
      clearDirectorySearch();
    } catch (failure) {
      setSaveError(failure);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <div className="page-heading directory-heading">
        <div>
          <h1>Committee directory</h1>
          <p>Manage committee members, chairmen and review deadlines.</p>
        </div>
        <button type="button" className="primary" onClick={startNew}>
          <Plus size={16} /> Add committee
        </button>
      </div>
      <div className="directory-layout">
        <section className="panel directory-list-panel">
          <div className="directory-list-head">
            <div>
              <h2>
                Committees <span>{committees.length}</span>
              </h2>
            </div>
            <div className="search-box directory-search">
              <Search size={15} />
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setListPage(1);
                }}
                placeholder="Search committees or emails"
                aria-label="Search committees or members"
              />
            </div>
          </div>
          <div className="directory-list">
            {filteredCommittees
              .slice((safeListPage - 1) * 10, safeListPage * 10)
              .map((committee) => (
                <button
                  type="button"
                  key={committee.id}
                  className="committee-card"
                  aria-label={`Edit ${committee.name}`}
                  onClick={() => choose(committee)}
                >
                  <span className="committee-card-icon">
                    <Users size={18} />
                  </span>
                  <span className="committee-card-copy">
                    <strong>
                      <em>{committee.code}</em>
                      {committee.name}
                    </strong>
                    <small>
                      <Mail size={12} />
                      {committee.memberEmails?.length || 0} notification{" "}
                      {committee.memberEmails?.length === 1
                        ? "member"
                        : "members"}
                    </small>
                  </span>
                  <Pencil size={15} aria-hidden="true" />
                </button>
              ))}
            {!filteredCommittees.length && (
              <div className="directory-empty">
                <Users size={22} />
                <strong>
                  {query ? "No matching committees" : "No committees yet"}
                </strong>
                <p>
                  {query
                    ? "Try a different name, code or email."
                    : "Add a committee to set up its reviewers."}
                </p>
                {query && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setQuery("")}
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}
          </div>
          <Pagination
            page={safeListPage}
            size={10}
            total={filteredCommittees.length}
            allowPageSize={false}
            onChange={({ page }) => setListPage(page)}
          />
        </section>
        {editorOpen && (
          <EditorDialog
            title={item.id ? "Edit committee" : "Add committee"}
            titleId="committee-editor-title"
            className="committee-editor"
            dirty={
              JSON.stringify(item) !== baseline.current || !!emailDraft.trim()
            }
            busy={saving}
            onDirtyChange={onDirtyChange}
            onClose={() => {
              setEditorOpen(false);
              clearDirectorySearch();
            }}
            actions={
              <button
                type="submit"
                form="committee-form"
                className="primary"
                disabled={
                  saving ||
                  !item.code.trim() ||
                  !item.name.trim() ||
                  !item.chairmanEmail
                }
              >
                {saving
                  ? "Saving…"
                  : item.id
                    ? "Save changes"
                    : "Create committee"}
              </button>
            }
          >
            <form id="committee-form" onSubmit={submit}>
              {saveError && <SubmissionError error={saveError} />}
              <div className="form-grid">
                <label>
                  Committee code
                  <input
                    value={item.code}
                    required
                    maxLength="30"
                    onChange={(event) =>
                      setItem({
                        ...item,
                        code: event.target.value.toUpperCase(),
                      })
                    }
                    placeholder="BCRC"
                  />
                </label>
                <label>
                  Committee name
                  <input
                    value={item.name}
                    required
                    maxLength="200"
                    onChange={(event) =>
                      setItem({ ...item, name: event.target.value })
                    }
                    placeholder="Board Credit Risk Committee"
                  />
                </label>
                <label>
                  Group type
                  <select
                    value={item.groupType}
                    onChange={(event) =>
                      setItem({ ...item, groupType: event.target.value })
                    }
                  >
                    <option value="COMMITTEE">Committee</option>
                    <option value="BOARD">Board</option>
                  </select>
                  <small>There should be only one Board group.</small>
                </label>
                <label>
                  Default SLA (calendar days)
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={item.defaultSlaDays || ""}
                    onChange={(event) =>
                      setItem({
                        ...item,
                        defaultSlaDays: event.target.value
                          ? +event.target.value
                          : null,
                      })
                    }
                    placeholder="Use portal default"
                  />
                  <small>
                    Optional. Used for new route steps for this committee.
                  </small>
                </label>
              </div>
              <div className="member-editor">
                <div className="member-editor-head">
                  <div>
                    <h3>
                      Notification members <span>{memberEmails.length}</span>
                    </h3>
                    <p>
                      Each address receives an assignment notification for this
                      committee.
                    </p>
                  </div>
                </div>
                <div className="email-entry">
                  <Search size={17} />
                  <input
                    value={emailDraft}
                    onChange={(event) => setEmailDraft(event.target.value)}
                    placeholder="Search Microsoft Entra directory"
                    aria-label="Search Microsoft Entra directory for a notification member"
                    autoComplete="off"
                  />
                  {searchingDirectory && (
                    <Loader
                      className="spin"
                      size={15}
                      aria-label="Searching directory"
                    />
                  )}
                </div>
                {directoryError && (
                  <p className="field-error" role="alert">
                    {directoryError}
                  </p>
                )}
                {directorySearched &&
                  !directoryUsers.length &&
                  !directoryError && (
                    <p className="field-hint" role="status">
                      No matching people. Try another name or email.
                    </p>
                  )}
                <p className="email-helper">
                  Search by name or email, then select a person from the
                  Microsoft Entra directory.
                </p>
                {directoryUsers.length > 0 && (
                  <div
                    className="directory-user-results"
                    role="group"
                    aria-label="Microsoft Entra directory results"
                  >
                    {directoryUsers.map((person) => (
                      <button
                        type="button"
                        key={person.id || person.email}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => addDirectoryUser(person)}
                      >
                        <span>
                          <strong>{person.displayName}</strong>
                          <small>{person.email}</small>
                        </span>
                        <UserPlus size={15} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
                <div
                  className="member-chips"
                  aria-label="Notification member emails"
                >
                  {memberEmails.map((email) => (
                    <span key={email}>
                      <Mail size={12} />
                      {email}
                      <button
                        type="button"
                        onClick={() => removeEmail(email)}
                        aria-label={`Remove ${email}`}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
                {!memberEmails.length && (
                  <div className="member-empty">
                    <Mail size={18} />
                    <span>
                      <strong>No notification members yet</strong>
                      <small>
                        Search the Microsoft Entra directory to add people to
                        this committee.
                      </small>
                    </span>
                  </div>
                )}
                <label>
                  Chairman
                  <select
                    value={item.chairmanEmail}
                    required
                    onChange={(event) =>
                      setItem({ ...item, chairmanEmail: event.target.value })
                    }
                  >
                    <option value="">Select a member</option>
                    {memberEmails.map((email) => (
                      <option key={email} value={email}>
                        {email}
                      </option>
                    ))}
                  </select>
                  <small>The chairman’s final decision is authoritative.</small>
                </label>
              </div>
            </form>
          </EditorDialog>
        )}
      </div>
    </>
  );
}
function DependencyBanner({ readiness, onRetry }) {
  if (!readiness || readiness.ready) return null;
  const unavailable = Object.entries(readiness.dependencies || {}).filter(
    ([, value]) => !value.available,
  );
  return (
    <div className="dependency-banner" role="status">
      <AlertTriangle size={18} />
      <div>
        <strong>Memo submission is temporarily unavailable</strong>
        <p>
          {unavailable
            .map(([name, value]) => `${name}: ${value.message}`)
            .join(" ")}
        </p>
      </div>
      <button className="secondary" onClick={onRetry}>
        Check again
      </button>
    </div>
  );
}
function AppContent({
  account,
  roles,
  department,
  logout,
  token,
  onSessionExpired,
}) {
  const sec = isSecretariat(roles);
  const canViewAll = canViewAllMemos(roles);
  const navigation = usePortalNavigation({ canViewAll, secretariat: sec });
  const { active, setActive, reference: requestedReference } = navigation;
  const [memos, setMemos] = useState([]),
    [dash, setDash] = useState(null),
    [details, setDetails] = useState(null),
    [newOpen, setNewOpen] = useState(false),
    [policies, setPolicies] = useState([]),
    [slaPolicy, setSlaPolicy] = useState(null),
    [committeeDirectory, setCommitteeDirectory] = useState([]),
    [readiness, setReadiness] = useState(null),
    [toast, setToast] = useState(null),
    [loadError, setLoadError] = useState(null),
    [isLoading, setIsLoading] = useState(true),
    [detailsLoading, setDetailsLoading] = useState(false),
    [operation, setOperation] = useState(null);
  const loadVersion = useRef(0);
  const lastDataView = useRef(null);
  const operationInFlight = useRef(false);
  const detailRequest = useRef(0);
  const [detailError, setDetailError] = useState(null);
  const [workspaceDirty, setWorkspaceDirty] = useState(false);
  const [administrationDirty, setAdministrationDirty] = useState(false);
  navigation.blocker.current = () => workspaceDirty || administrationDirty;
  const [reviewerWorkspace, setReviewerWorkspace] = useState(null);
  const reviewerPaths = { review: "/", history: "/reviews/history", help: "/reviews/help" };
  const reviewerPath = requestedReference
    ? navigation.location.state.returnTo?.href?.split("?")[0] || "/"
    : navigation.location.pathname;
  const reviewerView = Object.keys(reviewerPaths).find(key => reviewerPaths[key] === reviewerPath);
  const reviewerMode = !sec && reviewerWorkspace?.member && Boolean(reviewerView);
  const WorkspaceShell = reviewerMode ? ReviewerShell : Shell;
  const [detailAttempt, setDetailAttempt] = useState(0);
  const dataView =
    sec && (active === "settings" || active === "directory") ? active : "memos";

  const user = {
    name: account?.name || account?.username || "Signed-in user",
    email: account?.username || "",
    department: department || account?.idTokenClaims?.department || "",
  };
  const ownerFilter =
    dataView === "memos" && (!canViewAll || active === "mine")
      ? user.email
      : null;
  const loadRouteOptions = useCallback(() => memoApi.routeOptions(token), [token]);
  const loadDepartments = useCallback(
    () => memoApi.directoryUnits(token),
    [token],
  );
  const checkReadiness = useCallback(async () => {
    try {
      const status = await memoApi.readiness(true);
      setReadiness(status);
      return status;
    } catch (error) {
      const unavailable = {
        ready: false,
        dependencies: {
          authentication: {
            available: false,
            message: error.message,
          },
        },
      };
      setReadiness(unavailable);
      return unavailable;
    }
  }, []);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      setLoadError(null);
      if (dataView === "settings") {
        const [reminders, configuredSlaPolicy] = await Promise.all([
          memoApi.reminders(token),
          memoApi.slaPolicy(token),
        ]);
        if (version !== loadVersion.current) return;
        setPolicies(reminders);
        setSlaPolicy(configuredSlaPolicy);
      } else if (dataView === "directory") {
        const configuredCommittees = await memoApi.committees(token);
        if (version !== loadVersion.current) return;
        setCommitteeDirectory(configuredCommittees);
      } else {
        const [m, d, reviews] = await Promise.all([
          memoApi.list(token, null, ownerFilter),
          memoApi.dashboard(token),
          sec ? null : memoApi.reviewerWorkspace(token),
        ]);
        if (version !== loadVersion.current) return;
        setMemos(m);
        setDash(d);
        setReviewerWorkspace(reviews);
      }
    } catch (e) {
      if (version !== loadVersion.current) return;
      if (isExpiredSession(e)) {
        onSessionExpired();
        return;
      }
      setLoadError(e);
    } finally {
      if (version === loadVersion.current) setIsLoading(false);
    }
  }, [token, dataView, ownerFilter, onSessionExpired, sec]);
  useEffect(() => {
    if (lastDataView.current !== dataView) setIsLoading(true);
    lastDataView.current = dataView;
    load();
    return () => {
      loadVersion.current += 1;
    };
  }, [dataView, load]);
  useEffect(() => {
    let cancelled = false;
    let timer;
    let retryDelay = 15000;

    const schedule = (delay) => {
      window.clearTimeout(timer);
      if (!cancelled && document.visibilityState === "visible")
        timer = window.setTimeout(poll, delay);
    };
    const poll = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      const status = await checkReadiness();
      if (cancelled) return;
      if (status.ready) {
        retryDelay = 15000;
        schedule(30000);
      } else {
        schedule(retryDelay);
        retryDelay = Math.min(retryDelay * 2, 120000);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        retryDelay = 15000;
        poll();
      } else window.clearTimeout(timer);
    };

    poll();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [checkReadiness]);
  const dismissToast = useCallback(() => setToast(null), []);
  const notify = useCallback((message, type = "success") => {
    setToast({ id: `${Date.now()}-${Math.random()}`, type, message });
  }, []);
  const run = async (method, ...args) => {
    const labels = {
      create: "Submitting memo…",
      upload: "Uploading document…",
      legal: "Recording Legal decision…",
      route: "Saving approval route…",
      resubmit: "Resubmitting memo…",
      stepDecision: "Recording decision…",
      resume: "Resuming review…",
      saveReminder: "Saving reminder rule…",
      deleteReminder: "Deleting reminder rule…",
      saveSlaPolicy: "Saving SLA policy…",
      saveCommittee: "Saving committee…",
    };
    const label = labels[method];
    if (label) {
      if (operationInFlight.current)
        throw new Error("Another update is already in progress.");
      operationInFlight.current = true;
      setOperation(label);
    }
    try {
      return await memoApi[method](token, ...args);
    } catch (e) {
      if (isExpiredSession(e)) onSessionExpired();
      else notify(e.message || "We could not complete that action.", "error");
      throw e;
    } finally {
      if (label) {
        operationInFlight.current = false;
        setOperation(null);
      }
    }
  };
  const searchDirectoryPeople = useCallback(
    async (query) => {
      try {
        return await memoApi.directoryUsers(token, query);
      } catch (error) {
        if (isExpiredSession(error)) onSessionExpired();
        throw error;
      }
    },
    [token, onSessionExpired],
  );
  const open = (ref) => navigation.openMemo(ref);
  useEffect(() => {
    const version = ++detailRequest.current;
    setDetails(null);
    setWorkspaceDirty(false);
    setDetailError(null);
    if (!requestedReference) {
      setDetailsLoading(false);
      return;
    }
    setDetailsLoading(true);
    memoApi
      .details(token, requestedReference)
      .then((value) => {
        if (version === detailRequest.current) setDetails(value);
      })
      .catch((error) => {
        if (version !== detailRequest.current) return;
        if (isExpiredSession(error)) onSessionExpired();
        else setDetailError(error);
      })
      .finally(() => {
        if (version === detailRequest.current) setDetailsLoading(false);
      });
    return () => {
      detailRequest.current += 1;
    };
  }, [requestedReference, token, detailAttempt]);
  const refresh = async (publishedDocument) => {
    const reference = details?.memo.reference;
    if (publishedDocument && reference) {
      setDetails((current) => {
        if (current?.memo.reference !== reference) return current;
        return {
          ...current,
          documents: [
            publishedDocument,
            ...current.documents.filter(
              (item) => item.id !== publishedDocument.id,
            ),
          ],
        };
      });
    }
    await load();
    if (!reference) return;
    const memoDetails = await run("details", reference);
    const notificationHistory = details?.notificationHistory || null;
    setDetails((current) =>
      current?.memo.reference === reference
        ? { ...memoDetails, notificationHistory }
        : current,
    );
  };
  // Uploads the memo PDF first, then each supporting document. Whatever fails
  // is returned so the submitter can retry just those files.
  const uploadAttachments = async (memo, { pdf, supporting }) => {
    if (pdf) {
      try {
        await run("upload", memo.reference, pdf, false);
      } catch (uploadError) {
        return { memo, uploadError, pendingFiles: { pdf, supporting } };
      }
    }
    const failed = [];
    let uploadError = null;
    for (const item of supporting) {
      try {
        await run("upload", memo.reference, item, false, true);
      } catch (failure) {
        failed.push(item);
        uploadError = failure;
      }
    }
    return failed.length
      ? { memo, uploadError, pendingFiles: { pdf: null, supporting: failed } }
      : { memo };
  };
  const create = async (body, file, supportingFiles = []) => {
    const memo = await run("create", body);
    const uploaded = body.sourceDocumentMode === "UPLOADED" && file;
    if (!uploaded)
      await run(
        "finalDocument",
        memo.reference,
        "REQUEST",
        body.structuredRequest || body.description,
      );
    const result = await uploadAttachments(memo, {
      pdf: uploaded ? file : null,
      supporting: supportingFiles,
    });
    if (result.uploadError) {
      window.setTimeout(() => {
        load();
      }, 0);
      return result;
    }
    setMemos((current) => [
      memo,
      ...current.filter((item) => item.reference !== memo.reference),
    ]);
    window.setTimeout(() => {
      load();
    }, 0);
    return {
      memo,
    };
  };
  const retryUpload = async (reference, pendingFiles) => {
    const result = await uploadAttachments({ reference }, pendingFiles);
    window.setTimeout(() => {
      load();
    }, 0);
    return result;
  };
  const downloadDocument = async (reference, id, fileName) => {
    try {
      const blob = await run("download", reference, id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      link.download = fileName || "memo.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      notify("Document download started.");
    } catch {
      /* run already displayed a usable error notification. */
    }
  };
  const viewRegister = (filter) => {
    const params = new URLSearchParams({
      view:
        filter === "ATTENTION" || filter === "OVERDUE"
          ? "attention"
          : filter === "APPROVED_MONTH"
            ? "all"
            : "active",
    });
    if (filter === "OVERDUE") params.set("due", "overdue");
    if (filter === "DEFERRED") params.set("status", "DEFERRED");
    if (filter === "APPROVED_MONTH") params.set("preset", "approved-month");
    navigation.navigate(
      `${viewPaths[canViewAll ? "memos" : "mine"]}?${params}`,
    );
  };
  const content =
    active === "dashboard" ? (
      <Dashboard
        data={dash}
        memos={memos}
        open={open}
        canViewAll={canViewAll}
        viewerEmail={user.email}
        viewRegister={viewRegister}
      />
    ) : active === "settings" ? (
      <Settings
        onDirtyChange={setAdministrationDirty}
        policies={policies}
        slaPolicy={slaPolicy}
        saveSlaPolicy={async (value) => {
          const saved = await run("saveSlaPolicy", value);
          setSlaPolicy(saved);
          notify("Portal SLA default updated.");
        }}
        save={async (p) => {
          await run("saveReminder", p);
          notify("Reminder rule saved.");
          await load();
        }}
        remove={async (id) => {
          await run("deleteReminder", id);
          notify("Reminder rule deleted.");
          await load();
        }}
      />
    ) : active === "directory" ? (
      <CommitteeDirectory
        onDirtyChange={setAdministrationDirty}
        committees={committeeDirectory}
        searchPeople={searchDirectoryPeople}
        save={async (value) => {
          const savedCommittee = await run("saveCommittee", value);
          setCommitteeDirectory((current) => {
            const hasCommittee = current.some(
              (committee) => committee.id === savedCommittee.id,
            );
            const next = hasCommittee
              ? current.map((committee) =>
                  committee.id === savedCommittee.id
                    ? savedCommittee
                    : committee,
                )
              : [...current, savedCommittee];
            return next.sort((left, right) =>
              left.name.localeCompare(right.name),
            );
          });
          notify("Committee directory updated.");
          return savedCommittee;
        }}
      />
    ) : active === "reports" ? (
      <Reports memos={memos} notify={notify} />
    ) : (
      <MemoRegister
        memos={memos}
        active={active}
        open={open}
        search={navigation.location.search}
        onQueryChange={(search) =>
          navigation.navigate(
            `${navigation.location.pathname}${search ? "?" + search : ""}`,
            { replace: true, preserveScroll: true, force: true },
          )
        }
        viewerEmail={user.email}
        secretariat={sec}
      />
    );
  const page = isLoading ? (
    <div className="page-state" role="status" aria-live="polite">
      <Loader className="spin" size={22} /> Loading memo data…
    </div>
  ) : loadError ? (
    <div className="page-state error" role="alert">
      <AlertTriangle size={22} />
      <div>
        <strong>Memo data could not be loaded</strong>
        <p>{loadError.message || "Check your connection and try again."}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setIsLoading(true);
            load();
          }}
        >
          Try again
        </button>
      </div>
    </div>
  ) : (
    content
  );
  const retainReport = active === "reports" && !isLoading && !loadError;
  return (
    <NotificationContext.Provider value={notify}>
      <DialogManager />
      <div inert={operation ? "" : undefined} aria-busy={Boolean(operation)}>
        <WorkspaceShell
          view={reviewerView}
          navigate={view => navigation.navigate(reviewerPaths[view])}
          submissions={() => setActive("mine")}
          active={active}
          setActive={setActive}
          user={user}
          logout={logout}
          onNew={() => setNewOpen(true)}
          secretariat={sec}
          canViewAll={canViewAll}
        >
          {!reviewerMode && reviewerWorkspace?.member && <button className="secondary reviewer-switch" onClick={() => navigation.navigate("/")}>Back to my reviews</button>}
          {retainReport && (
            <div hidden={Boolean(requestedReference)}>{page}</div>
          )}
          {requestedReference ? (
            detailsLoading ? (
              <div className="page-state" role="status">
                <Loader className="spin" size={24} />
                Loading memo…
              </div>
            ) : detailError ? (
              <div className="page-state error" role="alert">
                <div>
                  <strong>Memo could not be opened</strong>
                  <p>{detailError.message}</p>
                  <button
                    type="button"
                    className="secondary"
                    onClick={navigation.goBack}
                  >
                    Back to memos
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => setDetailAttempt((value) => value + 1)}
                  >
                    Try again
                  </button>
                </div>
              </div>
            ) : (
              details?.memo.reference === requestedReference && (
                <EnhancedDetails
                  loadRouteOptions={loadRouteOptions}
                  key={details.memo.reference}
                  details={details}
                  loadDepartments={loadDepartments}
                  secretariat={sec}
                  viewerEmail={user.email}
                  run={run}
                  refresh={refresh}
                  close={reviewerMode && !navigation.location.state.returnTo ? () => navigation.navigate("/") : navigation.goBack}
                  onChairReviewed={reviewerMode ? async () => {
                    await load();
                    navigation.navigate(reviewerPaths.history);
                  } : undefined}
                  backLabel={reviewerMode ? "Back to my reviews" : `Back to ${{ dashboard: "overview", memos: "memo register", mine: "my submissions", reports: "reports" }[navigation.location.state.returnTo?.active || active] || "memos"}`}
                  onDownload={downloadDocument}
                  loadNotificationDeliveries={(page) =>
                    run("notificationDeliveries", details.memo.reference, page)
                  }
                  notify={notify}
                  onDirtyChange={setWorkspaceDirty}
                  section={
                    new URLSearchParams(navigation.location.search).get(
                      "section",
                    ) || "overview"
                  }
                  onSectionChange={(section) =>
                    navigation.navigate(
                      `${navigation.location.pathname}?section=${section}`,
                      { replace: true, preserveScroll: true, force: true },
                    )
                  }
                />
              )
            )
          ) : reviewerMode && !isLoading && !loadError ? (
            <ReviewerQueue workspace={reviewerWorkspace} view={reviewerView} open={navigation.openMemo} />
          ) : (
            !retainReport && page
          )}
        </WorkspaceShell>
        <div className="readiness-wrap">
          <DependencyBanner readiness={readiness} onRetry={checkReadiness} />
        </div>
        {newOpen && (
          <NewMemo
            loadRouteOptions={loadRouteOptions}
            close={() => setNewOpen(false)}
            onComplete={() => {
              setNewOpen(false);
              notify("Memo created successfully.");
            }}
            save={create}
            retryUpload={retryUpload}
            loadDepartments={loadDepartments}
            user={user}
            ready={readiness?.ready === true}
            checkConnection={checkReadiness}
          />
        )}{" "}
        <Toast toast={toast} onDismiss={dismissToast} />
      </div>
      {navigation.pending && (
        <div className="modal-bg">
          <section
            className="modal compact"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-memo-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="leave-memo-title">Leave without saving?</h2>
                <span>Your unsaved changes will be lost.</span>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={navigation.cancelLeave}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={navigation.confirmLeave}
              >
                Leave page
              </button>
            </div>
          </section>
        </div>
      )}
      <OperationOverlay label={operation} />
    </NotificationContext.Provider>
  );
}
export function DemoApp() {
  const [expired, setExpired] = useState(false);
  const demoLogout = useCallback(() => setExpired(true), []);
  if (expired)
    return <SignInScreen retryRequired onSignIn={() => setExpired(false)} />;
  return (
    <>
      <AppContent
        account={{
          name: "Demo Secretariat",
          username: "demo.secretariat@novabank.ng",
        }}
        roles={["MEMO_SECRETARIAT"]}
        token={null}
        onSessionExpired={() => {}}
        logout={demoLogout}
      />
      <ActivitySessionGuard
        onContinue={async () => true}
        onExpire={demoLogout}
        onSignOut={demoLogout}
      />
    </>
  );
}
export default function App() {
  const { instance, accounts, inProgress } = useMsal();
  const authenticated = useIsAuthenticated();
  // MSAL needs to finish processing an Entra redirect before its account cache
  // is reliable. Without this guard, a first-time redirect can briefly look like
  // a signed-out session and leave the user back on the portal sign-in screen.
  const authInProgress = inProgress !== InteractionStatus.None;
  const account = instance.getActiveAccount() || accounts[0];
  const roles = getUserRoles(account);
  const [serverRoles, setServerRoles] = useState(null);
  const [serverDepartment, setServerDepartment] = useState("");
  const [token, setToken] = useState(null);
  const [tokenFailure, setTokenFailure] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionVerified, setSessionVerified] = useState(false);
  const [sessionVerificationError, setSessionVerificationError] =
    useState(null);
  const [sessionRetry, setSessionRetry] = useState(0);
  const returnToSignIn = useCallback(() => {
    preventAutomaticLogin();
    setToken(null);
    setSessionVerified(false);
    setSessionVerificationError(null);
    setSessionExpired(true);
  }, []);
  const signIn = useCallback(() => {
    // Entra returns to the registered SPA root. Keep an emailed memo URL in this
    // tab so the authenticated app can restore and open it after that redirect.
    rememberMemoDeepLink();
    return instance.loginRedirect(loginRequest);
  }, [instance]);
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === logoutEventKey) returnToSignIn();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [returnToSignIn]);
  useEffect(() => {
    let cancelled = false;
    if (!account) {
      setToken(null);
      setTokenFailure(false);
      setSessionVerified(false);
      return undefined;
    }
    setToken(null);
    setTokenFailure(false);
    setSessionVerified(false);
    setSessionVerificationError(null);
    instance
      .acquireTokenSilent({
        ...loginRequest,
        account,
      })
      .then((x) => {
        if (!cancelled) setToken(x.accessToken);
      })
      .catch(() => {
        if (!cancelled) {
          preventAutomaticLogin();
          setTokenFailure(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [account, instance]);
  useEffect(() => {
    let cancelled = false;
    if (!token || tokenFailure || sessionExpired) {
      setSessionVerified(false);
      return undefined;
    }
    setSessionVerificationError(null);
    memoApi
      .session(token)
      .then((session) => {
        if (!cancelled) {
          setServerRoles(Array.isArray(session.roles) ? session.roles : []);
          setServerDepartment(session.department || "");
          setSessionVerified(true);
        }
      })
      .catch((error) => {
        if (!cancelled && isExpiredSession(error)) returnToSignIn();
        else if (!cancelled) setSessionVerificationError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [token, tokenFailure, sessionExpired, returnToSignIn, sessionRetry]);
  const logout = () => {
    preventAutomaticLogin();
    window.localStorage.setItem(logoutEventKey, String(Date.now()));
    return instance.logoutRedirect({
      account,
      postLogoutRedirectUri: window.location.origin,
    });
  };
  const renewInactiveSession = useCallback(async () => {
    try {
      const response = await instance.acquireTokenSilent({
        ...loginRequest,
        account,
        forceRefresh: true,
      });
      if (!response.accessToken)
        throw new Error("Microsoft did not return an access token.");
      await memoApi.session(response.accessToken);
      setToken(response.accessToken);
      setTokenFailure(false);
      setSessionExpired(false);
      return true;
    } catch {
      returnToSignIn();
      return false;
    }
  }, [account, instance, returnToSignIn]);
  const shouldStartAutomaticLogin =
    !authInProgress &&
    !authenticated &&
    !tokenFailure &&
    !sessionExpired &&
    !hasAttemptedAutomaticLogin();
  useEffect(() => {
    if (!shouldStartAutomaticLogin) return;
    preventAutomaticLogin();
    signIn().catch(() => setTokenFailure(true));
  }, [signIn, shouldStartAutomaticLogin]);
  // MSAL reports authentication before the API access token has been acquired.
  // Do not mount AppContent until that token exists; its initial load calls
  // protected endpoints and would otherwise send requests without Authorization.
  // A stale tab can leave MSAL reporting a redirect interaction after the user
  // has signed out elsewhere. First-time visitors begin the Microsoft flow
  // automatically; all recovery states retain an explicit sign-in action.
  if (
    authInProgress ||
    (authenticated && !token && !tokenFailure && !sessionExpired)
  )
    return (
      <AuthLoadingScreen
        message={
          inProgress === InteractionStatus.Logout
            ? "Signing you out…"
            : undefined
        }
      />
    );
  if (shouldStartAutomaticLogin) return <AuthLoadingScreen />;
  if (!authenticated || tokenFailure || sessionExpired)
    return (
      <SignInScreen
        retryRequired={tokenFailure || sessionExpired}
        onSignIn={signIn}
      />
    );
  if (sessionVerificationError)
    return (
      <SessionVerificationError
        error={sessionVerificationError}
        onRetry={() => setSessionRetry((value) => value + 1)}
        onSignOut={logout}
      />
    );
  if (!sessionVerified)
    return <AuthLoadingScreen message="Verifying your session…" />;
  restoreMemoDeepLink();
  return (
    <>
      <AppContent
        account={account}
        roles={serverRoles ?? roles}
        department={serverDepartment}
        token={token}
        onSessionExpired={returnToSignIn}
        logout={logout}
      />
      <ActivitySessionGuard
        onContinue={renewInactiveSession}
        onExpire={returnToSignIn}
        onSignOut={logout}
      />
    </>
  );
}

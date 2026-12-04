import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  FileText,
  HelpCircle,
  History,
  LogOut,
  MessageSquare,
  Pencil,
} from "lucide-react";
import "./reviewer.css";

export const decisionLabels = {
  APPROVED: "Approve",
  CONDITIONAL_APPROVED: "Approve with conditions",
  DECLINED: "Decline",
  RETURNED: "Return for revision",
  DEFERRED: "Defer to next meeting",
};
const dateLabel = (value) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "No date set";
const stageOf = (memo) =>
  memo.route.find(
    (step) =>
      step.status === "ACTIVE" && step.stepOrder === memo.activeStepOrder,
  );

export function ReviewerShell({
  user,
  view,
  navigate,
  logout,
  submissions,
  children,
}) {
  const [large, setLarge] = useState(() => window.sessionStorage.getItem("reviewer-large-text") === "true");
  const toggleTextSize = () => {
    window.sessionStorage.setItem("reviewer-large-text", String(!large));
    setLarge(!large);
  };
  return (
    <div className={`reviewer-app${large ? " reviewer-large" : ""}`}>
      <header className="reviewer-header">
        <div className="reviewer-brand">
          <img src="/nova-logo-dark.png" alt="NOVA Bank" />
          <span>Memo Portal</span>
        </div>
        <div className="reviewer-account">
          <span>{user.name}</span>
          <button onClick={toggleTextSize} aria-pressed={large}>
            {large ? "Standard text" : "Larger text"}
          </button>
          <button onClick={logout}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </header>
      <nav className="reviewer-nav" aria-label="Reviewer menu">
        {[
          ["review", "For my review", FileText],
          ["history", "My past reviews", History],
          ["help", "Help", HelpCircle],
        ].map(([id, label, Icon]) => (
          <button
            key={id}
            aria-current={view === id ? "page" : undefined}
            onClick={() => navigate(id)}
          >
            <Icon size={20} />
            {label}
          </button>
        ))}
      </nav>
      <main id="main-content" tabIndex={-1} className="reviewer-main">{children}</main>
      <footer className="reviewer-footer">
        <span>Board and committee reviews</span>
        <button onClick={submissions}>Open submission workspace</button>
      </footer>
    </div>
  );
}

export function ReviewerQueue({ workspace, view, open }) {
  if (view === "help")
    return (
      <div className="reviewer-stack">
        <h1>Help with your review</h1>
        <section className="reviewer-card">
          <h2>Review a memo in three steps</h2>
          <p>1. Open a memo in For my review.</p>
          <p>
            2. Open the PDF in Documents to read or annotate it. Use Activity to add a comment.
          </p>
          <p>3. Choose your decision, check it, then confirm.</p>
        </section>
        <section className="reviewer-card">
          <h2>Need assistance?</h2>
          <p>
            Contact Company Secretariat through your usual internal contact
            channel for access or decision corrections.
          </p>
          <p>
            Use Larger text for easier reading. If you need to submit your own
            memo, open the submission workspace below.
          </p>
        </section>
      </div>
    );
  if (view === "history")
    return (
      <div className="reviewer-stack">
        <h1>My past reviews</h1>
        <p>
          Your recorded decisions. A personal review is separate from the final
          memo outcome.
        </p>
        {workspace.history.length ? (
          workspace.history.map((item, index) => (
            <article
              className="reviewer-card"
              key={`${item.reference}-${item.recordedAt}-${index}`}
            >
              <div className="reviewer-meta">
                <span>{item.reference}</span>
                <span>{dateLabel(item.recordedAt)}</span>
              </div>
              <h2>{item.title}</h2>
              <p>
                Your decision:{" "}
                <strong>
                  {decisionLabels[item.decision] || item.decision}
                </strong>
              </p>
              <p className="reviewer-muted">
                {item.action.includes("MEMBER")
                  ? "Personal review recorded"
                  : "Chairman decision recorded"}
              </p>
              {item.comment && <p className="reviewer-prose">{item.comment}</p>}
            </article>
          ))
        ) : (
          <section className="reviewer-card">
            <h2>No reviews recorded yet</h2>
            <p>Your completed reviews will appear here.</p>
          </section>
        )}
      </div>
    );
  return (
    <div className="reviewer-stack">
      <div>
        <h1>
          {workspace.pending.length
            ? "Memos for your review"
            : "You’re all caught up"}
        </h1>
        <p>Only memos awaiting your decision appear here.</p>
      </div>
      {workspace.pending.map((memo) => (
        <article key={memo.reference} className="reviewer-card">
          <div className="reviewer-meta">
            <span>{stageOf(memo)?.targetName}</span>
            <span>Review by {dateLabel(memo.dueAt)}</span>
          </div>
          <h2>{memo.title}</h2>
          {memo.decisionRequested && <p>{memo.decisionRequested}</p>}
          <div className="reviewer-row">
            <span className="reviewer-muted">From {memo.department}</span>
            <button
              className="reviewer-primary"
              onClick={() => open(memo.reference)}
            >
              Review memo <ArrowRight size={18} />
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

export function ReviewerDetail({
  details,
  run,
  close,
  onRecorded,
  onDownload,
  PdfReview,
  onNavigationGuard,
}) {
  const { memo } = details,
    active = stageOf(memo),
    chairman = details.stageChairman;
  const eligible =
    details.canReviewStage &&
    ["PENDING_ROUTE_STEP", "BOARD_REVIEW"].includes(memo.status);
  const documents = details.documents.filter((d) => !d.supportingDocument);
  const latest = documents.find((d) => !d.signedDocument) || documents[0];
  const [selectedDocument, setSelectedDocument] = useState(latest);
  const [screen, setScreen] = useState("overview"),
    [writing, setWriting] = useState(false);
  const [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const [comments, setComments] = useState([]),
    [annotations, setAnnotations] = useState([]);
  const [collaborationError, setCollaborationError] = useState(null),
    [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState(""),
    [choice, setChoice] = useState(""),
    [note, setNote] = useState(""),
    [date, setDate] = useState("");
  const [hidden, setHidden] = useState(memo.hideRawCommentsFromOwner),
    [message, setMessage] = useState("");
  const [pendingInk, setPendingInk] = useState(null),
    [loadingCollaboration, setLoadingCollaboration] = useState(true);
  const heading = useRef(null),
    commentField = useRef(null),
    inFlight = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => {
    heading.current?.focus();
  }, [screen]);
  useEffect(() => {
    if (commentsOpen) commentField.current?.focus();
  }, [commentsOpen]);
  const loadCollaboration = async () => {
    setLoadingCollaboration(true);
    setCollaborationError(null);
    try {
      const [c, a] = await Promise.all([
        run("comments", memo.reference),
        run("annotations", memo.reference),
      ]);
      if (mounted.current) {
        setComments(c);
        setAnnotations(a);
      }
    } catch (e) {
      if (mounted.current)
        setCollaborationError(e.message || "Review notes could not be loaded.");
    } finally {
      if (mounted.current) setLoadingCollaboration(false);
    }
  };
  useEffect(() => {
    loadCollaboration();
  }, [memo.reference]);
  const task = async (fn) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current)
        setError(
          e.message || "The action could not be completed. Please try again.",
        );
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const read = (draw = false, document = latest) =>
    task(async () => {
      if (!document)
        throw new Error(
          "The memo document is not available yet. Contact Secretariat.",
        );
      if (!url || selectedDocument?.id !== document.id) {
        const blob = await run("download", memo.reference, document.id);
        if (!mounted.current) return;
        setUrl(URL.createObjectURL(blob));
      }
      setSelectedDocument(document);
      setWriting(draw && document.contentType === "application/pdf");
      setScreen("document");
    });
  const saveComment = () =>
    task(async () => {
      const saved = await run("addComment", memo.reference, {
        text: draft.trim(),
        ownerVisible: !hidden,
      });
      setComments((current) => [...current, saved]);
      setDraft("");
      setMessage("Comment saved.");
    });
  // Keep failed strokes available for an explicit retry; never claim a failed save succeeded.
  const saveInk = (page, strokeData) =>
    task(async () => {
      const stroke = { page, strokeData, ownerVisible: !hidden };
      setPendingInk(stroke);
      const saved = await run("addAnnotation", memo.reference, stroke);
      setAnnotations((current) => [...current, saved]);
      setPendingInk(null);
      setMessage("Handwriting saved.");
    });
  const reviewDecision = () => {
    setError(null);
    if (!choice) {
      setError("Choose your decision.");
      return;
    }
    if (
      ["CONDITIONAL_APPROVED", "RETURNED", "DEFERRED"].includes(choice) &&
      !note.trim()
    ) {
      setError(
        choice === "CONDITIONAL_APPROVED"
          ? "Enter the conditions for approval."
          : "Enter a rationale for this decision.",
      );
      return;
    }
    if (choice === "DEFERRED" && !date) {
      setError("Choose the next meeting date.");
      return;
    }
    setScreen("confirm");
  };
  const submit = () =>
    task(async () => {
      if (!eligible)
        throw new Error("This memo is no longer available for your decision.");
      const body = { decision: choice, comment: note };
      if (["RETURNED", "DEFERRED"].includes(choice)) {
        if (!chairman || memo.status === "BOARD_REVIEW")
          throw new Error(
            "This decision requires the assigned committee chairman.",
          );
        await run("stepDecision", memo.reference, active.stepOrder, {
          ...body,
          nextMeetingDate: choice === "DEFERRED" ? date : null,
        });
      } else if (memo.status === "BOARD_REVIEW")
        await run("boardMemberDecision", memo.reference, body);
      else await run("memberDecision", memo.reference, active.stepOrder, body);
      // A final decision can revoke access immediately. Refresh the queue, not memo details.
      setScreen("done");
      onRecorded();
    });
  const canAnnotate =
    eligible &&
    !loadingCollaboration &&
    !collaborationError &&
    !busy &&
    !pendingInk;
  const hasDraft = Boolean(draft.trim() || pendingInk);
  const allowLeave = () =>
    !inFlight.current &&
    (!(screen !== "done" && (hasDraft || note.trim() || choice)) ||
      window.confirm(
        "You have an unsaved review. Leave this memo without saving it?",
      ));
  useEffect(() => {
    onNavigationGuard?.(allowLeave);
    const beforeUnload = (event) => {
      if (screen !== "done" && (hasDraft || note.trim() || choice)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      onNavigationGuard?.(() => true);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [hasDraft, note, choice, screen, busy, onNavigationGuard]);
  const leave = () => {
    if (allowLeave()) close();
  };
  const commentPanel = (
    <section className="reviewer-card" aria-label="Review comments">
      <div className="reviewer-row">
        <h2>Review comments</h2>
        <button
          disabled={
            !eligible ||
            busy ||
            loadingCollaboration ||
            Boolean(collaborationError)
          }
          onClick={() => setCommentsOpen(!commentsOpen)}
        >
          <MessageSquare size={18} />
          {commentsOpen ? "Close comment box" : "Add comment"}
        </button>
      </div>
      <p className="reviewer-muted">
        Comments and handwriting are part of the shared review record.{" "}
        {hidden
          ? "Raw comments are hidden from the memo owner."
          : "The memo owner can see notes marked as owner-visible."}
      </p>
      {loadingCollaboration && <p role="status">Loading review notes…</p>}
      {collaborationError && (
        <div role="alert">
          <p>{collaborationError}</p>
          <button onClick={loadCollaboration}>Retry loading notes</button>
        </div>
      )}
      {comments.map((item) => (
        <article className="reviewer-comment" key={item.id}>
          <strong>{item.author}</strong>
          <span className="reviewer-muted"> · {dateLabel(item.createdAt)}</span>
          <p className="reviewer-prose">{item.text}</p>
        </article>
      ))}
      {!loadingCollaboration && !collaborationError && !comments.length && (
        <p className="reviewer-muted">No comments yet.</p>
      )}
      {commentsOpen && (
        <>
          <label>
            Your comment
            <textarea
              ref={commentField}
              value={draft}
              maxLength={4000}
              onChange={(e) => setDraft(e.target.value)}
              disabled={busy}
            />
          </label>
          <button
            className="reviewer-primary"
            disabled={
              busy ||
              loadingCollaboration ||
              Boolean(collaborationError) ||
              !draft.trim()
            }
            onClick={saveComment}
          >
            Save comment
          </button>
        </>
      )}
      {eligible && (
        <details>
          <summary>Comment visibility</summary>
          <label className="reviewer-checkbox">
            <input
              type="checkbox"
              checked={hidden}
              disabled={busy}
              onChange={(e) => {
                const value = e.target.checked;
                task(async () => {
                  await run("visibility", memo.reference, {
                    hideWorkflowFromOwner: memo.hideWorkflowFromOwner,
                    hideRawCommentsFromOwner: value,
                  });
                  setHidden(value);
                  setMessage("Comment visibility saved.");
                });
              }}
            />
            Hide raw reviewer comments from the memo owner
          </label>
          <p className="reviewer-muted">
            When hidden, the owner sees Secretariat-refined comments only.
          </p>
        </details>
      )}
    </section>
  );
  const actions = [
    ["APPROVED", "Approve"],
    ["CONDITIONAL_APPROVED", "Approve with conditions"],
    ["DECLINED", "Decline"],
    ...(chairman && memo.status !== "BOARD_REVIEW"
      ? [
          ["RETURNED", "Return for revision"],
          ["DEFERRED", "Defer to next meeting"],
        ]
      : []),
  ];
  const consequence = !chairman
    ? "This records your personal review. The chairman makes the final decision for this stage."
    : choice === "APPROVED"
      ? "This approves the current stage and moves the memo to its next required stage, or completes it if no stages remain."
      : choice === "CONDITIONAL_APPROVED"
        ? "This sends the memo to Secretariat for follow-up on your conditions. It will return for a final decision."
        : choice === "DECLINED"
          ? "This declines and closes the memo."
          : choice === "RETURNED"
            ? "This sends the memo to its originator for revision."
            : "This defers the review until Secretariat resumes it for the next meeting.";
  return (
    <div className="reviewer-stack">
      <button className="reviewer-back" disabled={busy} onClick={leave}>
        <ArrowLeft size={18} /> Back to my memos
      </button>
      <div>
        <p className="reviewer-muted">
          {memo.reference} · {active?.targetName || "Memo review"}
        </p>
        <h1 ref={heading} tabIndex={-1}>
          {screen === "done"
            ? "Your decision has been recorded"
            : screen === "confirm"
              ? "Confirm your decision"
              : screen === "decision"
                ? "Record your decision"
                : memo.title}
        </h1>
      </div>
      {error && (
        <div className="reviewer-error" role="alert">
          {error}
          {pendingInk && (
            <button
              disabled={busy}
              onClick={() => saveInk(pendingInk.page, pendingInk.strokeData)}
            >
              Retry saving handwriting
            </button>
          )}
        </div>
      )}
      <p className="reviewer-feedback" role="status">
        {busy ? "Please wait…" : message}
      </p>
      {screen === "overview" && (
        <>
          <div className="reviewer-meta">
            <span>
              From {memo.ownerName} · {memo.department}
            </span>
            <span>Review by {dateLabel(memo.dueAt)}</span>
          </div>
          {memo.decisionRequested && (
            <section className="reviewer-note">
              <h2>Decision requested</h2>
              <p className="reviewer-prose">{memo.decisionRequested}</p>
            </section>
          )}
          <section className="reviewer-card">
            <h2>Memo overview</h2>
            <p className="reviewer-prose">
              {memo.description ||
                "Read the memo document for the full request."}
            </p>
            {memo.conditionalConditions && (
              <>
                <h3>Conditions to resolve</h3>
                <p className="reviewer-prose">{memo.conditionalConditions}</p>
              </>
            )}
          </section>
          <div className="reviewer-actions">
            <button
              className="reviewer-primary"
              disabled={busy || !latest}
              onClick={() => read()}
            >
              Read full memo <ArrowRight size={18} />
            </button>
            <button
              disabled={!canAnnotate || !latest}
              onClick={() => read(true)}
            >
              <Pencil size={18} /> Write on memo
            </button>
            <button
              disabled={!eligible || busy}
              onClick={() => setCommentsOpen(true)}
            >
              Add comment
            </button>
          </div>
          {!latest && (
            <p>The memo document is not available. Contact Secretariat.</p>
          )}
          <details>
            <summary>All documents ({details.documents.length})</summary>
            <div className="reviewer-stack">
              {details.documents.map((document) => (
                <article className="reviewer-card" key={document.id}>
                  <h3>{document.fileName}</h3>
                  <p className="reviewer-muted">
                    {document.supportingDocument
                      ? "Supporting document"
                      : document.signedDocument
                        ? "Signed document"
                        : "Memo document"}{" "}
                    · Version {document.versionNumber}
                  </p>
                  <div className="reviewer-actions">
                    {(document.contentType === "application/pdf" ||
                      document.contentType?.startsWith("image/")) && (
                      <button
                        disabled={busy || Boolean(pendingInk)}
                        onClick={() => read(false, document)}
                      >
                        View {document.fileName}
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        task(() =>
                          onDownload(
                            memo.reference,
                            document.id,
                            document.fileName,
                          ),
                        )
                      }
                    >
                      Download {document.fileName}
                    </button>
                  </div>
                </article>
              ))}
              {!details.documents.length && (
                <p>No documents have been added.</p>
              )}
            </div>
          </details>
          <details>
            <summary>Supporting information</summary>
            {memo.legalDecision && (
              <p>
                Legal review:{" "}
                {memo.legalDecision.replaceAll("_", " ").toLowerCase()}
              </p>
            )}
            {memo.legalComment && (
              <p className="reviewer-prose">{memo.legalComment}</p>
            )}
          </details>
          {commentPanel}
          {eligible ? (
            <button
              className="reviewer-primary"
              disabled={busy || hasDraft}
              onClick={() => setScreen("decision")}
            >
              Continue to my decision <ArrowRight size={18} />
            </button>
          ) : (
            <p className="reviewer-note">
              This memo is not currently awaiting your decision.
            </p>
          )}
        </>
      )}
      {screen === "document" && (
        <>
          <div className="reviewer-actions">
            <button disabled={busy} onClick={() => setScreen("overview")}>
              Memo overview
            </button>
            <button aria-pressed={!writing} onClick={() => setWriting(false)}>
              Read / scroll
            </button>
            <button
              disabled={
                !canAnnotate ||
                selectedDocument.contentType !== "application/pdf"
              }
              aria-pressed={writing}
              onClick={() => setWriting(true)}
            >
              Write on memo
            </button>
            <button
              disabled={!eligible || busy}
              onClick={() => setCommentsOpen(true)}
            >
              Add comment
            </button>
            <button
              disabled={busy}
              onClick={() =>
                task(() =>
                  onDownload(
                    memo.reference,
                    selectedDocument.id,
                    selectedDocument.fileName,
                  ),
                )
              }
            >
              Download document
            </button>
          </div>
          <p className="reviewer-muted">
            {selectedDocument.fileName} · Version{" "}
            {selectedDocument.versionNumber}.{" "}
            {writing
              ? "Write with a mouse, finger or stylus. Each stroke is saved."
              : "Reading mode. Choose Write on memo to annotate."}
          </p>
          {selectedDocument.contentType === "application/pdf" ? (
            <PdfReview
              key={selectedDocument.id}
              url={url}
              annotations={annotations}
              onSave={saveInk}
              disabled={!canAnnotate}
              readOnly={!writing}
            />
          ) : (
            <img
              src={url}
              alt={selectedDocument.fileName}
              style={{ maxWidth: "100%", height: "auto" }}
            />
          )}
          {commentPanel}
          {eligible && (
            <button
              className="reviewer-primary"
              disabled={busy || hasDraft}
              onClick={() => setScreen("decision")}
            >
              Continue to my decision <ArrowRight size={18} />
            </button>
          )}
        </>
      )}
      {hasDraft && ["overview", "document"].includes(screen) && (
        <p className="reviewer-note">
          Save your comment or retry saving your handwriting before continuing
          to your decision.
        </p>
      )}
      {screen === "decision" && (
        <>
          <p>
            {chairman
              ? "You are the assigned chairman. Your decision determines the outcome of this stage."
              : "Your personal review is recorded. Only the assigned chairman can finalize this stage."}
          </p>
          <fieldset className="reviewer-choices">
            <legend>Your decision</legend>
            {actions.map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="reviewer-decision"
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label>
            {choice === "CONDITIONAL_APPROVED"
              ? "Conditions (required)"
              : ["RETURNED", "DEFERRED"].includes(choice)
                ? "Rationale (required)"
                : "Comment (optional)"}
            <textarea
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {choice === "DEFERRED" && (
            <label>
              Next meeting date (required)
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          )}
          <div className="reviewer-actions">
            <button className="reviewer-primary" onClick={reviewDecision}>
              Review my decision <ArrowRight size={18} />
            </button>
            <button onClick={() => setScreen(url ? "document" : "overview")}>
              Back to memo
            </button>
          </div>
        </>
      )}
      {screen === "confirm" && (
        <>
          <section className="reviewer-card">
            <h2>{memo.title}</h2>
            <p>
              Your decision: <strong>{decisionLabels[choice]}</strong>
            </p>
            {note && <p className="reviewer-prose">{note}</p>}
            {choice === "DEFERRED" && (
              <p>Next meeting: {dateLabel(date + "T12:00:00")}</p>
            )}
          </section>
          <p className="reviewer-note">{consequence}</p>
          <div className="reviewer-actions">
            <button
              disabled={busy}
              className="reviewer-primary"
              onClick={submit}
            >
              Confirm and submit
            </button>
            <button disabled={busy} onClick={() => setScreen("decision")}>
              Go back and edit
            </button>
          </div>
        </>
      )}
      {screen === "done" && (
        <>
          <CheckCircle size={40} />
          <h2>{memo.title}</h2>
          <p className="reviewer-note">
            {decisionLabels[choice]} ·{" "}
            {chairman
              ? "Stage decision recorded."
              : "Your personal review is complete. The chairman’s final decision is still required."}
          </p>
          <p>You can find this decision in My past reviews.</p>
          <button className="reviewer-primary" onClick={close}>
            Back to my memos
          </button>
        </>
      )}
    </div>
  );
}

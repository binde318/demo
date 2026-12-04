import test, { afterEach } from "node:test";
import {
  mount,
  settle,
  click,
  change,
  button,
  buttons,
  label,
  link,
  historyMove,
  calls,
  createFixtureApi,
  act,
  assert,
} from "./harness.mjs";
let app;
afterEach(async () => {
  await app?.close();
  app = null;
});

test("dashboard is a four-metric overview with one five-row attention table", async () => {
  app = await mount({ strict: true });
  assert.equal(document.querySelectorAll(".stat-card").length, 4);
  assert.equal(document.querySelectorAll("main table").length, 1);
  assert.equal(document.querySelectorAll(".memo-row").length, 5);
  assert.equal(document.querySelector(".workspace-bar"), null);
  assert.equal(document.querySelector(".crumb"), null);
  assert.ok(button("Create memo", document.querySelector(".sidebar")));
  await click(button("View all"));
  assert.equal(window.location.pathname, "/memos");
  assert.equal(
    new URLSearchParams(window.location.search).get("view"),
    "attention",
  );
});

test("register paginates, preserves its place through memo navigation, and supports browser history", async () => {
  app = await mount({ path: "/memos?view=all" });
  assert.equal(document.querySelectorAll(".memo-row").length, 10);
  await click(document.querySelector('[aria-label="Next page"]'));
  assert.equal(new URLSearchParams(window.location.search).get("page"), "2");
  const href = document.querySelector(".memo-link").getAttribute("href");
  await click(document.querySelector(".memo-link"));
  assert.equal(window.location.pathname, href);
  assert.ok(document.querySelector(".memo-workspace"));
  assert.equal(document.querySelector(".memo-details-modal"), null);
  await click(button("Back to memo register"));
  assert.equal(window.location.pathname, "/memos");
  assert.equal(new URLSearchParams(window.location.search).get("page"), "2");
  assert.equal(document.querySelector(".memo-link").getAttribute("href"), href);
  await historyMove("forward");
  assert.ok(document.querySelector(".memo-workspace"));
  await historyMove("back");
  assert.equal(document.querySelectorAll(".memo-row").length, 10);
});

test("page sizes, sorting and local search operate over the full register before slicing", async () => {
  app = await mount({ path: "/memos?view=all" });
  await change(document.querySelector('[aria-label="Rows per page"]'), "25");
  assert.equal(document.querySelectorAll(".memo-row").length, 25);
  await click(document.querySelector('[aria-label="Next page"]'));
  await change(document.querySelector('[aria-label="Rows per page"]'), "50");
  assert.equal(document.querySelectorAll(".memo-row").length, 50);
  assert.equal(new URLSearchParams(window.location.search).get("page"), null);
  await click(button("Memo", document.querySelector("thead")));
  assert.equal(
    new URLSearchParams(window.location.search).get("sort"),
    "title-asc",
  );
  await change(
    document.querySelector('[aria-label="Search memos"]'),
    "Technology",
  );
  assert.ok(document.querySelectorAll(".memo-row").length > 0);
  assert.ok(
    [...document.querySelectorAll(".memo-row")].every((row) =>
      row.textContent.toLowerCase().includes("technology"),
    ),
  );
  await change(
    document.querySelector('[aria-label="Search memos"]'),
    "not-a-real-memo",
  );
  assert.match(document.querySelector(".empty-state").textContent, /No memos/);
  await click(button("Clear filters"));
  assert.equal(document.querySelectorAll(".memo-row").length, 50);
  assert.equal(
    app.api.state.calls.filter((call) => call.path === "/memos").length,
    1,
  );
});

test("owner visibility is discoverable, preserves failed edits, and saves the existing flags", async () => {
  app = await mount({ path: "/memos/MEM-2026-0003" });
  assert.equal(document.querySelector(".route-editor-section"), null);
  assert.equal(document.querySelector(".owner-settings"), null);
  await click(button("Owner visibility"));
  const workflow = label("Show workflow to owner").querySelector("input");
  assert.equal(workflow.checked, true);
  await click(workflow);
  app.api.state.failures.set("/memos/MEM-2026-0003/visibility", 1);
  await click(button("Save visibility"));
  assert.equal(
    label("Show workflow to owner").querySelector("input").checked,
    false,
  );
  assert.ok(document.querySelector('.owner-settings [role="alert"]'));
  await click(button("Save visibility"));
  assert.deepEqual(calls(app.api, "/visibility").at(-1).body, {
    hideWorkflowFromOwner: true,
    hideRawCommentsFromOwner: false,
  });
  await click(button("Dashboard", document.querySelector(".sidebar")));
  assert.equal(
    document.querySelector('[aria-labelledby="leave-memo-title"]'),
    null,
  );
});

test("workspace sections retain unsaved notes and navigation uses a styled leave guard", async () => {
  app = await mount({ path: "/memos/MEM-2026-0003" });
  await change(
    label("Rationale").querySelector("textarea"),
    "Review notes in progress",
  );
  await click(button("Documents", document.querySelector(".workspace-tabs")));
  assert.ok(document.querySelector(".workspace-documents"));
  await click(button("Overview", document.querySelector(".workspace-tabs")));
  assert.equal(
    label("Rationale").querySelector("textarea").value,
    "Review notes in progress",
  );
  await click(button("Dashboard", document.querySelector(".sidebar")));
  assert.ok(document.querySelector('[aria-labelledby="leave-memo-title"]'));
  assert.equal(window.location.pathname, "/memos/MEM-2026-0003");
  await click(button("Keep editing"));
  assert.equal(
    label("Rationale").querySelector("textarea").value,
    "Review notes in progress",
  );
  await click(button("Dashboard", document.querySelector(".sidebar")));
  await click(button("Leave page"));
  assert.equal(window.location.pathname, "/");
});

test("browser Back with unsaved edits restores the memo until the user chooses to leave", async () => {
  app = await mount({ path: "/memos?view=all" });
  await click(link("MEM-2026-0003"));
  await change(
    label("Rationale").querySelector("textarea"),
    "Unsaved rationale",
  );
  await historyMove("back");
  assert.ok(document.querySelector('[aria-labelledby="leave-memo-title"]'));
  await click(button("Keep editing"));
  assert.equal(window.location.pathname, "/memos/MEM-2026-0003");
  await historyMove("back");
  await click(button("Leave page"));
  assert.equal(window.location.pathname, "/memos");
  assert.equal(new URLSearchParams(window.location.search).get("view"), "all");
});

test("Legal approval retains the current contract and requires confirmation", async () => {
  app = await mount({ path: "/memos/MEM-2026-0003" });
  await click(button("Approve", document.querySelector(".workspace-review")));
  assert.ok(
    document.querySelector('[aria-labelledby="confirm-decision-title"]'),
  );
  assert.equal(calls(app.api, "/legal-decision").length, 0);
  await click(button("Record decision"));
  assert.deepEqual(calls(app.api, "/legal-decision").at(-1).body, {
    decision: "APPROVED",
    comment: "",
  });
  assert.equal(app.api.state.memos[2].status, "PENDING_ROUTE_STEP");
});

test("member reviews validate conditions and cannot expose Secretariat route controls", async () => {
  app = await mount({ path: "/memos/MEM-2026-0001", role: "member" });
  await click(button("Approve with conditions"));
  assert.match(
    document.querySelector('[role="alert"]').textContent,
    /rationale or conditions/,
  );
  assert.equal(calls(app.api, "/member-decision").length, 0);
  await change(
    label("Review notes").querySelector("textarea"),
    "Subject to the recorded conditions",
  );
  await click(button("Approve with conditions"));
  await click(button("Cancel"));
  assert.equal(calls(app.api, "/member-decision").length, 0);
  await click(button("Approve with conditions"));
  await click(button("Confirm decision"));
  assert.equal(
    calls(app.api, "/member-decision").at(-1).body.decision,
    "CONDITIONAL_APPROVED",
  );
  assert.equal(app.api.state.memos[0].status, "PENDING_ROUTE_STEP");
  await click(button("Owner visibility"));
  assert.equal(document.querySelector(".route-editor-section"), null);
  assert.equal(label("Show workflow to owner"), undefined);
  assert.ok(label("Show reviewer comments to owner"));
});

test("chair deferral requires both rationale and meeting date", async () => {
  app = await mount({ path: "/memos/MEM-2026-0001", role: "chair" });
  await change(
    label("Review notes").querySelector("textarea"),
    "Discuss at the next meeting",
  );
  await click(button("Defer review"));
  assert.equal(
    document.querySelector('[aria-labelledby="review-confirmation-title"]'),
    null,
  );
  await change(
    document.querySelector('.workspace-review input[type="date"]'),
    "2026-12-01",
  );
  await click(button("Defer review"));
  await click(button("Confirm decision"));
  const call = calls(app.api, "/decision").at(-1);
  assert.ok(call);
  assert.equal(call.body.nextMeetingDate, "2026-12-01");
  assert.equal(app.api.state.memos[0].status, "DEFERRED");
});

test("Board decisions use the Board review endpoint", async () => {
  app = await mount({ path: "/memos/MEM-2026-0002", role: "chair" });
  await click(button("Approve"));
  await click(button("Confirm decision"));
  assert.equal(
    calls(app.api, "/board-member-decision").at(-1).body.decision,
    "APPROVED",
  );
});

test("hidden owner workflow remains hidden in the workspace, history and table", async () => {
  const api = createFixtureApi();
  api.state.memos[0].hideWorkflowFromOwner = true;
  api.state.memos[0].hideRawCommentsFromOwner = true;
  app = await mount({ path: "/memos/MEM-2026-0001", role: "originator", api });
  assert.equal(button("Owner visibility"), undefined);
  assert.equal(document.querySelector(".workspace-review"), null);
  assert.ok(
    !document
      .querySelector(".workspace-meta")
      .textContent.includes("Board Credit Risk Committee"),
  );
  await click(button("Activity", document.querySelector(".workspace-tabs")));
  assert.ok(
    !document
      .querySelector(".workspace-activity")
      .textContent.includes("Memo submitted."),
  );
  assert.equal(
    button("Settings", document.querySelector(".workspace-tabs")),
    undefined,
  );
});

test("activity loads on demand, paginates comments and replaces browser prompts with an editor", async () => {
  const api = createFixtureApi();
  api.state.comments.set(
    "MEM-2026-0001",
    Array.from({ length: 32 }, (_, i) => ({
      id: i + 1,
      author: "Example reviewer",
      text: "Comment " + i,
      createdAt: new Date().toISOString(),
    })),
  );
  app = await mount({ path: "/memos/MEM-2026-0001", api });
  assert.equal(
    api.state.calls.filter((c) => c.path.endsWith("/comments")).length,
    0,
  );
  await click(button("Activity", document.querySelector(".workspace-tabs")));
  assert.equal(document.querySelectorAll(".activity-entry").length, 11);
  await click(button("Edit owner-facing note"));
  const dialog = document.querySelector(
    '[aria-labelledby="refine-note-title"]',
  );
  assert.ok(dialog);
  await change(dialog.querySelector("textarea"), "Clear owner-facing wording");
  await click(button("Save note"));
  assert.equal(
    calls(api, "/refinement").at(-1).body.text,
    "Clear owner-facing wording",
  );
  assert.equal(
    document.querySelector('[aria-labelledby="refine-note-title"]'),
    null,
  );
});

test("documents keep prior versions collapsed and support PDF pages and annotation", async () => {
  const api = createFixtureApi();
  const endpoint = "/memos/MEM-2026-0001/annotations";
  api.state.failures.set(endpoint, 1);
  app = await mount({
    api,
    path: "/memos/MEM-2026-0001",
    role: "member",
  });
  await click(button("Approve"));
  assert.equal(button("Confirm decision"), undefined);
  await click(button("Documents", document.querySelector(".workspace-tabs")));
  assert.equal(document.querySelector(".previous-versions").open, false);
  await click(button("Open PDF"));
  await click(button("Retry loading annotations"));
  api.state.failures.set(endpoint, 1);
  const selector = [...document.querySelectorAll("select")].find(
    (s) => s.options[0]?.textContent === "Page 1",
  );
  assert.ok(selector);
  assert.equal(selector.options.length, 2);
  await change(selector, "2");
  const canvas = document.querySelector(
    'canvas[aria-label="Write or draw your memo annotation"]',
  );
  assert.ok(canvas);
  await act(async () => {
    canvas.dispatchEvent(
      new window.MouseEvent("pointerdown", {
        bubbles: true,
        clientX: 10,
        clientY: 20,
      }),
    );
    canvas.dispatchEvent(
      new window.MouseEvent("pointermove", {
        bubbles: true,
        clientX: 40,
        clientY: 50,
      }),
    );
    canvas.dispatchEvent(
      new window.MouseEvent("pointerup", {
        bubbles: true,
        clientX: 40,
        clientY: 50,
      }),
    );
  });
  await settle();
  const firstStroke = calls(app.api, "/annotations").at(-1).body;
  await click(button("Retry saving handwriting"));
  assert.deepEqual(calls(app.api, "/annotations").at(-1).body, firstStroke);
  assert.equal(api.state.annotations.get("MEM-2026-0001").length, 1);
  assert.equal(calls(app.api, "/annotations").at(-1).body.page, 2);
});

test("reports export the four chart datasets", async () => {
  app = await mount({ path: "/reports" });
  await click(button("Export XLSX"));
  assert.deepEqual(Object.keys(globalThis.__exportBook), [
    "Average committee review time", "Committee decisions on time", "Average memo turnaround", "Monthly submissions"
  ]);
  const [, ...months] = globalThis.__exportBook["Monthly submissions"];
  assert.equal(months.reduce((total, [, count]) => total + count, 0), 64);
});

test("detail-read failures can be retried without losing the route", async () => {
  const api = createFixtureApi();
  api.state.failures.set("/memos/MEM-2026-0001", 1);
  app = await mount({ path: "/memos/MEM-2026-0001", api });
  assert.match(
    document.querySelector('[role="alert"]').textContent,
    /could not be opened/,
  );
  await click(button("Try again"));
  assert.ok(document.querySelector(".memo-workspace"));
  assert.equal(window.location.pathname, "/memos/MEM-2026-0001");
});

test("mobile navigation traps focus, hides collapsed administration links, and releases scroll on desktop", async () => {
  app = await mount();
  await click(document.querySelector('[aria-label="Open navigation"]'));
  assert.equal(document.body.style.overflow, "hidden");
  assert.equal(document.activeElement.getAttribute("aria-current"), "page");
  assert.ok(document.querySelector(".content").hasAttribute("inert"));
  const logout = button("Logout");
  await act(async () => {
    logout.focus();
    window.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(
    document.activeElement,
    document.querySelector(".mobile-create"),
  );
  await act(async () => {
    app.media.matches = true;
    app.mediaListeners.forEach((fn) => fn());
  });
  assert.equal(document.body.style.overflow, "");
  assert.equal(
    document
      .querySelector('[aria-label="Open navigation"]')
      .getAttribute("aria-expanded"),
    "false",
  );
});

test("new memo preserves validation and the three-step submission contract", async () => {
  app = await mount({ path: "/memos" });
  await click(button("Create memo", document.querySelector(".sidebar")));
  assert.ok(document.querySelector('[aria-labelledby="new-memo-title"]'));
  await click(button("Continue"));
  assert.ok(document.querySelector(".submission-error"));
  assert.equal(calls(app.api, "/memos").length, 0);
  await change(
    label("Memo title / subject").querySelector("input"),
    "New governance proposal",
  );
  await click(button("Continue"));
  assert.match(
    document.querySelector(".submission-steps .active").textContent,
    /Routing/,
  );
  await click(button("Continue"));
  assert.match(
    document.querySelector(".submission-review").textContent,
    /New governance proposal/,
  );
  await click(button("Submit memo"));
  assert.equal(
    document.querySelector('[aria-labelledby="new-memo-title"]'),
    null,
  );
  assert.equal(
    calls(app.api, "/memos").at(-1).body.title,
    "New governance proposal",
  );
});

test("revision edits are guarded on close and retain the revise/resubmit endpoints", async () => {
  app = await mount({ path: "/memos/MEM-2026-0005", role: "originator" });
  await click(button("Edit and resubmit memo"));
  const modal = document.querySelector('[aria-labelledby="revision-title"]');
  assert.ok(modal);
  const title =
    label("Memo title", modal)?.querySelector("input") ||
    label("Title", modal)?.querySelector("input");
  await change(title, "Revised governance proposal");
  await click(document.querySelector('[aria-label="Close memo revision"]'));
  assert.ok(
    document.querySelector('[aria-labelledby="discard-revision-title"]'),
  );
  await click(button("Keep editing"));
  assert.equal(title.value, "Revised governance proposal");
  const submit = [...modal.querySelectorAll("button")].find((b) =>
    /Save.*resubmit|Resubmit/i.test(b.textContent),
  );
  await click(submit);
  assert.equal(
    calls(app.api, "/revision").at(-1).body.title,
    "Revised governance proposal",
  );
  assert.equal(calls(app.api, "/resubmit").length, 1);
  assert.equal(
    document.querySelector('[aria-labelledby="revision-title"]'),
    null,
  );
});

test("route administration retains edits after failure and saves the existing route payload", async () => {
  app = await mount({ path: "/memos/MEM-2026-0008?section=settings" });
  await change(label("Memo SLA").querySelector("input"), "8");
  await change(
    label("Reason for route change").querySelector("input"),
    "Updated committee schedule",
  );
  app.api.state.failures.set("/memos/MEM-2026-0008/route", 1);
  await click(button("Save route change"));
  assert.equal(label("Memo SLA").querySelector("input").value, "8");
  await click(button("Save route change"));
  const saved = calls(app.api, "/route").at(-1).body;
  assert.equal(saved.slaDays, 8);
  assert.equal(saved.reason, "Updated committee schedule");
  assert.equal(saved.route[0].type, "COMMITTEE");
});

test("PDF uploads retain a failed selection for retry", async () => {
  app = await mount({ path: "/memos/MEM-2026-0001?section=documents" });
  await click(button("Upload PDF"));
  const modal = document.querySelector(
    '[aria-labelledby="upload-document-title"]',
  );
  assert.ok(modal);
  const input = modal.querySelector('input[type="file"]'),
    file = new File(["%PDF-1.4 sample"], "review.pdf", {
      type: "application/pdf",
    });
  await act(async () => {
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
  app.api.state.failures.set("/memos/MEM-2026-0001/documents", 1);
  await click(button("Upload PDF", modal));
  assert.ok(
    document.querySelector('[aria-labelledby="upload-document-title"]'),
  );
  assert.match(
    document.querySelector(".selected-file").textContent,
    /review.pdf/,
  );
  await click(button("Upload PDF", modal));
  assert.equal(
    document.querySelector('[aria-labelledby="upload-document-title"]'),
    null,
  );
  assert.equal(calls(app.api, "/documents").length, 2);
});

test("publishing is restricted to an eligible outcome and produces a final document", async () => {
  app = await mount({ path: "/memos/MEM-2026-0006?section=documents" });
  await change(
    label("Final decision note").querySelector("textarea"),
    "The board approves the proposal.",
  );
  await click(button("Publish approval PDF"));
  assert.ok(document.querySelector(".final-document"));
  assert.ok(
    app.api.state.documents
      .get("MEM-2026-0006")
      .some(
        (d) => d.fileName === "MEM-2026-0006-approval.pdf" && d.signedDocument,
      ),
  );
  assert.equal(
    document.querySelector('[aria-labelledby="leave-memo-title"]'),
    null,
  );
});

test("notification delivery failures do not suppress comments and delivery pages stay bounded", async () => {
  const api = createFixtureApi();
  api.state.comments.set("MEM-2026-0001", [
    { id: 1, author: "Reviewer", text: "A readable comment" },
  ]);
  api.state.deliveries = Array.from({ length: 55 }, (_, i) => ({
    id: i + 1,
    subject: "Memo update " + i,
    recipient: "member@example.test",
    status: "DELIVERED",
    attempts: 1,
    createdAt: new Date().toISOString(),
  }));
  api.state.failures.set("/memos/MEM-2026-0001/notification-deliveries", 1);
  app = await mount({ path: "/memos/MEM-2026-0001?section=activity", api });
  assert.match(
    document.querySelector(".workspace-activity").textContent,
    /A readable comment/,
  );
  assert.ok(document.querySelector('.notification-history [role="alert"]'));
  await click(button("Overview", document.querySelector(".workspace-tabs")));
  await click(button("Activity", document.querySelector(".workspace-tabs")));
  const notifications = document.querySelector(".notification-history");
  assert.equal(notifications.querySelectorAll(".timeline > div").length, 25);
  await click(notifications.querySelector('[aria-label="Next page"]'));
  assert.equal(notifications.querySelectorAll(".timeline > div").length, 25);
  assert.match(notifications.textContent, /Page 2 of 3/);
});

test("workspace dialogs remain interactive while only background branches are inert", async () => {
  app = await mount({ path: "/memos/MEM-2026-0001?section=documents" });
  await click(button("Upload PDF"));
  const dialog = document.querySelector(
    '[aria-labelledby="upload-document-title"]',
  );
  assert.ok(dialog);
  assert.equal(dialog.closest("[inert]"), null);
  assert.ok(document.querySelector(".sidebar").hasAttribute("inert"));
  const last = [...dialog.querySelectorAll("button:not(:disabled)")].at(-1);
  await act(async () => {
    last.focus();
    window.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.ok(dialog.contains(document.activeElement));
  await act(async () =>
    window.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await settle();
  assert.equal(
    document.querySelector('[aria-labelledby="upload-document-title"]'),
    null,
  );
  assert.equal(document.querySelector(".sidebar").hasAttribute("inert"), false);
});

test("numeric reference searches keep the digit one", async () => {
  app = await mount({ path: "/memos?view=all" });
  await change(document.querySelector('[aria-label="Search memos"]'), "1");
  assert.equal(new URLSearchParams(window.location.search).get("q"), "1");
  assert.ok(document.querySelectorAll(".memo-row").length > 0);

});

test("creation is below navigation and is not duplicated in dashboard or register headings", async () => {
  app = await mount();
  const nav = document.querySelector(".sidebar nav"),
    create = button("Create memo", document.querySelector(".sidebar"));
  assert.ok(create);
  assert.ok(nav.nextElementSibling.contains(create));
  assert.equal(
    button("Create memo", document.querySelector(".page-heading")),
    undefined,
  );
  await click(button("Memo register", nav));
  assert.equal(
    button("Create memo", document.querySelector(".page-heading")),
    undefined,
  );
  assert.ok(document.querySelector(".register-controls .register-views"));
  assert.ok(
    document.querySelector('.register-controls [aria-label="Search memos"]'),
  );
  assert.ok(button("Filters", document.querySelector(".register-controls")));
});

test("serial numbers continue across table pages and reset after filtering", async () => {
  app = await mount({ path: "/memos?view=all" });
  assert.equal(document.querySelector("th.serial-column").textContent, "S/N");
  assert.equal(document.querySelector(".serial-number").textContent, "1");
  await click(document.querySelector('[aria-label="Next page"]'));
  assert.equal(document.querySelector(".serial-number").textContent, "11");
  await change(
    document.querySelector('[aria-label="Search memos"]'),
    "Technology",
  );
  assert.equal(document.querySelector(".serial-number").textContent, "1");
});

test("document viewing uses a modal and preserves the workspace section and draft notes", async () => {
  app = await mount({ path: "/memos/MEM-2026-0003" });
  await change(
    label("Rationale").querySelector("textarea"),
    "Keep these notes",
  );
  await click(button("View memo PDF"));
  const dialog = document.querySelector(
    '[aria-labelledby="document-viewer-title"]',
  );
  assert.ok(dialog);
  assert.equal(dialog.closest("[inert]"), null);
  assert.ok(document.querySelector(".workspace-overview"));
  assert.equal(document.querySelector(".memo-document-preview"), null);
  await click(dialog.querySelector('[aria-label^="Close"]'));
  assert.equal(document.querySelector(".document-viewer"), null);
  assert.equal(
    label("Rationale").querySelector("textarea").value,
    "Keep these notes",
  );
});

test("owner visibility is a modal with guarded close and no section change", async () => {
  app = await mount({ path: "/memos/MEM-2026-0003" });
  await click(button("Owner visibility"));
  const modal = document.querySelector(
    '[aria-labelledby="owner-visibility-title"]',
  );
  assert.ok(modal);
  assert.ok(document.querySelector(".workspace-overview"));
  await click(label("Show workflow to owner").querySelector("input"));
  await click(modal.querySelector('[aria-label^="Close"]'));
  assert.ok(
    document.querySelector('[aria-labelledby="discard-visibility-title"]'),
  );
  await click(button("Keep editing"));
  assert.equal(
    label("Show workflow to owner").querySelector("input").checked,
    false,
  );
  await click(button("Save visibility"));
  assert.equal(
    document.querySelector('[aria-labelledby="owner-visibility-title"]'),
    null,
  );
  assert.ok(document.querySelector(".workspace-overview"));
});

test("the dotted upload action drives one hidden picker and keeps multi-file selection intact", async () => {
  app = await mount({ path: "/memos" });
  await click(button("Create memo", document.querySelector(".sidebar")));
  const create = document.querySelector('[aria-labelledby="new-memo-title"]');
  assert.deepEqual(
    [...create.querySelectorAll(".submission-steps span")].map((e) =>
      e.textContent.trim(),
    ),
    ["Details & PDF", "Routing", "Review"],
  );
  assert.ok(
    !create.textContent.includes("Start with the memo and its source document"),
  );
  await change(
    label("Source document", create).querySelector("select"),
    "UPLOADED",
  );
  const input = [...create.querySelectorAll('input[type="file"]')].find(
    (el) => el.getAttribute("aria-label") === "Memo PDF files",
  );
  assert.ok(input);
  assert.equal(input.hidden, true);
  let opened = 0;
  input.click = () => opened++;
  await click(
    input.closest(".file-dropzone").querySelector(".file-dropzone-trigger"),
  );
  assert.equal(opened, 1);
  const files = [
    new File(["%PDF-1.4"], "Main memo.pdf", { type: "application/pdf" }),
    new File(["support"], "Appendix.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
  ];
  await act(async () => {
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
  assert.match(
    create.querySelector(".selected-file-name").textContent,
    /Main memo.pdf/,
  );
  assert.match(
    create.querySelector(".supporting-file-list").textContent,
    /Appendix.docx/,
  );
  await change(
    label("Memo title / subject", create).querySelector("input"),
    "Approval route example",
  );
  await click(button("Continue"));
  assert.match(create.textContent, /first reviewer to the final reviewer/);
  assert.match(create.textContent, /Board reviews it last/);
});

test("reports show four charts without repeating the register", async () => {
  app = await mount({ path: "/reports" });
  assert.equal(document.querySelectorAll("main table").length, 0);
  assert.equal(document.querySelectorAll(".report-insight").length, 4);
});

test("deadline guidance opens beside its column and register filters share the navigation bar", async () => {
  app = await mount({ path: "/memos?view=all" });
  const controls = document.querySelector(".register-controls");
  await click(button("Filters", controls));
  assert.ok(controls.querySelector(".filter-fields"));
  await change(
    controls.querySelector('[aria-label="Filter by memo status"]'),
    "DEFERRED",
  );
  assert.ok(
    [...document.querySelectorAll(".memo-row")].every((row) =>
      row.textContent.includes("Deferred"),
    ),
  );
  const guide = document.querySelector('thead [aria-label="Deadline guide"]');
  await click(guide);
  const dialog = document.querySelector(
    '[aria-labelledby="deadline-guide-title"]',
  );
  assert.ok(dialog);
  assert.equal(
    dialog.querySelectorAll(".deadline-guide-states > div").length,
    3,
  );
  await click(dialog.querySelector('[aria-label^="Close"]'));
  assert.equal(document.querySelector(".deadline-guide-modal"), null);
});

test("reminders start with saved rules and the editor retains failed changes and validates intervals", async () => {
  app = await mount({ path: "/reminders" });
  assert.equal(document.querySelector("#reminder-rule-form"), null);
  assert.equal(document.querySelectorAll(".reminder-rule").length, 1);
  await click(button("Add reminder", document.querySelector(".page-heading")));
  const modal = document.querySelector(
    '[aria-labelledby="reminder-editor-title"]',
  );
  await change(document.getElementById("reminder-threshold"), "0");
  await click(button("Add reminder", modal));
  assert.equal(calls(app.api, "/reminders").length, 0);
  await change(document.getElementById("reminder-threshold"), "48");
  assert.match(modal.querySelector(".reminder-preview").textContent, /2 days/);
  app.api.state.failures.set("/config/reminders", 1);
  await click(button("Add reminder", modal));
  assert.ok(modal.querySelector('[role="alert"]'));
  assert.equal(document.getElementById("reminder-threshold").value, "48");
  await click(button("Add reminder", modal));
  assert.equal(
    document.querySelector('[aria-labelledby="reminder-editor-title"]'),
    null,
  );
  assert.equal(document.querySelectorAll(".reminder-rule").length, 2);
  assert.deepEqual(calls(app.api, "/reminders").at(-1).body, {
    stepType: "COMMITTEE",
    thresholdHours: 48,
    repeatHours: 24,
    recipients: "",
    enabled: true,
  });
});

test("reminder toggles persist and deletion confirms, retains a failed rule, then retries", async () => {
  app = await mount({ path: "/reminders" });
  await click(document.querySelector(".reminder-toggle"));
  assert.equal(
    document.querySelector(".reminder-toggle").getAttribute("aria-pressed"),
    "false",
  );
  assert.equal(calls(app.api, "/reminders/1").at(-1).body.enabled, false);
  await click(button("Delete"));
  await click(
    button(
      "Cancel",
      document.querySelector('[aria-labelledby="delete-reminder-title"]'),
    ),
  );
  assert.equal(
    calls(app.api, "/reminders/1").filter((call) => call.method === "DELETE")
      .length,
    0,
  );
  await click(button("Delete"));
  app.api.state.failures.set("/config/reminders/1", 1);
  await click(button("Delete rule"));
  assert.ok(
    document.querySelector(
      '[aria-labelledby="delete-reminder-title"] [role="alert"]',
    ),
  );
  assert.equal(document.querySelectorAll(".reminder-rule").length, 1);
  await click(button("Delete rule"));
  assert.equal(document.querySelectorAll(".reminder-rule").length, 0);
});

test("committee editing is on demand, protects drafts and restores focus through nested dialogs", async () => {
  app = await mount({ path: "/committees" });
  assert.equal(document.querySelector("#committee-form"), null);
  await click(document.querySelector(".committee-card"));
  const modal = document.querySelector(
    '[aria-labelledby="committee-editor-title"]',
  );
  await change(
    label("Committee name", modal).querySelector("input"),
    "Updated committee",
  );
  const close = modal.querySelector('[aria-label="Close Edit committee"]');
  await act(async () => close.focus());
  await click(close);
  assert.ok(
    document.querySelector(
      '[aria-labelledby="committee-editor-title-discard"]',
    ),
  );
  await click(button("Keep editing"));
  assert.equal(document.activeElement, close);
  assert.equal(document.body.classList.contains("dialog-open"), true);
  assert.equal(
    label("Committee name", modal).querySelector("input").value,
    "Updated committee",
  );
  await click(close);
  await click(button("Discard changes"));
  assert.equal(document.querySelector("#committee-form"), null);
  assert.equal(document.body.classList.contains("dialog-open"), false);
  assert.equal(calls(app.api, "/committees/1").length, 0);
});

test("committee edits keep membership and chairman payloads through save failure", async () => {
  app = await mount({ path: "/committees" });
  await click(document.querySelector(".committee-card"));
  const modal = document.querySelector(
    '[aria-labelledby="committee-editor-title"]',
  );
  await change(
    label("Committee name", modal).querySelector("input"),
    "Updated risk committee",
  );
  app.api.state.failures.set("/config/committees/1", 1);
  await click(button("Save changes", modal));
  assert.ok(modal.querySelector('[role="alert"]'));
  assert.equal(
    label("Committee name", modal).querySelector("input").value,
    "Updated risk committee",
  );
  await click(button("Save changes", modal));
  const payload = calls(app.api, "/committees/1").at(-1).body;
  assert.equal(payload.chairmanEmail, "chair@example.test");
  assert.deepEqual(payload.memberEmails, [
    "chair@example.test",
    "member@example.test",
  ]);
  assert.deepEqual(payload.memberObjectIds, {});
  assert.match(
    document.querySelector(".directory-list").textContent,
    /Updated risk committee/,
  );
  assert.equal(document.querySelector("#committee-form"), null);
});

test("new committees search the directory and keep selected directory identifiers", async () => {
  app = await mount({ path: "/committees" });
  await click(button("Add committee"));
  const modal = document.querySelector(
    '[aria-labelledby="committee-editor-title"]',
  );
  await change(label("Committee code", modal).querySelector("input"), "new");
  await change(
    label("Committee name", modal).querySelector("input"),
    "New committee",
  );
  await change(
    modal.querySelector(
      '[aria-label="Search Microsoft Entra directory for a notification member"]',
    ),
    "alex",
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  await settle();
  await click(modal.querySelector(".directory-user-results button"));
  await change(
    label("Chairman", modal).querySelector("select"),
    "alex@example.test",
  );
  await click(button("Create committee", modal));
  const payload = calls(app.api, "/committees").at(-1).body;
  assert.equal(payload.code, "NEW");
  assert.equal(payload.chairmanEmail, "alex@example.test");
  assert.deepEqual(payload.memberObjectIds, {
    "alex@example.test": "example-person",
  });
  assert.equal(document.querySelectorAll(".committee-card").length, 3);
});

test("committee lists paginate without nested scrolling and searches reset the page", async () => {
  const api = createFixtureApi();
  api.state.committees = Array.from({ length: 23 }, (_, i) => ({
    ...api.state.committees[0],
    id: i + 1,
    code: `C${i + 1}`,
    name: `Committee ${i + 1}`,
  }));
  app = await mount({ path: "/committees", api });
  assert.equal(document.querySelectorAll(".committee-card").length, 10);
  await click(document.querySelector('[aria-label="Next page"]'));
  assert.match(
    document.querySelector(".pagination").textContent,
    /Page 2 of 3/,
  );
  await change(
    document.querySelector('[aria-label="Search committees or members"]'),
    "Committee 23",
  );
  assert.equal(document.querySelectorAll(".committee-card").length, 1);
  assert.match(
    document.querySelector(".committee-card").textContent,
    /Committee 23/,
  );
});

test("browser Back protects an administration draft until the user leaves", async () => {
  app = await mount({ path: "/memos" });
  await click(button("Administration"));
  await click(button("Committees", document.querySelector(".sidebar")));
  await click(document.querySelector(".committee-card"));
  await change(label("Committee name").querySelector("input"), "Keep my edits");
  await historyMove("back");
  assert.ok(document.querySelector('[aria-labelledby="leave-memo-title"]'));
  await click(button("Keep editing"));
  assert.equal(
    label("Committee name").querySelector("input").value,
    "Keep my edits",
  );
  await historyMove("back");
  await click(button("Leave page"));
  assert.equal(window.location.pathname, "/memos");
  assert.equal(document.body.classList.contains("dialog-open"), false);
});

test("SLA edits guard navigation, retain failures and save the same policy contract", async () => {
  app = await mount({ path: "/reminders" });
  await change(document.getElementById("default-sla-days"), "0");
  await click(button("Save default"));
  assert.equal(calls(app.api, "/sla-policy").length, 0);
  await change(document.getElementById("default-sla-days"), "8");
  await click(button("Dashboard", document.querySelector(".sidebar")));
  assert.ok(document.querySelector('[aria-labelledby="leave-memo-title"]'));
  await click(button("Keep editing"));
  app.api.state.failures.set("/config/sla-policy", 1);
  await click(button("Save default"));
  assert.equal(document.getElementById("default-sla-days").value, "8");
  await click(button("Save default"));
  assert.deepEqual(calls(app.api, "/sla-policy").at(-1).body, {
    defaultDays: 8,
  });
  await click(button("Dashboard", document.querySelector(".sidebar")));
  assert.equal(
    document.querySelector('[aria-labelledby="leave-memo-title"]'),
    null,
  );
});

test("shared registers expose incoming filters and completed statuses reveal completed memos", async () => {
  for (const path of [
    "/memos?due=overdue",
    "/my-submissions?status=DEFERRED",
    "/committee-docket?due=week",
  ]) {
    if (app) {
      await app.close();
      app = null;
    }
    app = await mount({
      path,
      role: path.startsWith("/my-submissions") ? "originator" : "secretariat",
    });
    assert.equal(document.querySelector(".filter-fields").hidden, false);
    await change(
      document.querySelector('[aria-label="Filter by memo status"]'),
      "APPROVED",
    );
    assert.equal(
      new URLSearchParams(window.location.search).get("view"),
      "all",
    );
    assert.equal(new URLSearchParams(window.location.search).get("due"), null);
    assert.ok(document.querySelectorAll(".memo-row").length > 0);
    assert.ok(
      [...document.querySelectorAll(".memo-row")].every((row) =>
        row.textContent.includes("Approved"),
      ),
    );
    assert.equal(document.querySelector(".table-wrap").tabIndex, 0);
  }
});

test("signed-in reviewer opens an assignment and sees the recorded decision in personal history", async () => {
  app = await mount({ role: "member", path: "/", signIn: true });
  assert.equal(app.api.state.calls.filter(call => call.path === "/session").length, 1);
  const assignment = document.querySelector(".reviewer-card h2").textContent;
  await click(button("Larger text"));
  await click(button("Help"));
  assert.ok(document.querySelector(".reviewer-large"));
  assert.match(document.querySelector("main").textContent, /Help with your review/);
  await click(button("For my review"));
  await click(button("Review memo"));
  assert.ok(document.querySelector(".workspace-tabs"));
  await click(button("Approve"));
  await click(button("Confirm decision"));
  await click(button("My past reviews"));
  assert.match(document.querySelector("main").textContent, /Personal review recorded/);
  assert.equal(document.querySelector(".reviewer-card h2").textContent, assignment);
  assert.match(document.querySelector(".reviewer-card").textContent, /Approve/);
  await click(button("For my review"));
  assert.ok(!Array.from(document.querySelectorAll(".reviewer-card h2")).some(el => el.textContent === assignment));
});

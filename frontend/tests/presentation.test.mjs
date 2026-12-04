import test from "node:test";
import assert from "node:assert/strict";
import { loadPresentation } from "./harness.mjs";
const {
  attentionMemos,
  attentionPriority,
  deadline,
  approvedThisMonth,
  workflowHidden,
} = await loadPresentation();
const now = Date.parse("2026-11-17T12:00:00Z");
test("overdue classification uses the current instant and excludes closed memos", () => {
  const memo = {
    reference: "A",
    status: "PENDING_ROUTE_STEP",
    dueAt: "2026-11-17T11:00:00Z",
    stageStartedAt: "2026-11-15T11:00:00Z",
  };
  assert.equal(deadline(memo, now).tone, "danger");
  assert.equal(attentionPriority(memo, now), 0);
  assert.equal(
    attentionPriority({ ...memo, status: "APPROVED" }, now),
    Infinity,
  );
  assert.equal(
    deadline({ ...memo, status: "APPROVED" }, now).label,
    "Completed",
  );
});
test("attention queues deduplicate and prioritise overdue, returned, missing files, then upcoming deadlines", () => {
  const rows = [
    {
      reference: "upcoming",
      status: "PENDING_ROUTE_STEP",
      dueAt: "2026-11-20T12:00:00Z",
    },
    { reference: "returned", status: "RETURNED_TO_ORIGINATOR" },
    { reference: "file", status: "AWAITING_ROUTE", attachmentPending: true },
    {
      reference: "late",
      status: "PENDING_ROUTE_STEP",
      dueAt: "2026-11-17T11:00:00Z",
    },
  ];
  assert.deepEqual(
    attentionMemos([...rows, rows[3]], now).map((m) => m.reference),
    ["late", "returned", "file", "upcoming"],
  );
});
test("the monthly approval filter and workflow visibility use the existing data fields", () => {
  assert.equal(
    approvedThisMonth(
      { status: "APPROVED", closedAt: "2026-11-01T00:00:00Z" },
      new Date(now),
    ),
    true,
  );
  assert.equal(
    approvedThisMonth(
      { status: "APPROVED", closedAt: "2026-10-31T23:59:59Z" },
      new Date(now),
    ),
    false,
  );
  assert.equal(
    workflowHidden(
      { hideWorkflowFromOwner: true, ownerEmail: "Owner@Example.Test" },
      "owner@example.test",
      false,
    ),
    true,
  );
  assert.equal(
    workflowHidden(
      { hideWorkflowFromOwner: true, ownerEmail: "owner@example.test" },
      "owner@example.test",
      true,
    ),
    false,
  );
});

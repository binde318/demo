// Sample-only API used by DOM regression tests and the isolated local preview.
export function createFixtureApi(count = 64) {
  const now = Date.now(),
    date = (days) => new Date(now + days * 86400000).toISOString();
  const titles = [
    "Quarterly risk management framework",
    "Technology infrastructure investment",
    "Annual internal audit plan",
    "Branch network expansion strategy",
    "Policy review and governance update",
    "Employee development programme",
    "Operational resilience assessment",
    "Board meeting schedule",
  ];
  const statuses = [
    "PENDING_ROUTE_STEP",
    "BOARD_REVIEW",
    "SECRETARIAT_REVIEW",
    "DEFERRED",
    "RETURNED_TO_ORIGINATOR",
    "APPROVED",
    "DECLINED",
    "AWAITING_ROUTE",
  ];
  const groups = [
    {
      id: 1,
      code: "BCRC",
      name: "Board Credit Risk Committee",
      groupType: "COMMITTEE",
      slaDays: 5,
      chairmanEmail: "chair@example.test",
      memberEmails: ["chair@example.test", "member@example.test"],
      memberObjectIds: {},
    },
    {
      id: 2,
      code: "BACC",
      name: "Board Audit & Compliance Committee",
      groupType: "COMMITTEE",
      slaDays: 5,
      chairmanEmail: "audit@example.test",
      memberEmails: ["audit@example.test"],
      memberObjectIds: {},
    },
  ];
  const state = {
    role: "secretariat",
    committees: structuredClone(groups),
    calls: [],
    failures: new Map(),
    memos: Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      reference: `MEM-2026-${String(i + 1).padStart(4, "0")}`,
      title: `${titles[i % 8]}${i > 7 ? " " + (i + 1) : ""}`,
      status: statuses[i % 8],
      department: [
        "Risk Management",
        "Information Technology",
        "Internal Audit",
        "Strategy",
      ][i % 4],
      ownerName: "Alex Morgan",
      ownerEmail: "owner@example.test",
      description:
        "Review the proposed approach and recommendations for the committee.",
      decisionRequested: "Review and approve the recommendations.",
      structuredRequest: "Supporting information for the committee.",
      submittedAt: date(-i - 1),
      dueAt: date(i % 8 === 0 ? -2 : (i % 8) + 2),
      stageStartedAt: date(-3),
      closedAt: i % 8 === 5 ? date(-1) : null,
      slaDays: 7,
      attachmentPending: i % 8 === 7,
      boardEscalationRequired: i % 8 === 1,
      hideWorkflowFromOwner: false,
      hideRawCommentsFromOwner: false,
      route: [
        {
          id: i + 1,
          stepOrder: 1,
          type: i % 8 === 1 ? "BOARD" : "COMMITTEE",
          targetName: groups[i % 2].name,
          status: i % 8 === 3 ? "DEFERRED" : i % 8 < 2 ? "ACTIVE" : "QUEUED",
          slaDays: 5,
        },
      ],
    })),
    comments: new Map(),
    annotations: new Map(),
    reviews: [],
    documents: new Map(),
    reminders: [
      {
        id: 1,
        stepType: "COMMITTEE",
        thresholdHours: 120,
        repeatHours: 24,
        recipients: "chair@example.test",
        enabled: true,
      },
    ],
    policy: { defaultDays: 5 },
    exportRows: null,
  };
  const initial = structuredClone(state.memos);
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const history = (memo) => [
    {
      id: 1,
      action: "MEMO_CREATED",
      actor: memo.ownerName,
      occurredAt: memo.submittedAt,
      comment: "Memo submitted.",
    },
  ];
  const docs = (memo) => {
    if (!state.documents.has(memo.reference))
      state.documents.set(memo.reference, [
        {
          id: 2,
          fileName: `${memo.reference}.pdf`,
          versionNumber: 2,
          contentType: "application/pdf",
          uploadedAt: date(-1),
          byteSize: 1200,
          sha256: "sample-document-checksum",
          signedDocument: false,
          supportingDocument: false,
        },
        {
          id: 1,
          fileName: `${memo.reference}-v1.pdf`,
          versionNumber: 1,
          contentType: "application/pdf",
          uploadedAt: date(-3),
          byteSize: 1100,
          sha256: "sample-document-checksum",
          signedDocument: false,
          supportingDocument: false,
        },
        {
          id: 3,
          fileName: "Supporting schedule.pdf",
          versionNumber: 1,
          contentType: "application/pdf",
          uploadedAt: date(-1),
          byteSize: 900,
          sha256: "sample-supporting-checksum",
          signedDocument: false,
          supportingDocument: true,
        },
      ]);
    return state.documents.get(memo.reference);
  };
  const fetch = async (input, options = {}) => {
    const url = new URL(input, "http://127.0.0.1:3002"),
      path = url.pathname.replace(/^\/api/, "");
    const method = options.method || "GET";
    let body = {};
    try {
      body = JSON.parse(options.body || "{}");
    } catch {}
    state.calls.push({ path, method, body, search: url.search });
    const failures = state.failures.get(path) || 0;
    if (failures) {
      state.failures.set(path, failures - 1);
      return json({ message: "Sample service temporarily unavailable." }, 503);
    }
    if (path === "/__reset") {
      state.memos = structuredClone(initial);
      state.comments.clear();
      state.documents.clear();
      state.calls = [];
      return json({ ready: true });
    }
    if (path === "/readiness") return json({ ready: true, dependencies: {} });
    if (path === "/reviewer-workspace") {
      const member = ["member", "chair"].includes(state.role);
      return json({member, pending: member ? state.memos.filter(m =>
        ["PENDING_ROUTE_STEP", "BOARD_REVIEW"].includes(m.status) && !state.reviews.some(r => r.reference === m.reference)) : [], history: state.reviews});
    }
    if (path === "/session")
      return json({
        email:
          state.role === "originator"
            ? "owner@example.test"
            : "reviewer@example.test",
        roles:
          state.role === "secretariat"
            ? ["MEMO_SECRETARIAT"]
            : ["MEMO_ORIGINATOR"],
      });
    if (path === "/memos/dashboard")
      return json({
        active: state.memos.filter(
          (m) => !["APPROVED", "DECLINED"].includes(m.status),
        ).length,
        deferred: state.memos.filter((m) => m.status === "DEFERRED").length,
        overdue: state.memos.filter(
          (m) =>
            !["APPROVED", "DECLINED"].includes(m.status) &&
            new Date(m.dueAt).getTime() < now,
        ).length,
        approvedThisMonth: state.memos.filter((m) => m.status === "APPROVED")
          .length,
      });
    if (path === "/config/directory-units")
      return json([
        "Information Technology",
        "Internal Audit",
        "Risk Management",
        "Strategy",
      ]);
    if (path === "/config/sla-policy") {
      if (method !== "GET") state.policy = body;
      return json(state.policy);
    }
    if (path.startsWith("/config/reminders")) {
      if (method === "POST")
        state.reminders.push({
          ...body,
          id: Math.max(0, ...state.reminders.map((rule) => rule.id)) + 1,
        });
      const id = Number(path.split("/").at(-1));
      if (method === "PUT")
        state.reminders = state.reminders.map((rule) =>
          rule.id === id ? { ...body, id } : rule,
        );
      if (method === "DELETE")
        state.reminders = state.reminders.filter((rule) => rule.id !== id);
      return json(method === "GET" ? state.reminders : body || {});
    }
    if (path === "/config/directory-users")
      return json([
        {
          id: "example-person",
          displayName: "Alex Morgan",
          email: "alex@example.test",
        },
      ]);
    if (path === "/config/route-options") return json(state.committees.filter(group => group.groupType !== "BOARD"));
    if (path.startsWith("/config/committees")) {
      if (method === "GET") return json(state.committees);
      const saved = {
        ...body,
        id:
          body.id ||
          Math.max(0, ...state.committees.map((group) => group.id)) + 1,
      };
      state.committees = state.committees.some((group) => group.id === saved.id)
        ? state.committees.map((group) =>
            group.id === saved.id ? saved : group,
          )
        : [...state.committees, saved];
      return json(saved);
    }
    if (path === "/memos" && method === "POST") {
      const memo = {
        ...state.memos[2],
        ...body,
        id: state.memos.length + 1,
        reference: `MEM-2026-${String(state.memos.length + 1).padStart(4, "0")}`,
        ownerEmail: "owner@example.test",
        route: [],
        submittedAt: date(0),
      };
      state.memos.unshift(memo);
      return json(memo);
    }
    if (path === "/memos") {
      const mine = url.searchParams.get("mine"),
        q = (url.searchParams.get("q") || "").toLowerCase();
      return json(
        state.memos.filter(
          (m) =>
            (!mine || m.ownerEmail === mine) &&
            (!q ||
              `${m.reference} ${m.title} ${m.department}`
                .toLowerCase()
                .includes(q)),
        ),
      );
    }
    const match = path.match(/^\/memos\/([^/]+)(.*)$/);
    if (!match) return json([]);
    const memo = state.memos.find(
        (m) => m.reference === decodeURIComponent(match[1]),
      ),
      suffix = match[2];
    if (!memo) return json({ message: "Memo not found" }, 404);
    if (suffix.endsWith("/content"))
      return new Response(minimalPdf(), {
        headers: { "Content-Type": "application/pdf" },
      });
    if (suffix === "/comments") {
      const items = state.comments.get(memo.reference) || [];
      if (method === "POST") {
        items.push({
          id: items.length + 1,
          author: "Example reviewer",
          text: body.text,
          createdAt: date(0),
        });
        state.comments.set(memo.reference, items);
        return json(items.at(-1));
      }
      return json(
        state.role === "originator" && memo.hideRawCommentsFromOwner
          ? items
              .filter((c) => c.refinedText)
              .map((c) => ({ ...c, text: c.refinedText }))
          : items,
      );
    }
    if (suffix.match(/^\/comments\/.*\/refinement$/)) {
      const item = state.comments
        .get(memo.reference)
        ?.find((c) => String(c.id) === suffix.split("/")[2]);
      if (item) item.refinedText = body.text;
      return json(item || {});
    }
    if (suffix === "/annotations") {
      const items = state.annotations.get(memo.reference) || [];
      if (method === "POST") {
        items.push({
          id: items.length + 1,
          pageNumber: body.page,
          strokeData: body.strokeData,
        });
        state.annotations.set(memo.reference, items);
        return json(items.at(-1));
      }
      return json(items);
    }
    if (suffix === "/notification-deliveries") {
      const page = Number(url.searchParams.get("page") || 0),
        items = state.deliveries || [];
      return json({
        deliveries: items.slice(page * 25, (page + 1) * 25),
        page,
        size: 25,
        totalElements: items.length,
        totalPages: Math.ceil(items.length / 25),
        undeliverable: 0,
      });
    }
    if (suffix === "/visibility") Object.assign(memo, body);
    if (suffix === "/legal-decision") {
      memo.legalDecision = body.decision;
      memo.legalComment = body.comment;
      memo.status =
        body.decision === "RETURNED"
          ? "RETURNED_TO_ORIGINATOR"
          : body.decision === "DEFERRED"
            ? "DEFERRED"
            : memo.route.length
              ? "PENDING_ROUTE_STEP"
              : "AWAITING_ROUTE";
    }
    if (suffix === "/route") {
      memo.route = body.route.map((step, i) => ({
        ...step,
        id: i + 1,
        stepOrder: i + 1,
        status: i ? "QUEUED" : "ACTIVE",
      }));
      memo.slaDays = body.slaDays;
      memo.boardEscalationRequired = body.boardEscalationRequired;
    }
    if (suffix === "/revision") Object.assign(memo, body);
    if (suffix === "/resubmit") memo.status = "SECRETARIAT_REVIEW";
    if (suffix.endsWith("/resume")) memo.status = "PENDING_ROUTE_STEP";
    if (suffix.endsWith("/member-decision") || suffix === "/board-member-decision" || suffix.endsWith("/decision")) {
      state.reviews.push({reference: memo.reference, title: memo.title, decision: body.decision, comment: body.comment,
        action: state.role === "chair" ? "CHAIRMAN_DECISION_RECORDED" : "MEMBER_DECISION_RECORDED", recordedAt: new Date().toISOString()});
      if (state.role === "chair")
        memo.status =
          body.decision === "APPROVED"
            ? "APPROVED"
            : body.decision === "DECLINED"
              ? "DECLINED"
              : body.decision === "RETURNED"
                ? "RETURNED_TO_ORIGINATOR"
                : body.decision === "DEFERRED"
                  ? "DEFERRED"
                  : "SECRETARIAT_REVIEW";
      return json({ id: 1, decision: body.decision });
    }
    if (suffix === "/documents" || suffix === "/final-document") {
      const outcome = (
        url.searchParams.get("outcome") || "REQUEST"
      ).toLowerCase();
      const doc = {
        ...docs(memo)[0],
        id: Date.now(),
        fileName:
          suffix === "/final-document"
            ? `${memo.reference}-${outcome}.pdf`
            : "Uploaded memo.pdf",
        versionNumber: docs(memo).length + 1,
        signedDocument: outcome !== "request",
        supportingDocument: url.searchParams.get("supporting") === "true",
      };
      docs(memo).unshift(doc);
      return json(doc);
    }
    if (suffix) return json(memo);
    const hidden = state.role === "originator" && memo.hideWorkflowFromOwner;
    return json({
      memo,
      documents: docs(memo),
      auditTrail: hidden ? [] : history(memo),
      canUploadDocument: true,
      canReviewStage:
        ["member", "chair"].includes(state.role) &&
        ["PENDING_ROUTE_STEP", "BOARD_REVIEW"].includes(memo.status),
      stageChairman: state.role === "chair",
    });
  };
  return { state, fetch };
}

export function minimalPdf() {
  const content =
    "BT /F1 18 Tf 60 750 Td (Sample NOVA memo) Tj 0 -32 Td /F1 12 Tf (Local preview document. No live data.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let text = "%PDF-1.4\n",
    offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = text.length;
  text += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => String(n).padStart(10, "0") + " 00000 n ")
    .join(
      "\n",
    )}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return text;
}

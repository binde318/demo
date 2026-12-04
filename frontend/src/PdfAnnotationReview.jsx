import { useEffect, useRef, useState } from "react";

function AnnotationPad({
  onSave,
  annotations = [],
  disabled,
  overlay = false,
  pageHeight = 600,
  readOnly = false,
}) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const points = useRef([]);
  const point = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * 1000),
      y: Math.round(((event.clientY - rect.top) / rect.height) * pageHeight),
    };
  };
  const start = (event) => {
    if (disabled || readOnly) return;
    drawing.current = true;
    points.current = [point(event)];
    canvasRef.current.setPointerCapture(event.pointerId);
  };
  const move = (event) => {
    if (!drawing.current) return;
    const next = point(event);
    const previous = points.current.at(-1);
    const context = canvasRef.current.getContext("2d");
    context.strokeStyle = "#0b5cab";
    context.lineWidth = 2;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(
      (previous.x / 1000) * canvasRef.current.width,
      (previous.y / pageHeight) * canvasRef.current.height,
    );
    context.lineTo(
      (next.x / 1000) * canvasRef.current.width,
      (next.y / pageHeight) * canvasRef.current.height,
    );
    context.stroke();
    points.current.push(next);
  };
  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (points.current.length > 1) onSave(JSON.stringify(points.current));
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#0b5cab";
    context.lineWidth = 2;
    context.lineCap = "round";
    annotations.forEach((annotation) => {
      try {
        const points = JSON.parse(annotation.strokeData || "[]");
        if (points.length < 2) return;
        context.beginPath();
        context.moveTo(
          (points[0].x / 1000) * canvas.width,
          (points[0].y / pageHeight) * canvas.height,
        );
        points
          .slice(1)
          .forEach((next) =>
            context.lineTo(
              (next.x / 1000) * canvas.width,
              (next.y / pageHeight) * canvas.height,
            ),
          );
        context.stroke();
      } catch {
        /* Ignore a malformed historical stroke without blocking the review surface. */
      }
    });
  }, [annotations, pageHeight]);
  return (
    <canvas
      ref={canvasRef}
      width="1000"
      height={pageHeight}
      style={
        overlay
          ? {
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              touchAction: readOnly ? "auto" : "none",
              pointerEvents: readOnly ? "none" : "auto",
              background: "transparent",
            }
          : {
              width: "100%",
              height: 220,
              border: "1px solid #dce3eb",
              borderRadius: 8,
              touchAction: "none",
            }
      }
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      aria-label="Write or draw your memo annotation"
    />
  );
}
export default function PdfAnnotationReview({
  url,
  annotations,
  onSave,
  disabled,
  readOnly = false,
}) {
  const canvasRef = useRef(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [height, setHeight] = useState(1414);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    let loadingTask;
    const render = async () => {
      try {
        setError("");
        const [{ getDocument, GlobalWorkerOptions }, { default: workerUrl }] =
          await Promise.all([
            import("pdfjs-dist"),
            import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
          ]);
        if (cancelled) return;
        GlobalWorkerOptions.workerSrc = workerUrl;
        loadingTask = getDocument(url);
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        setPages(pdf.numPages);
        const pdfPage = await pdf.getPage(Math.min(page, pdf.numPages));
        const viewport = pdfPage.getViewport({ scale: 1.5 });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        setHeight(Math.round((viewport.height / viewport.width) * 1000));
        await pdfPage.render({
          canvasContext: canvas.getContext("2d"),
          viewport,
        }).promise;
      } catch {
        if (!cancelled) setError("Unable to render this PDF for annotation.");
      }
    };
    render();
    return () => {
      cancelled = true;
      loadingTask?.destroy().catch(() => {});
    };
  }, [url, page]);
  return (
    <>
      {pages > 1 && (
        <label>
          PDF page
          <select
            value={page}
            onChange={(event) => setPage(Number(event.target.value))}
          >
            {Array.from({ length: pages }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                Page {index + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {error ? (
        <p className="error-message">{error}</p>
      ) : (
        <div style={{ position: "relative", width: "100%" }}>
          <canvas
            ref={canvasRef}
            style={{
              display: "block",
              width: "100%",
              border: "1px solid #dce3eb",
              borderRadius: 8,
            }}
          />
          <AnnotationPad
            onSave={(stroke) => onSave(page, stroke)}
            annotations={annotations.filter(
              (annotation) => annotation.pageNumber === page,
            )}
            disabled={disabled}
            readOnly={readOnly}
            overlay
            pageHeight={height}
          />
        </div>
      )}
    </>
  );
}

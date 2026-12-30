import React, { useEffect, useRef, useState } from "react";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Api } from "../api/api";
import ModalCard from "./ModalCard";
import "../styles/AppointmentAttachments.css";

const pdfAssets = import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : import.meta.env.BASE_URL + "pdfjs/";

function PdfPage({ pdf, number, viewport }) {
  const container = useRef(null);
  const [nearby, setNearby] = useState(false);
  const [ratio, setRatio] = useState("1 / 1.414");

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNearby(entry.isIntersecting), {
      root: viewport.current, rootMargin: "600px 0px",
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [viewport]);

  return (
    <div ref={container} className="report-page" style={{ aspectRatio: ratio }}>
      {nearby && <PageCanvas pdf={pdf} number={number} setRatio={setRatio} />}
    </div>
  );
}

function PageCanvas({ pdf, number, setRatio }) {
  const canvas = useRef(null);
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    let active = true;
    let render;
    let page;
    async function draw() {
      page = await pdf.getPage(number);
      if (!active) return;
      const { width, height } = page.getViewport({ scale: 1 });
      setRatio(width / height);
      const scale = Math.min(1800 / width, 4096 / height, Math.sqrt(4e6 / (width * height)));
      const viewport = page.getViewport({ scale });
      const target = canvas.current;
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = page.render({ canvas: target, viewport });
      await render.promise;
      if (active) setStatus("ready");
    }
    draw().catch(() => { if (active) setStatus("failed"); });
    return () => {
      active = false;
      render?.cancel();
      page?.cleanup();
    };
  }, [pdf, number, setRatio]);

  return (
    <>
      {status === "loading" && <p role="status">Loading page…</p>}
      {status === "failed" && <p role="alert">Could not display this page.</p>}
      <canvas ref={canvas} hidden={status !== "ready"} role="img" aria-label={`Page ${number} of ${pdf.numPages}`} />
    </>
  );
}

const PdfDocument = React.memo(function PdfDocument({ pdf, viewport }) {
  return Array.from({ length: pdf.numPages }, (_, i) => (
    <PdfPage key={i} pdf={pdf} number={i + 1} viewport={viewport} />
  ));
});

function ReportViewer({ pdf, url, name, onError }) {
  const viewport = useRef(null);
  const [zoom, setZoom] = useState(100);
  const anchor = useRef(null);
  const currentZoom = useRef(100);

  function zoomTo(value, x, y) {
    const el = viewport.current;
    anchor.current = {
      left: (el.scrollLeft + x) / el.scrollWidth,
      top: (el.scrollTop + y) / el.scrollHeight,
      x, y,
    };
    setZoom(Math.max(100, Math.min(300, Math.round(value))));
  }

  // Keep the point under the fingers in place as the document changes size.
  React.useLayoutEffect(() => {
    currentZoom.current = zoom;
    if (!anchor.current) return;
    const el = viewport.current;
    const { left, top, x, y } = anchor.current;
    el.scrollLeft = left * el.scrollWidth - x;
    el.scrollTop = top * el.scrollHeight - y;
  }, [zoom]);

  useEffect(() => {
    const el = viewport.current;
    let start;
    function handleTouch(event) {
      if (event.touches.length !== 2) {
        start = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const [a, b] = event.touches;
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!start) {
        start = { distance: Math.max(1, distance), zoom: currentZoom.current };
        return;
      }
      const rect = el.getBoundingClientRect();
      zoomTo(start.zoom * distance / start.distance,
        (a.clientX + b.clientX) / 2 - rect.left,
        (a.clientY + b.clientY) / 2 - rect.top);
    }
    const events = ["touchstart", "touchmove", "touchend", "touchcancel"];
    events.forEach(type => el.addEventListener(type, handleTouch, { passive: false }));
    return () => events.forEach(type => el.removeEventListener(type, handleTouch));
  }, []);

  function step(delta) {
    const el = viewport.current;
    zoomTo(zoom + delta, el.clientWidth / 2, el.clientHeight / 2);
  }

  return (
    <>
      <div className="report-controls">
        {pdf && pdf.numPages > 1 && <span>{pdf.numPages} pages</span>}
        <div>
          <button type="button" aria-label="Zoom out" disabled={zoom === 100} onClick={() => step(-50)}>&minus;</button>
          <span>{zoom}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom === 300} onClick={() => step(50)}>+</button>
        </div>
      </div>
      <div ref={viewport} className="report-viewport" tabIndex={0}>
        <div style={{ width: zoom + "%" }}>
          {pdf ? <PdfDocument pdf={pdf} viewport={viewport} /> :
            <img src={url} alt={name} onError={onError} />}
        </div>
      </div>
    </>
  );
}

function Report({ appointmentId, file, close }) {
  const [url, setUrl] = useState("");
  const [pdf, setPdf] = useState(null);
  const [passwordRequest, setPasswordRequest] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const isPdf = file.content_type === "application/pdf";

  useEffect(() => {
    let active = true;
    let objectUrl;
    let task;
    async function open() {
      const blob = await Api.getAppointmentAttachment(appointmentId, file.id);
      if (!active) return;
      if (blob.type !== file.content_type) throw new Error("Unexpected report format");
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
      if (!isPdf) return;

      const [pdfjs, data] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        blob.arrayBuffer(),
      ]);
      if (!active) return;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      task = pdfjs.getDocument({
        data,
        cMapUrl: pdfAssets + "cmaps/",
        standardFontDataUrl: pdfAssets + "standard_fonts/",
        iccUrl: pdfAssets + "iccs/",
        wasmUrl: pdfAssets + "wasm/",
      });
      task.onPassword = (submit, reason) => {
        if (active) setPasswordRequest({ submit, incorrect: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD });
      };
      const report = await task.promise;
      if (active) setPdf(report);
    }
    open().catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      task?.destroy();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [appointmentId, file.id, file.content_type, isPdf, attempt]);

  return (
    <ModalCard title={file.name} onClose={close} className="report-dialog">
      {failed ? (
        <div role="alert">
          <p>Unable to open this file.</p>
          <button type="button" className="btn" onClick={() => {
            setFailed(false);
            setUrl("");
            setAttempt(value => value + 1);
          }}>Retry</button>
        </div>
      ) : passwordRequest ? (
        <form className="report-password" onSubmit={event => {
          event.preventDefault();
          passwordRequest.submit(event.currentTarget.elements.password.value);
          setPasswordRequest(null);
        }}>
          <label htmlFor="report-password">PDF password</label>
          <input id="report-password" className="input" name="password" type="password" autoComplete="off" required />
          {passwordRequest.incorrect && <span role="alert">Incorrect PDF password. Try again.</span>}
          <button className="btn btn-primary" type="submit">Open PDF</button>
        </form>
      ) : !url || (isPdf && !pdf) ? <p role="status">Opening file…</p> : (
        <ReportViewer pdf={pdf} url={url} name={file.name} onError={() => setFailed(true)} />
      )}
      {url && !window.mediconnectApp && <a className="report-save" download={file.name} href={url}>Save a copy</a>}
    </ModalCard>
  );
}

export default function AppointmentAttachments({ appointment }) {
  const [file, setFile] = useState(null);
  if (!appointment.attachments?.length) return null;
  return (
    <div className="report-list" role="group" aria-label="Appointment attachments">
      {appointment.attachments.map(item => (
        <button key={item.id} type="button" onClick={() => setFile(item)}>
          View {item.name} ({Math.ceil(item.size / 1024)} KB)
        </button>
      ))}
      {file && <Report file={file} appointmentId={appointment.id} close={() => setFile(null)} />}
    </div>
  );
}

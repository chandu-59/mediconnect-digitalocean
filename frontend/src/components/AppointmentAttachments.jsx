import React, { useEffect, useRef, useState } from "react";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Api } from "../api/api";
import ModalCard from "./ModalCard";
import "../styles/AppointmentAttachments.css";

const pdfAssets = import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : import.meta.env.BASE_URL + "pdfjs/";

function PdfPage({ pdf, number }) {
  const canvas = useRef(null);
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    let active = true;
    let render;
    let page;
    async function draw() {
      page = await pdf.getPage(number);
      if (!active) return;
      // Keep one page in memory, with enough detail to zoom in on a phone.
      const { width, height } = page.getViewport({ scale: 1 });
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
  }, [pdf, number]);

  return (
    <>
      {status === "loading" && <p role="status">Loading page…</p>}
      {status === "failed" && <p role="alert">Could not display this page.</p>}
      <canvas ref={canvas} hidden={status !== "ready"} role="img" aria-label={`Page ${number} of ${pdf.numPages}`} />
    </>
  );
}

function Report({ appointmentId, file, close }) {
  const [url, setUrl] = useState("");
  const [pdf, setPdf] = useState(null);
  const [passwordRequest, setPasswordRequest] = useState(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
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
        <>
          <div className="report-controls">
            {pdf && pdf.numPages > 1 && (
              <div>
                <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}>‹</button>
                <span aria-live="polite">{page} / {pdf.numPages}</span>
                <button type="button" aria-label="Next page" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}>›</button>
              </div>
            )}
            <div>
              <button type="button" aria-label="Zoom out" disabled={zoom === 100} onClick={() => setZoom(zoom - 50)}>−</button>
              <span>{zoom}%</span>
              <button type="button" aria-label="Zoom in" disabled={zoom === 300} onClick={() => setZoom(zoom + 50)}>+</button>
            </div>
          </div>
          <div className="report-viewport" key={page} tabIndex={0}>
            <div style={{ width: zoom + "%" }}>
              {pdf ? <PdfPage pdf={pdf} number={page} /> :
                <img src={url} alt={file.name} onError={() => setFailed(true)} />}
            </div>
          </div>
        </>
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

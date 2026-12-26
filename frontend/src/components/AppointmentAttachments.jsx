import React, { useEffect, useState } from "react";
import { Api } from "../api/api";
import ModalCard from "./ModalCard";

function Report({ appointmentId, file, close }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl;
    Api.getAppointmentAttachment(appointmentId, file.id)
      .then(blob => {
        if (!active) return;
        if (blob.type !== file.content_type) throw new Error("Unexpected report format");
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [appointmentId, file.id, file.content_type]);

  return (
    <ModalCard title={file.name} onClose={close}>
      {failed ? <p role="alert">Unable to open the file. Close it and try again.</p> :
        !url ? <p role="status">Opening file...</p> :
        file.content_type === "application/pdf" ?
          <iframe title={file.name} src={url} style={{ border: 0, width: "100%", height: "55vh" }} /> :
          <img src={url} alt={file.name} onError={() => setFailed(true)} />}
      {url && !window.mediconnectApp && <a className="btn" download={file.name} href={url}>Save a copy</a>}
    </ModalCard>
  );
}

export default function AppointmentAttachments({ appointment }) {
  const [file, setFile] = useState(null);
  if (!appointment.attachments?.length) return null;
  return (
    <div className="report-list">
      {appointment.attachments.map(item => (
        <button key={item.id} type="button" onClick={() => setFile(item)}>
          View {item.name} ({Math.ceil(item.size / 1024)} KB)
        </button>
      ))}
      {file && <Report file={file} appointmentId={appointment.id} close={() => setFile(null)} />}
    </div>
  );
}

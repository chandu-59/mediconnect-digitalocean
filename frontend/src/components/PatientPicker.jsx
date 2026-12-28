import React, { useState } from "react";
import ModalCard from "./ModalCard";
import PatientSearch from "./PatientSearch";

export default function PatientPicker({ value, onChange, disabled }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="patient-picker" aria-haspopup="dialog"
        disabled={disabled} onClick={() => setOpen(true)}>
        {value ? `${value.name || "Patient"} (#${value.id})` : "Select a patient"}
      </button>
      {open && (
        <ModalCard title="Select a patient" onClose={() => setOpen(false)}>
          <PatientSearch compact>
            {patients => patients.map(patient => (
              <button key={patient.id} type="button" className="patient-option"
                onClick={() => {
                  setOpen(false);
                  onChange(patient);
                }}>
                <strong>{patient.name || "Patient"} (#{patient.id})</strong>
                <span>{patient.phone}</span>
              </button>
            ))}
          </PatientSearch>
        </ModalCard>
      )}
    </>
  );
}

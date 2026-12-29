import { createLogger } from "../utils/logger";
import { clearSession, saveSession } from "./session";

const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";
const log = createLogger("api");

const AUTH_FREE_PATHS = ["/patients/password-reset/", "/patients/login/", "/patients/register/", "/doctors/login/", "/doctors/register/"];

function postRefreshToken(action, refresh) {
  return fetch(`${API_BASE}/api/token/${action}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  });
}

function revoke(refresh) {
  postRefreshToken("blacklist", refresh)
    .then(response => {
      if (!response.ok && response.status !== 401) {
        log.warn(`Token revocation failed status=${response.status}`);
      }
    })
    .catch(error => log.warn("Token revocation failed", error));
}

async function renew(refresh) {
  const response = await postRefreshToken("refresh", refresh);
  if (!response.ok) {
    // Only a rejected credential ends the session. Outages can be retried.
    if (response.status === 401 && refresh === localStorage.getItem("refresh")) {
      clearSession();
    }
    throw new Error(`Token refresh failed status=${response.status}`);
  }
  const data = await response.json();
  if (!data.access) throw new Error("Missing access token in refresh response");
  if (refresh !== localStorage.getItem("refresh")) {
    // Logout or a different login won the race with this request.
    if (data.refresh) revoke(data.refresh);
    return null;
  }
  saveSession(data);
  return data.access;
}

// Rotation invalidates the old refresh token. Share the result with all 401s
// from that session, including responses that arrive after rotation finishes.
let lastRefresh;
async function refreshAccess(refresh) {
  if (lastRefresh?.refresh !== refresh) {
    if (refresh !== localStorage.getItem("refresh")) return null;
    lastRefresh = { refresh, request: renew(refresh) };
  }
  try {
    const access = await lastRefresh.request;
    return access === localStorage.getItem("token") ? access : null;
  } catch (error) {
    if (lastRefresh?.refresh === refresh) lastRefresh = null;
    log.warn("Token refresh failed", error);
    return null;
  }
}

async function http(url, options = {}, asBlob = false) {
  const needsAuth = !AUTH_FREE_PATHS.some((p) => url.includes(p));
  const token = needsAuth && localStorage.getItem("token");
  const refresh = token && localStorage.getItem("refresh");
  const isFormData = options.body instanceof FormData;
  const method = options.method || "GET";
  const path = url.replace(API_BASE, "");
  const startedAt = performance.now();

  const headers = { ...(options.headers || {}) };

  if (!isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(url, { ...options, headers });
    if (res.status === 401 && refresh) {
      const access = await refreshAccess(refresh);
      if (access) {
        headers.Authorization = `Bearer ${access}`;
        res = await fetch(url, { ...options, headers });
      }
    }
  } catch (networkError) {
    if (options.signal?.aborted) throw networkError;
    log.error(`${method} ${path} network failure`, networkError);
    throw networkError;
  }

  log.debug(`${method} ${path} -> ${res.status} (${Math.round(performance.now() - startedAt)}ms)`);

  if (res.ok && asBlob) return res.blob();
  let data = null;

  try {
    data = await res.json();
  } catch {
    // Non-JSON response (rare but possible)
  }

  if (!res.ok) {
    log.warn(`${method} ${path} failed status=${res.status}`);

    const error = new Error(
      data?.error ||
      data?.detail ||
      res.statusText ||
      "Request failed"
    );

    // Attach structured data for UI access
    error.data = data;
    error.status = res.status;

    throw error;
  }

  return data;
}

export const Api = {
  passwordReset(data, confirm = false) {
    return http(`${API_BASE}/patients/password-reset/${confirm ? "confirm/" : ""}`, {
      method: "POST", body: JSON.stringify(data),
    });
  },
  overview(signal) {
    return http(`${API_BASE}/appointments/overview/`, { signal, cache: "no-store" });
  },
  profile(signal) {
    return http(`${API_BASE}/patients/profile/`, { signal, cache: "no-store" });
  },
  updateProfile(data) {
    return http(`${API_BASE}/patients/profile/`, { method: "PATCH", body: JSON.stringify(data) });
  },
  changePassword(data) {
    return http(`${API_BASE}/patients/profile/password/`, { method: "POST", body: JSON.stringify(data) });
  },

  logout() {
    const refresh = localStorage.getItem("refresh");
    lastRefresh = null;
    clearSession();
    if (refresh) revoke(refresh);
  },

  // --- Patient Auth ---
  login(data) {
    return http(`${API_BASE}/patients/login/`, {
      method: "POST",
      body: JSON.stringify(data),
    }).then((res) => {
      if (res.user.role !== "patient") {
        throw new Error("Not a patient account");
      }
      saveSession(res);
      return res;
    });
  },

  signup(data) {
    return http(`${API_BASE}/patients/register/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  // --- Doctor Auth ---
  loginDoctor(data) {
    return http(`${API_BASE}/patients/login/`, {
      method: "POST",
      body: JSON.stringify(data),
    }).then((res) => {
      if (res.user.role !== "doctor") {
        throw new Error("Not a doctor account");
      }
      saveSession(res);
      return res;
    });
  },

  signupDoctor(data) {
    return http(`${API_BASE}/patients/register/`, {
      method: "POST",
      body: JSON.stringify({ ...data, role: "doctor" }),
    });
  },

  // --- Doctors ---

  
  listDoctors() {
    return http(`${API_BASE}/doctors/`);
  },
  doctorChoices() {
    return http(`${API_BASE}/doctors/choices/`);
  },
  listDoctorbyId(id) {
    return http(`${API_BASE}/doctors/${id}/`);
  },
  availableSlots(doctorId, start, signal) {
    const query = start ? `?start=${encodeURIComponent(start)}` : "";
    return http(`${API_BASE}/doctors/${doctorId}/available-slots/${query}`, { cache: "no-store", signal });
  },
  createDoctor(data) {
    return http(`${API_BASE}/doctors/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  // --- Patients ---
  searchPatients(query, signal) {
    return http(`${API_BASE}/patients/search/`, {
      method: "POST", body: JSON.stringify(query), signal,
    });
  },
  createPatient(data) {
    return http(`${API_BASE}/patients/patients/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  getMediKit() {
    return http(`${API_BASE}/medi-kit/`);
  },
  requestMediKit(data) {
    return http(`${API_BASE}/medi-kit/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  listMediKits() {
    return http(`${API_BASE}/medi-kits/`);
  },
  provideMediKit(data) {
    return http(`${API_BASE}/medi-kits/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  fulfillMediKit(id, medicationDetails) {
    return http(`${API_BASE}/medi-kits/${id}/fulfill/`, {
      method: "POST",
      body: JSON.stringify({ medication_details: medicationDetails }),
    });
  },

  // --- Notifications ---
  listNotifications() {
    return http(`${API_BASE}/notifications/`);
  },
  markNotificationRead(id) {
    return http(`${API_BASE}/notifications/${id}/read/`, { method: "POST" });
  },
  markAllNotificationsRead() {
    return http(`${API_BASE}/notifications/read-all/`, { method: "POST" });
  },
  registerDevice(token) {
    return http(`${API_BASE}/notifications/devices/`, {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  },
  unregisterDevice(token) {
    return http(`${API_BASE}/notifications/devices/unregister/`, {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  },

  // --- Appointments ---
  searchAppointments(query, signal) {
    return http(`${API_BASE}/appointments/search/`, {
      method: "POST", body: JSON.stringify(query), signal,
    });
  },
  consultationAppointments(patientId, signal) {
    const query = new URLSearchParams({ patient_id: patientId, for_consultation: "1" });
    return http(`${API_BASE}/appointments/?${query}`, { signal });
  },
  createAppt(data) {
    return http(`${API_BASE}/appointments/`, {
      method: "POST",
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  },
  getAppointmentAttachment(id, fileId) {
    return http(`${API_BASE}/appointments/${id}/attachments/${fileId}/`, { cache: "no-store" }, true);
  },
  updateAppt(id, data) {
    return http(`${API_BASE}/appointments/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  listApptsByDoctor(doctor_id) {
    return http(`${API_BASE}/appointments/?doctor_id=${encodeURIComponent(doctor_id)}`);
  },

  // --- Availabilities ---
  listAvailabilities() {
    return http(`${API_BASE}/availabilities/`);
  },
  createAvailability(data) {
    return http(`${API_BASE}/availabilities/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  updateAvailability(id, data) {
    return http(`${API_BASE}/availabilities/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  deleteAvailability(id) {
    return http(`${API_BASE}/availabilities/${id}/`, {
      method: "DELETE",
    });
  },
  listAvailabilityOverrides() {
    return http(`${API_BASE}/availability-overrides/`);
  },
  createAvailabilityOverride(data) {
    return http(`${API_BASE}/availability-overrides/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  updateAvailabilityOverride(id, data) {
    return http(`${API_BASE}/availability-overrides/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  deleteAvailabilityOverride(id) {
    return http(`${API_BASE}/availability-overrides/${id}/`, {
      method: "DELETE",
    });
  },


// --- Case Sheets ---

createCaseSheet(data, patientId) {
  return http(`${API_BASE}/patients/${patientId}/casesheets/`, {
    method: "POST",
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
},

listCaseSheetsByPatient(patientId) {
  return http(`${API_BASE}/patients/${patientId}/casesheets/`);
},

getCaseSheetById(caseSheetId) {
  return http(`${API_BASE}/casesheets/${caseSheetId}/`);
},

addFollowUp(caseSheetId, data) {
  return http(`${API_BASE}/casesheets/${caseSheetId}/followups/`, {
    method: "POST",
    body: JSON.stringify(data),
  });
},
getPatientTimeline(patientId, signal) {
  return http(`${API_BASE}/patients/${patientId}/timeline/`, { signal, cache: "no-store" });
},

getPrescriptionHistory(patientId) {
  return http(`${API_BASE}/patients/${patientId}/prescriptions/`);
},
listPrescriptionsByComplaint(complaintId) {
  return http(`${API_BASE}/complaints/${complaintId}/prescriptions/`);
},
createPrescription(complaintId, data) {
  return http(`${API_BASE}/complaints/${complaintId}/prescriptions/`, {
    method: "POST",
    body: JSON.stringify(data),
  });
},

// --- Chief Complaints ---
listChiefComplaints(patientId) {
  return http(`${API_BASE}/patients/${patientId}/chiefcomplaints/`);
},
createChiefComplaint(data, patientId) {
  return http(`${API_BASE}/patients/${patientId}/chiefcomplaints/`, {
    method: "POST",
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
},


};

import React, { createContext, useContext, useEffect, useState } from "react";
import { Api } from "../api/api";
import { readSession, watchSession } from "../api/session";
import { syncAppSession } from "../utils/appBridge";
import { createLogger } from "../utils/logger";

const log = createLogger("auth");
const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  useEffect(() => watchSession(next => {
    setSession(current => current?.token === next?.token &&
      current?.user.name === next?.user.name && current?.user.phone === next?.user.phone ? current : next);
  }), []);

  const user = session?.user ?? null;
  const userId = user?.id ?? null;
  useEffect(() => syncAppSession(userId), [userId]);

  // --- Patient login ---
  const login = async (phone, password) => {
    const res = await Api.login({ phone, password });
    log.info("Patient signed in", { user_id: res.user?.id });
  };

  // --- Doctor login ---
  const loginDoctor = async (phone, password) => {
    const res = await Api.loginDoctor({ phone, password });
    log.info("Doctor signed in", { user_id: res.user?.id });
  };

  // --- Doctor signup ---
  const signupDoctor = async ({ first_name, last_name, email, password, phone }) => {
    return Api.signupDoctor({ first_name, last_name, email, password, phone, role: "doctor" });
  
  };

  // --- Patient signup (optional, if not already handled somewhere else) ---
  const signup = async ({first_name, last_name, email, phone, password }) => {
    return Api.signup({ first_name, last_name, email, phone, password, role: "patient" });
  };

  // --- Logout for both roles ---
  const logout = () => {
    log.info("Signed out");
    Api.logout();
  };

  function updateIdentity({ id, name, phone }) {
    const latest = readSession();
    if (latest?.user.id !== id) return;
    const updated = { ...latest.user, name, phone };
    localStorage.setItem("user", JSON.stringify(updated));
    setSession({ ...latest, user: updated });
  }

  const value = {
    updateIdentity,
    user,
    token: session?.token ?? null,
    login,         // patient login
    signup,        // patient signup
    loginDoctor,   // doctor login
    signupDoctor,  // doctor signup
    logout
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

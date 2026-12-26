import React, { createContext, useContext, useEffect, useState } from "react";
import { Api } from "../api/api";
import { syncAppSession } from "../utils/appBridge";
import { createLogger } from "../utils/logger";

const log = createLogger("auth");
const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("user"));
      return stored?.id && localStorage.getItem("token") ? stored : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => localStorage.getItem("token"));

  const userId = user?.id ?? null;
  useEffect(() => syncAppSession(userId), [userId]);

  // --- Patient login ---
  const login = async (phone, password) => {
    const res = await Api.login({ phone, password });
    setUser(res.user);
    setToken(res.access);
    log.info("Patient signed in", { user_id: res.user?.id });
  };

  // --- Doctor login ---
  const loginDoctor = async (phone, password) => {
    const res = await Api.loginDoctor({ phone, password });
    setUser(res.user);
    setToken(res.access);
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
    setUser(null);
    setToken(null);
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    localStorage.removeItem("refresh");
  };

  const value = {
    user,
    token,
    login,         // patient login
    signup,        // patient signup
    loginDoctor,   // doctor login
    signupDoctor,  // doctor signup
    logout
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

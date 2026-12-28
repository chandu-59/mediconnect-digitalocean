import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

export default function PrivateRoute({ children, roles }) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    // 🚫 User logged in but not authorized
    return <Navigate to="/unauthorized" replace />;
  }

  // Discard the prior account's results and open dialogs on a cross-tab login.
  return <React.Fragment key={user.id}>{children}</React.Fragment>;
}

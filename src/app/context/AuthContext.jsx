import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase.js";
import { resolveUserRole, signIn, signOutUser } from "../services/authService.js";

const AuthContext = createContext(null);

function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthError(null);

      if (!user) {
        setFirebaseUser(null);
        setProfile(null);
        setAuthLoading(false);
        return;
      }

      try {
        const roleProfile = await resolveUserRole(user.uid);
        if (!roleProfile) {
          await signOutUser();
          setFirebaseUser(null);
          setProfile(null);
          setAuthError("Unauthorized account");
        } else {
          setFirebaseUser(user);
          setProfile(roleProfile);
        }
      } catch (error) {
        console.error("Failed to resolve user role", error);
        await signOutUser();
        setFirebaseUser(null);
        setProfile(null);
        setAuthError("Unable to verify account permissions.");
      } finally {
        setAuthLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  const login = async (email, password) => {
    setAuthError(null);
    const roleProfile = await signIn(email, password);
    setFirebaseUser(auth.currentUser);
    setProfile(roleProfile);
    return roleProfile.role;
  };

  const logout = async () => {
    setAuthError(null);
    await signOutUser();
    setFirebaseUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        user: profile,
        authLoading,
        authError,
        setAuthError,
        login,
        logout,
        isAuthenticated: Boolean(profile)
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export { AuthProvider, useAuth };

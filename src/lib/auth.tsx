import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { ADMIN_EMAILS, auth, db } from "@/lib/firebase";
import { AuthGateModal } from "@/components/AuthGateModal";
import type { AuthMode } from "@/components/AuthForms";

type RequireAuthOptions = {
  mode?: "login" | "register" | undefined;
  title?: string | undefined;
};

type AuthState = {
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
  requireAuth: (action: () => void | Promise<void>, options?: RequireAuthOptions) => void;
  openAuthModal: (
    options?: RequireAuthOptions & { onSuccess?: () => void | Promise<void> },
  ) => void;
};

const Ctx = createContext<AuthState>({
  user: null,
  isAdmin: false,
  loading: true,
  requireAuth: () => {},
  openAuthModal: () => {},
});

export async function fetchIsAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (user.emailVerified && user.email && ADMIN_EMAILS.has(user.email.toLowerCase())) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, "admins", user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ user: User | null; isAdmin: boolean; loading: boolean }>({
    user: null,
    isAdmin: false,
    loading: true,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<AuthMode>("login");
  const [modalTitle, setModalTitle] = useState<string | undefined>(undefined);
  const pendingActionRef = useRef<(() => void | Promise<void>) | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      const isAdmin = await fetchIsAdmin(user);
      setState({ user, isAdmin, loading: false });
    });
    return () => unsub();
  }, []);

  const openAuthModal = useCallback(
    (options?: RequireAuthOptions & { onSuccess?: () => void | Promise<void> }) => {
      pendingActionRef.current = options?.onSuccess ?? null;
      setModalMode(options?.mode ?? "login");
      setModalTitle(options?.title);
      setModalOpen(true);
    },
    [],
  );

  const requireAuth = useCallback(
    (action: () => void | Promise<void>, options?: RequireAuthOptions) => {
      if (state.user || auth.currentUser) {
        void action();
        return;
      }
      pendingActionRef.current = action;
      setModalMode(options?.mode ?? "login");
      setModalTitle(options?.title);
      setModalOpen(true);
    },
    [state.user],
  );

  const handleSuccess = useCallback(async () => {
    const nextAction = pendingActionRef.current;
    pendingActionRef.current = null;
    setModalOpen(false);
    if (nextAction) {
      await nextAction();
    }
  }, []);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setModalOpen(nextOpen);
    if (!nextOpen) {
      pendingActionRef.current = null;
    }
  }, []);

  return (
    <Ctx.Provider value={{ ...state, requireAuth, openAuthModal }}>
      {children}
      <AuthGateModal
        open={modalOpen}
        onOpenChange={handleOpenChange}
        mode={modalMode}
        onModeChange={setModalMode}
        title={modalTitle}
        onSuccess={handleSuccess}
      />
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

export function safeRedirect(path: unknown): string {
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? path : "/";
}

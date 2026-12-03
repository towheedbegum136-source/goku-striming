import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { Eye, EyeOff } from "lucide-react";
import { auth, googleProvider } from "@/lib/firebase";
import { GoogleIcon } from "@/components/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";

export type AuthMode = "login" | "register" | "forgot";

const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
    email: z.string().trim().email("Enter a valid email").max(255),
    password: z.string().min(8, "Password must be at least 8 characters").max(72),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export async function googleSignIn(onSuccess?: () => void | Promise<void>): Promise<boolean> {
  try {
    await signInWithPopup(auth, googleProvider);
    await onSuccess?.();
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return false;
    }
    toast.error(err instanceof Error ? err.message : "Google sign-in failed");
    return false;
  }
}

export function AuthForms({
  mode,
  onModeChange,
  onSuccess,
  onSwitchToPage,
}: {
  mode: AuthMode;
  onModeChange: (next: AuthMode) => void;
  onSuccess?: () => void | Promise<void>;
  onSwitchToPage?: (target: "login" | "signup") => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      toast.success(t("signedInWelcome"));
      await onSuccess?.();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const msg =
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found"
          ? "Wrong email or password."
          : code === "auth/operation-not-allowed"
            ? "Email/password sign-in is not enabled in Firebase Authentication yet. Enable it in Firebase Console or continue with Google."
            : err instanceof Error
              ? err.message
              : "Sign in failed";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = registerSchema.safeParse({
      name,
      email,
      password,
      confirmPassword,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        parsed.data.email,
        parsed.data.password,
      );
      await updateProfile(cred.user, { displayName: parsed.data.name });
      await cred.user.reload();
      void sendEmailVerification(cred.user, { url: window.location.origin }).catch(() => {});
      toast.success(t("accountCreated"));
      await onSuccess?.();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const msg =
        code === "auth/email-already-in-use"
          ? "An account with this email already exists. Please log in."
          : code === "auth/operation-not-allowed"
            ? "Email/password sign-up is not enabled in Firebase Authentication yet. Enable it in Firebase Console or continue with Google."
            : err instanceof Error
              ? err.message
              : "Sign up failed";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      toast.error("Enter your email first.");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim(), {
        url: `${window.location.origin}/reset-password`,
      });
      setResetSent(true);
      toast.success(t("resetSent"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reset email");
    } finally {
      setBusy(false);
    }
  };

  const goLogin = () => {
    setResetSent(false);
    if (onSwitchToPage) onSwitchToPage("login");
    else onModeChange("login");
  };

  const goRegister = () => {
    setResetSent(false);
    if (onSwitchToPage) onSwitchToPage("signup");
    else onModeChange("register");
  };

  if (mode === "forgot") {
    return (
      <div className="space-y-4">
        <p className="text-center text-sm text-muted-foreground">{t("resetPasswordDesc")}</p>
        {resetSent ? (
          <p className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-center text-sm">
            {t("resetSent")}
          </p>
        ) : (
          <form onSubmit={handleForgot} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t("email")}
              </label>
              <Input
                type="email"
                required
                autoComplete="email"
                placeholder={t("email")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11"
              />
            </div>
            <Button type="submit" variant="hero" size="lg" className="w-full" disabled={busy}>
              {t("sendResetLink")}
            </Button>
          </form>
        )}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={goLogin}
            className="text-sm font-medium text-primary hover:underline"
          >
            {t("backToLogin")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <Button
        type="button"
        variant="glass"
        size="lg"
        className="w-full"
        disabled={busy}
        onClick={() => void googleSignIn(onSuccess)}
      >
        <GoogleIcon />
        {t("continueGoogle")}
      </Button>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        {t("or")}
        <div className="h-px flex-1 bg-border" />
      </div>

      {mode === "register" ? (
        <form onSubmit={handleRegister} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("name")}
            </label>
            <Input
              type="text"
              required
              autoComplete="name"
              placeholder={t("name")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-11"
              maxLength={80}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("email")}
            </label>
            <Input
              type="email"
              required
              autoComplete="email"
              placeholder={t("email")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("password")}
            </label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder={t("password")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 pr-10"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("confirmPassword")}
            </label>
            <div className="relative">
              <Input
                type={showConfirm ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder={t("confirmPassword")}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="h-11 pr-10"
              />
              <button
                type="button"
                aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {confirmPassword.length > 0 && confirmPassword !== password && (
              <p className="mt-1 text-xs text-destructive">{t("passwordsMismatch")}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button type="button" variant="glass" size="lg" disabled={busy} onClick={goLogin}>
              {t("login")}
            </Button>
            <Button type="submit" variant="hero" size="lg" disabled={busy}>
              {t("register")}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("email")}
            </label>
            <Input
              type="email"
              required
              autoComplete="email"
              placeholder={t("email")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("password")}
            </label>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder={t("password")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 pr-10"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setResetSent(false);
                onModeChange("forgot");
              }}
              className="text-xs text-muted-foreground hover:text-primary"
            >
              {t("forgot")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button type="submit" variant="hero" size="lg" disabled={busy}>
              {t("login")}
            </Button>
            <Button type="button" variant="glass" size="lg" disabled={busy} onClick={goRegister}>
              {t("register")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { confirmPasswordReset, sendPasswordResetEmail, updatePassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { AuthCard } from "@/components/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
      { title: "Reset password — Goku Streaming" },
      { name: "description", content: "Choose a new password for Goku Streaming." },
      { property: "og:title", content: "Reset password — Goku Streaming" },
      { property: "og:description", content: "Reset your Goku Streaming password." },
    ],
  }),
  component: Reset,
});

function Reset() {
  const { t } = useI18n();
  const [pw, setPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const oobCode =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("oobCode")
      : null;

  const canUpdateDirectly = Boolean(oobCode || auth.currentUser);

  const submitNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (pw !== confirmPw) {
      toast.error(t("passwordsMismatch"));
      return;
    }
    setBusy(true);
    try {
      if (oobCode) {
        await confirmPasswordReset(auth, oobCode, pw);
      } else if (auth.currentUser) {
        await updatePassword(auth.currentUser, pw);
      } else {
        toast.error("Please open the password reset link from your email or log in first.");
        return;
      }
      toast.success("Password updated");
      navigate({ to: "/" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password");
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async (e: React.FormEvent) => {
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
      toast.success(t("resetSent"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reset email");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title={canUpdateDirectly ? t("updatePassword") : t("resetPasswordTitle")}>
      {canUpdateDirectly ? (
        <form onSubmit={submitNewPassword} className="space-y-3">
          <Input
            type="password"
            required
            minLength={8}
            placeholder={t("newPassword")}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            className="h-11"
          />
          <Input
            type="password"
            required
            minLength={8}
            placeholder={t("confirmPassword")}
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            className="h-11"
          />
          <Button type="submit" variant="hero" size="lg" className="w-full" disabled={busy}>
            {t("updatePassword")}
          </Button>
        </form>
      ) : (
        <form onSubmit={sendReset} className="space-y-3">
          <p className="text-center text-sm text-muted-foreground">{t("resetPasswordDesc")}</p>
          <Input
            type="email"
            required
            placeholder={t("email")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11"
          />
          <Button type="submit" variant="hero" size="lg" className="w-full" disabled={busy}>
            {t("sendResetLink")}
          </Button>
        </form>
      )}
      <div className="mt-4 text-center text-sm">
        <Link to="/login" className="text-primary hover:underline">
          {t("backToLogin")}
        </Link>
      </div>
    </AuthCard>
  );
}

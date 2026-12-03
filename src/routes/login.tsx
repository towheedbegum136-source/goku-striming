import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { AuthForms, googleSignIn, type AuthMode } from "@/components/AuthForms";
import { useI18n } from "@/lib/i18n";
import { safeRedirect, useAuth } from "@/lib/auth";

export { googleSignIn };

export const Route = createFileRoute("/login")({
  validateSearch: (s: Record<string, unknown>): { redirect?: string | undefined } => ({
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
  }),
  head: () => ({
    meta: [
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
      { title: "Login — Goku Streaming" },
      { name: "description", content: "Log in to your Goku Streaming account." },
      { property: "og:title", content: "Login — Goku Streaming" },
      { property: "og:description", content: "Log in to Goku Streaming." },
    ],
  }),
  component: Login,
});

function Login() {
  const { t } = useI18n();
  const { redirect } = Route.useSearch();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("login");
  const target = safeRedirect(redirect ? new URL(redirect, "http://x").pathname : "/");

  useEffect(() => {
    if (user) navigate({ to: target });
  }, [user, target, navigate]);

  const title =
    mode === "forgot"
      ? t("resetPasswordTitle")
      : mode === "register"
        ? t("createAccount")
        : t("welcomeBack");

  return (
    <AuthCard title={title}>
      <AuthForms
        mode={mode}
        onModeChange={setMode}
        onSwitchToPage={(page) =>
          navigate({
            to: page === "signup" ? "/signup" : "/login",
            search: redirect ? { redirect } : {},
          })
        }
      />
    </AuthCard>
  );
}

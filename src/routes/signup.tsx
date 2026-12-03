import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { AuthForms, type AuthMode } from "@/components/AuthForms";
import { useI18n } from "@/lib/i18n";
import { safeRedirect, useAuth } from "@/lib/auth";

export const Route = createFileRoute("/signup")({
  validateSearch: (s: Record<string, unknown>): { redirect?: string | undefined } => ({
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
  }),
  head: () => ({
    meta: [
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
      { title: "Sign up — Goku Streaming" },
      { name: "description", content: "Create your free Goku Streaming account." },
      { property: "og:title", content: "Sign up — Goku Streaming" },
      { property: "og:description", content: "Join Goku Streaming." },
    ],
  }),
  component: Signup,
});

function Signup() {
  const { t } = useI18n();
  const { redirect } = Route.useSearch();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("register");
  const target = safeRedirect(redirect ? new URL(redirect, "http://x").pathname : "/");

  useEffect(() => {
    if (user) navigate({ to: target });
  }, [user, target, navigate]);

  const title =
    mode === "forgot"
      ? t("resetPasswordTitle")
      : mode === "login"
        ? t("welcomeBack")
        : t("createAccount");

  return (
    <AuthCard title={title}>
      <AuthForms
        mode={mode}
        onModeChange={setMode}
        onSwitchToPage={(page) =>
          navigate({
            to: page === "login" ? "/login" : "/signup",
            search: redirect ? { redirect } : {},
          })
        }
      />
    </AuthCard>
  );
}

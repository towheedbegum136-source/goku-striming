import { BottomNav, CategoryBar } from "@/components/AppNav";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { onAuthStateChanged } from "firebase/auth";
import { AuthProvider } from "@/lib/auth";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { SettingsProvider } from "@/lib/settings";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { LogoMark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { auth } from "@/lib/firebase";
import { InstallPrompt } from "@/components/InstallPrompt";
import { DownloadNotification } from "@/components/DownloadNotification";
import { AppInstallProvider } from "@/lib/app-install";
import { DownloadManagerProvider, type DownloadTask } from "@/lib/download-manager";

function NotFoundComponent() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <div className="flex justify-center">
          <LogoMark size={88} />
        </div>
        <h1 className="mt-6 text-7xl font-extrabold text-brand">404</h1>
        <h2 className="mt-3 text-xl font-semibold">{t("notFound")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("notFoundDesc")}</p>
        <Button asChild variant="hero" size="lg" className="mt-6">
          <Link to="/">{t("goHome")}</Link>
        </Button>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <div className="flex justify-center">
          <LogoMark size={64} />
        </div>
        <h1 className="mt-4 text-xl font-semibold">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong. Try refreshing or head back home.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button
            variant="hero"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="glass">
            <a href="/">Go home</a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Goku Streaming — Anime, full power" },
      {
        name: "description",
        content: "Stream Dragon Ball, One Piece, Naruto and more on Goku Streaming.",
      },
      { property: "og:title", content: "Goku Streaming" },
      { property: "og:description", content: "Stream your favourite anime on Goku Streaming." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#0d0a1b" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Goku Streaming" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Lexend:wght@500;700;800;900&family=Manrope:wght@400;500;600;700&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
    ],
    scripts: [
      {
        children:
          "window.__gokuDeferredInstallPrompt=null;window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__gokuDeferredInstallPrompt=e;});",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    let initialized = false;
    let prevUid: string | null = null;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid ?? null;
      if (!initialized) {
        initialized = true;
        prevUid = nextUid;
        return;
      }
      if (nextUid === prevUid) return;
      prevUid = nextUid;
      router.invalidate();
      if (!user) queryClient.clear();
      else queryClient.invalidateQueries();
    });
    return () => unsubscribe();
  }, [router, queryClient]);

  const handleOpenDownloadTask = (task: DownloadTask) => {
    if (task.kind === "media") {
      void router.navigate({ to: "/downloads", search: { open: task.id } });
    } else {
      void router.navigate({ to: "/" });
    }
  };

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <SettingsProvider>
          <AuthProvider>
            <DownloadManagerProvider onOpenTask={handleOpenDownloadTask}>
              <AppInstallProvider>
                <div className="flex min-h-screen flex-col overflow-x-clip">
                  <SiteHeader />
                  <CategoryBar />
                  <main className="min-w-0 flex-1">
                    <Outlet />
                  </main>
                  <div className="pb-20">
                    <SiteFooter />
                  </div>
                  <BottomNav />
                </div>
                <Toaster />
                <DownloadNotification />
                <InstallPrompt />
              </AppInstallProvider>
            </DownloadManagerProvider>
          </AuthProvider>
        </SettingsProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

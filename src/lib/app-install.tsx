import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useOptionalDownloadManager } from "./download-manager";
import {
  canOfferInstall,
  INSTALL_ACCEPTED_KEY,
  INSTALL_DISMISSED_KEY,
  registerAppWorker,
} from "./pwa";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type GokuWindow = Window & {
  __gokuDeferredInstallPrompt?: InstallEvent | null;
};

type InstallState = {
  open: boolean;
  manual: boolean;
  installed: boolean;
  busy: boolean;
  canNativeInstall: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  inIframe: boolean;
  requestInstall(): Promise<void>;
  dismiss(): void;
};

const InstallContext = createContext<InstallState | null>(null);

export function AppInstallProvider({ children }: { children: ReactNode }) {
  const downloadManager = useOptionalDownloadManager();
  const downloadManagerRef = useRef(downloadManager);
  downloadManagerRef.current = downloadManager;

  const pending = useRef<InstallEvent | null>(null);
  const sessionDismissed = useRef(false);
  const prompting = useRef(false);
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canNativeInstall, setCanNativeInstall] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [inIframe, setInIframe] = useState(false);

  useEffect(() => {
    void registerAppWorker().catch(() => {
      /* Manual installation remains available. */
    });

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    try {
      setInIframe(window.self !== window.top);
    } catch {
      setInIframe(true);
    }

    const standalone = window.matchMedia("(display-mode: standalone)");
    const isInstalled = () =>
      standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(isInstalled());

    const offerAutomatically = () => {
      let accepted = false;
      let dismissed: string | null = null;
      try {
        accepted = localStorage.getItem(INSTALL_ACCEPTED_KEY) === "true";
        dismissed = localStorage.getItem(INSTALL_DISMISSED_KEY);
      } catch {
        /* Session suppression works with restricted storage. */
      }
      if (
        sessionDismissed.current ||
        !canOfferInstall(isInstalled() || accepted, dismissed, Date.now())
      ) {
        return;
      }
      setManual(false);
      setOpen(true);
    };

    // Pick up any beforeinstallprompt fired before React hydrated
    const gokuWin = window as GokuWindow;
    if (gokuWin.__gokuDeferredInstallPrompt) {
      pending.current = gokuWin.__gokuDeferredInstallPrompt;
      gokuWin.__gokuDeferredInstallPrompt = null;
      setCanNativeInstall(true);
    }

    const onPrompt = (event: Event) => {
      event.preventDefault();
      // Retain eligibility even after automatic-popup dismissal for the footer action.
      pending.current = event as InstallEvent;
      setCanNativeInstall(true);
      offerAutomatically();
    };
    const onInstalled = () => {
      pending.current = null;
      gokuWin.__gokuDeferredInstallPrompt = null;
      setCanNativeInstall(false);
      setInstalled(true);
      setOpen(false);
      try {
        localStorage.setItem(INSTALL_ACCEPTED_KEY, "true");
      } catch {
        /* Optional persistence. */
      }
      void downloadManagerRef.current?.completeAppDownload();
    };
    const onDisplayChange = () => {
      if (isInstalled()) onInstalled();
      else setInstalled(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    standalone.addEventListener("change", onDisplayChange);
    // The custom invitation does not depend on Chrome issuing an eligibility event.
    // Native installation still requires a genuine event and a visitor's click.
    offerAutomatically();
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standalone.removeEventListener("change", onDisplayChange);
    };
  }, []);

  const dismiss = () => {
    if (prompting.current) return;
    sessionDismissed.current = true;
    setOpen(false);
    try {
      localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      /* Optional persistence. */
    }
  };

  const requestInstall = async () => {
    if (prompting.current) return;
    if (installed) {
      setManual(false);
      setOpen(true);
      return;
    }

    const gokuWin = window as GokuWindow;
    if (!pending.current && gokuWin.__gokuDeferredInstallPrompt) {
      pending.current = gokuWin.__gokuDeferredInstallPrompt;
      gokuWin.__gokuDeferredInstallPrompt = null;
      setCanNativeInstall(true);
    }

    const event = pending.current;
    if (!event) {
      setManual(true);
      setOpen(true);
      return;
    }
    // Call prompt synchronously from the click to preserve browser user activation.
    prompting.current = true;
    setBusy(true);
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;
      setOpen(false);
      if (outcome === "accepted") {
        setInstalled(true);
        try {
          localStorage.setItem(INSTALL_ACCEPTED_KEY, "true");
        } catch {
          /* Optional persistence. */
        }
        downloadManagerRef.current?.startAppDownload("Goku Streaming App");
        if (
          window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone
        ) {
          void downloadManagerRef.current?.completeAppDownload();
        }
      } else {
        downloadManagerRef.current?.cancelAppDownload();
        sessionDismissed.current = true;
        try {
          localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
        } catch {
          /* Optional persistence. */
        }
      }
    } catch {
      downloadManagerRef.current?.cancelAppDownload();
      setManual(true);
      setOpen(true);
    } finally {
      pending.current = null;
      setCanNativeInstall(false);
      prompting.current = false;
      setBusy(false);
    }
  };

  return (
    <InstallContext.Provider
      value={{
        open,
        manual,
        installed,
        busy,
        canNativeInstall,
        isIOS,
        isAndroid,
        inIframe,
        requestInstall,
        dismiss,
      }}
    >
      {children}
    </InstallContext.Provider>
  );
}

export function useAppInstall() {
  const value = useContext(InstallContext);
  if (!value) throw new Error("useAppInstall requires AppInstallProvider");
  return value;
}

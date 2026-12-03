import { Check, CheckCircle2, Copy, Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import logo from "@/assets/goku-logo.png.asset.json";
import { useAppInstall } from "@/lib/app-install";

export function InstallPrompt() {
  const {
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
  } = useAppInstall();
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      toast.success("Link copied! Open it directly in Chrome or Safari to install.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Copy the website URL from your browser address bar.");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-lg border-primary/40 bg-card p-6 shadow-glow motion-reduce:animate-none sm:p-7"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <img
          src={logo.url}
          alt="Goku Streaming"
          width={80}
          height={80}
          className="mx-auto rounded-xl object-contain"
        />
        <DialogTitle className="text-center font-display text-xl leading-snug">
          {installed ? "Goku Streaming is installed" : "Install Goku Streaming App"}
        </DialogTitle>
        <DialogDescription className="text-center">
          {installed
            ? "Open Goku Streaming from its app icon on your home screen."
            : manual
              ? inIframe
                ? "Open this site in Chrome or Safari outside the preview frame to install."
                : "Follow these quick steps to add Goku Streaming to your home screen."
              : canNativeInstall
                ? "Install Goku Streaming directly to your home screen for quick app access."
                : "Your anime. Full power."}
        </DialogDescription>

        {manual && !installed && (
          <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4 text-sm text-muted-foreground">
            {inIframe && (
              <div className="space-y-2 border-b border-border pb-3">
                <p className="font-semibold text-foreground">You are inside a preview frame</p>
                <p className="text-xs">
                  Browsers only show the Install App prompt when opened in a full browser tab.
                </p>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  className="w-full"
                  onClick={() => void copyLink()}
                >
                  {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                  {copied ? "Link Copied" : "Copy Website Link"}
                </Button>
              </div>
            )}

            {(!isIOS || isAndroid) && (
              <div>
                <p className="font-semibold text-foreground">Android · Chrome</p>
                <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-xs sm:text-sm">
                  <li>
                    Open this site directly in <strong className="text-foreground">Chrome</strong>{" "}
                    (full tab).
                  </li>
                  <li>
                    Tap Chrome’s <strong className="text-foreground">⋮</strong> menu, then tap{" "}
                    <strong className="text-foreground">Install app</strong> or{" "}
                    <strong className="text-foreground">Add to Home screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-foreground">Install</strong> to add the Goku
                    Streaming icon.
                  </li>
                </ol>
              </div>
            )}

            {isIOS && (
              <div>
                <p className="font-semibold text-foreground">iPhone or iPad · Safari</p>
                <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-xs sm:text-sm">
                  <li>
                    Open this site in <strong className="text-foreground">Safari</strong>.
                  </li>
                  <li>
                    Tap the <strong className="text-foreground">Share</strong> icon in the toolbar.
                  </li>
                  <li>
                    Scroll down and tap{" "}
                    <strong className="text-foreground">Add to Home Screen</strong>.
                  </li>
                </ol>
              </div>
            )}

            {!isAndroid && !isIOS && (
              <p className="text-xs sm:text-sm">
                <strong className="text-foreground">Desktop Chrome / Edge:</strong> Click the{" "}
                <strong className="text-foreground">Install</strong> icon on the right side of the
                address bar, or open the browser menu →{" "}
                <strong className="text-foreground">Install Goku Streaming</strong>.
              </p>
            )}
          </div>
        )}

        <div className="mt-2 grid gap-2">
          {manual || installed ? (
            <Button variant="hero" onClick={dismiss}>
              {installed && <CheckCircle2 />}
              Got it
            </Button>
          ) : (
            <>
              <Button
                variant="hero"
                size="lg"
                disabled={busy}
                onClick={() => void requestInstall()}
              >
                {busy ? (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                ) : (
                  <Download />
                )}
                {busy ? "Installing…" : "Install App"}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={dismiss}>
                Not Now
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

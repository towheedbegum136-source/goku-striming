import { LogoMark } from "@/components/Logo";
import { AuthForms, type AuthMode } from "@/components/AuthForms";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";

export function AuthGateModal({
  open,
  onOpenChange,
  mode,
  onModeChange,
  title,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: AuthMode;
  onModeChange: (next: AuthMode) => void;
  title?: string | undefined;
  onSuccess: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const heading =
    mode === "register"
      ? t("createAccount")
      : mode === "forgot"
        ? t("resetPasswordTitle")
        : (title ?? t("loginToWatch"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-3xl border-border glass p-6 shadow-glow sm:max-w-md sm:p-8">
        <DialogHeader className="items-center text-center">
          <div className="mb-1 flex justify-center">
            <LogoMark size={60} />
          </div>
          <p className="font-display text-base font-extrabold">
            Goku <span className="text-brand">Streaming</span>
          </p>
          <DialogTitle className="text-2xl font-bold">{heading}</DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground">
            {t("loginToWatchDesc")}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2">
          <AuthForms mode={mode} onModeChange={onModeChange} onSuccess={onSuccess} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

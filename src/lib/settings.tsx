import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";

export type SiteSettings = {
  site_name: string;
  tagline: string;
  footer_note: string;
};

export const DEFAULT_SETTINGS: SiteSettings = {
  site_name: "Goku Streaming",
  tagline: "Your anime. Full power.",
  footer_note: "Stream responsibly. Only authorised content is published.",
};

const Ctx = createContext<SiteSettings>(DEFAULT_SETTINGS);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, "site_settings", "1"))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          const d = snap.data();
          setSettings({
            site_name:
              typeof d["site_name"] === "string" ? d["site_name"] : DEFAULT_SETTINGS.site_name,
            tagline: typeof d["tagline"] === "string" ? d["tagline"] : DEFAULT_SETTINGS.tagline,
            footer_note:
              typeof d["footer_note"] === "string"
                ? d["footer_note"]
                : DEFAULT_SETTINGS.footer_note,
          });
        }
      })
      .catch(() => {
        // Keep defaults if settings doc is not created yet
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <Ctx.Provider value={settings}>{children}</Ctx.Provider>;
}

export async function saveSiteSettingsDoc(input: SiteSettings): Promise<void> {
  const ref = doc(db, "site_settings", "1");
  const payload = {
    site_name: input.site_name.trim().slice(0, 60),
    tagline: input.tagline.trim().slice(0, 120),
    footer_note: input.footer_note.trim().slice(0, 200),
    updated_at: serverTimestamp(),
  };

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, "site_settings/1");
  }

  if (exists) {
    try {
      await updateDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, "site_settings/1");
    }
  } else {
    try {
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, "site_settings/1");
    }
  }
}

export const useSiteSettings = () => useContext(Ctx);

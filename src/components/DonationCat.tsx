import { useEffect, useRef } from "react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { createDonationCat, type DonationCatController } from "../lib/donationCat";

/**
 * Gatito animado de donación (Ko-fi / PayPal). Se monta una sola vez dentro
 * del shell; el controlador decide cuándo aparece y se pausa solo cuando hay
 * un modal abierto, la ventana está oculta o el ajuste lo desactiva.
 */
export function DonationCat() {
  const { settings, openExternal } = useApp();
  const { locale } = useI18n();
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<DonationCatController | null>(null);
  const showCat = (settings?.showCat ?? true) && !(settings?.reducedMotion ?? false);
  const optsRef = useRef({ locale, openExternal, showCat });
  optsRef.current = { locale, openExternal, showCat };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = createDonationCat({
      host,
      getLang: () => optsRef.current.locale,
      openExternal: (url) => void optsRef.current.openExternal(url),
      isHidden: () => !optsRef.current.showCat,
      isWindowVisible: () => document.visibilityState !== "hidden",
      isModalOpen: () => Boolean(document.querySelector(".modal-backdrop")),
    });
    controllerRef.current = controller;
    (window as unknown as { __suithovCat?: DonationCatController }).__suithovCat = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
      const w = window as unknown as { __suithovCat?: DonationCatController };
      if (w.__suithovCat === controller) delete w.__suithovCat;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.refresh();
  }, [locale, showCat]);

  return <div ref={hostRef} className="ad-cat-host" />;
}

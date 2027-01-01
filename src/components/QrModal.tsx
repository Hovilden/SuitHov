import { useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle, QrCode, ShieldCheck, Smartphone, X } from "@keyline-icons/react";
import { backend, copyText } from "../lib/api";
import type { QrResult } from "../lib/types";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { formatBytes } from "../lib/logic";
import { isReducedMotion } from "../lib/qrIntro";
import { AppIcon } from "./AppIcon";
import { QrIntro } from "./QrIntro";

export function QrModal() {
  const { t, locale } = useI18n();
  const { qrTarget, closeQr, catalog, openExternal, pushToast } = useApp();
  const [result, setResult] = useState<QrResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  // Cada QR recién generado reproduce una breve introducción (módulos que se
  // ensamblan, haz de escaneo y estallido) antes de dejar ver el código real.
  const [introActive, setIntroActive] = useState(false);
  const [introKey, setIntroKey] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const copyTimer = useRef<number | null>(null);

  const target = qrTarget;

  useEffect(() => {
    setResult(null);
    setError(null);
    setCopied(false);
    setIntroActive(false);
    if (!target) return;
    let alive = true;
    setLoading(true);
    closeRef.current?.focus();
    backend
      .generateQr(target.appId, target.assetId)
      .then((res) => {
        if (!alive) return;
        setResult(res);
        // La introducción se omite con «Reducir movimiento» o preferencia del sistema.
        if (!isReducedMotion()) {
          setIntroKey((k) => k + 1);
          setIntroActive(true);
        }
      })
      .catch((err) => {
        if (alive) setError(String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeQr();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, closeQr]);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  if (!target) return null;

  const app = catalog?.apps.find((a) => a.id === target.appId);
  const release = app?.releases.find((r) => r.assets.some((a) => a.id === target.assetId));
  const asset = release?.assets.find((a) => a.id === target.assetId);
  const isApk = asset?.kind === "apk";

  const onCopy = async () => {
    if (!result) return;
    const ok = await copyText(result.url);
    if (ok) {
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2200);
    } else {
      pushToast("error", t("common.copyFailed"));
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeQr();
      }}
    >
      <div
        className={`modal qr-modal ${isApk ? "qr-modal--apk" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-title"
      >
        <button ref={closeRef} type="button" className="modal__close" onClick={closeQr} aria-label={t("common.close")}>
          <X size={18} />
        </button>
        <div className="qr-modal__intro">
          <span className="qr-modal__icon">
            {isApk ? <Smartphone size={22} /> : <QrCode size={22} />}
          </span>
          <div>
            <h2 id="qr-title" className="qr-modal__title">
              {isApk ? t("qr.downloadTitle") : t("qr.shareTitle")}
            </h2>
            <p className="qr-modal__subtitle">{isApk ? t("qr.downloadSubtitle") : t("qr.shareSubtitle")}</p>
          </div>
        </div>

        <div className="qr-modal__grid">
          <div className="qr-modal__code-wrap">
            <div className="qr-modal__code">
              {loading && (
                <div className="qr-modal__state">
                  <LoaderCircle size={26} className="spin" />
                  <span>{t("qr.generating")}</span>
                </div>
              )}
              {!loading && error && (
                <div className="qr-modal__state qr-modal__state--error" role="alert">
                  <span>{t("qr.error", { error })}</span>
                </div>
              )}
              {!loading && result && (
                <>
                  <img
                    className="qr-modal__code-img"
                    src={result.dataUrl}
                    alt={`QR: ${result.url}`}
                    width={260}
                    height={260}
                    draggable={false}
                  />
                  {introActive && (
                    <QrIntro
                      key={introKey}
                      modules={result.modules ?? []}
                      moduleCount={result.moduleCount}
                      onDone={() => setIntroActive(false)}
                    />
                  )}
                </>
              )}
            </div>
            <span className="qr-modal__offline">
              <ShieldCheck size={14} />
              {t("qr.offline")}
            </span>
          </div>

          <div className="qr-modal__info">
            {app && (
              <div className="qr-modal__app">
                <AppIcon app={app} size={46} eager />
                <div>
                  <strong>{app.displayName}</strong>
                  <span>{isApk ? t("asset.apk") : t("detail.downloads")}</span>
                </div>
              </div>
            )}
            <dl className="qr-modal__meta">
              <div>
                <dt>{t("qr.file")}</dt>
                <dd title={asset?.name ?? result?.assetName}>{asset?.name ?? result?.assetName ?? "—"}</dd>
              </div>
              <div>
                <dt>{t("qr.version")}</dt>
                <dd>{release?.version ?? result?.version ?? "—"}</dd>
              </div>
              <div>
                <dt>{t("common.size")}</dt>
                <dd>{formatBytes(asset?.size ?? result?.size ?? 0, locale)}</dd>
              </div>
            </dl>

            {isApk && (
              <ol className="qr-modal__steps">
                <li>{t("qr.step1")}</li>
                <li>{t("qr.step2")}</li>
                <li>{t("qr.step3")}</li>
              </ol>
            )}

            <div className="qr-modal__actions">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => void onCopy()} disabled={!result}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? t("qr.copied") : t("qr.copy")}
              </button>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => result && void openExternal(result.url)}
                disabled={!result}
              >
                {t("qr.open")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

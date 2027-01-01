import { ArrowUpRight, CodeXml, Download, FolderOpen, Heart, ShieldCheck, Sparkles, Unplug } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { backend } from "../lib/api";
import { useI18n } from "../lib/i18n";

const STACK = ["Rust", "Tauri 2", "React 18", "TypeScript", "Vite", "Manrope", "Space Grotesk", "Keyline Icons"];

export function AboutView() {
  const { t } = useI18n();
  const { boot, openExternal } = useApp();
  const version = boot?.appVersion ?? "0.0.0";

  const steps = [
    { icon: <CodeXml size={19} />, title: t("about.how.step1.title"), text: t("about.how.step1.text") },
    { icon: <Download size={19} />, title: t("about.how.step2.title"), text: t("about.how.step2.text") },
    { icon: <Sparkles size={19} />, title: t("about.how.step3.title"), text: t("about.how.step3.text") },
    { icon: <Unplug size={19} />, title: t("about.how.step4.title"), text: t("about.how.step4.text") },
  ];

  return (
    <div className="view about-view">
      <section className="about-hero">
        <div className="about-hero__glow" aria-hidden="true" />
        <img className="about-hero__logo" src="/suithov-mark.svg" alt="" width={108} height={108} draggable={false} />
        <div className="about-hero__main">
          <div className="about-hero__title-row">
            <h2>SuitHov</h2>
            <span className="version-pill version-pill--accent">v{version}</span>
          </div>
          <p className="about-hero__tagline">{t("about.tagline")}</p>
          <div className="about-hero__creator">
            <img src="/hovilden.webp" alt="Hovilden" width={34} height={34} draggable={false} />
            <div>
              <strong>{t("about.madeBy")}</strong>
              <span>{t("about.creator.title")}</span>
            </div>
          </div>
          <div className="about-hero__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => void openExternal("https://github.com/Hovilden")}>
              <CodeXml size={15} />
              {t("about.links.github")}
              <ArrowUpRight size={14} />
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openExternal("https://github.com/Hovilden/SuitHov")}>
              {t("about.links.repo")}
              <ArrowUpRight size={14} />
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openExternal("https://linktr.ee/hovil")}>
              {t("about.links.linktree")}
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      </section>

      <div className="about-grid">
        <section className="panel about-panel about-panel--wide">
          <header className="panel__title about-panel__head">
            <span className="panel-icon">
              <Sparkles size={17} />
            </span>
            <h3>{t("about.how.title")}</h3>
          </header>
          <div className="about-steps">
            {steps.map((step, idx) => (
              <div key={step.title} className="about-step">
                <span className="about-step__icon">{step.icon}</span>
                <div>
                  <strong>
                    <span className="about-step__num">0{idx + 1}</span>
                    {step.title}
                  </strong>
                  <p>{step.text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel about-panel">
          <header className="panel__title about-panel__head">
            <span className="panel-icon">
              <Heart size={17} />
            </span>
            <h3>{t("about.creator.title")}</h3>
          </header>
          <p className="about-text">{t("about.creator.text")}</p>
          <p className="about-thanks">
            <Heart size={14} />
            {t("about.thanks")}
          </p>
        </section>

        <section className="panel about-panel">
          <header className="panel__title about-panel__head">
            <span className="panel-icon">
              <CodeXml size={17} />
            </span>
            <h3>{t("about.stack.title")}</h3>
          </header>
          <div className="tech-chips">
            {STACK.map((item) => (
              <span key={item} className="tech-chip">
                {item}
              </span>
            ))}
          </div>
          <p className="about-text">{t("about.stack.text")}</p>
        </section>

        <section className="panel about-panel about-panel--wide">
          <header className="panel__title about-panel__head">
            <span className="panel-icon">
              <ShieldCheck size={17} />
            </span>
            <h3>{t("about.credits.title")}</h3>
          </header>
          <p className="about-text">{t("about.credits.text")}</p>
          <div className="about-data">
            <div className="about-data__text">
              <strong>{t("about.dataDir")}</strong>
              <code title={boot?.dataDir}>{boot?.dataDir ?? "—"}</code>
            </div>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void backend.openDataDir().catch(() => {})}>
              <FolderOpen size={14} />
              {t("about.openData")}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

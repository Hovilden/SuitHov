import { useEffect, useRef } from "react";
import { CircleAlert, RefreshCw } from "@keyline-icons/react";
import { Banner } from "./components/Banner";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { InstallDock } from "./components/InstallDock";
import { QrModal } from "./components/QrModal";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { TopBar } from "./components/TopBar";
import { AppProvider, useApp } from "./context/AppContext";
import { useI18n } from "./lib/i18n";
import { AboutView } from "./views/AboutView";
import { CatalogView } from "./views/CatalogView";
import { DetailView } from "./views/DetailView";
import { HomeView } from "./views/HomeView";
import { InstalledView } from "./views/InstalledView";
import { SettingsView } from "./views/SettingsView";
import { UpdatesView } from "./views/UpdatesView";

function SplashScreen() {
  const { t } = useI18n();
  return (
    <div className="splash" role="status" aria-live="polite">
      <div className="splash__glow" aria-hidden="true" />
      <img className="splash__mark" src="/suithov-mark.svg" alt="" width={86} height={86} draggable={false} />
      <strong className="splash__name">SuitHov</strong>
      <span className="splash__hint">{t("common.loading")}</span>
      <div className="splash__bar" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

function FatalScreen({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <div className="fatal-screen">
      <div className="fatal-card" role="alert">
        <span className="fatal-card__icon">
          <CircleAlert size={26} />
        </span>
        <h1>SuitHov</h1>
        <p>{t("error.load", { error: message })}</p>
        <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
          <RefreshCw size={16} />
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}

function Shell() {
  const { loading, fatalError, route, banner } = useApp();
  const scrollRef = useRef<HTMLDivElement>(null);
  const routeKey = JSON.stringify(route);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [routeKey]);

  if (loading) return <SplashScreen />;
  if (fatalError) return <FatalScreen message={fatalError} />;

  let view = <HomeView />;
  if (route.name === "catalog") view = <CatalogView />;
  else if (route.name === "detail") view = <DetailView key={route.appId} appId={route.appId} />;
  else if (route.name === "updates") view = <UpdatesView />;
  else if (route.name === "installed") view = <InstalledView />;
  else if (route.name === "settings") view = <SettingsView />;
  else if (route.name === "about") view = <AboutView />;

  return (
    <div className={`app-shell ${banner ? "has-banner" : ""}`}>
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="app-main">
          <TopBar />
          <Banner />
          <div className="app-scroll" ref={scrollRef}>
            <div className="app-scroll__inner">{view}</div>
          </div>
        </main>
      </div>
      <Toasts />
      <InstallDock />
      <QrModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Shell />
      </AppProvider>
    </ErrorBoundary>
  );
}

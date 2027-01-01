import { Component, type ErrorInfo, type ReactNode } from "react";
import { CircleAlert, RefreshCw } from "@keyline-icons/react";
import { backend } from "../lib/api";
import { useI18n } from "../lib/i18n";

function ErrorFallback({ message, onReload }: { message: string; onReload: () => void }) {
  const { t } = useI18n();
  return (
    <div className="fatal-screen">
      <div className="fatal-card" role="alert">
        <span className="fatal-card__icon">
          <CircleAlert size={26} />
        </span>
        <h1>{t("error.boundary.title")}</h1>
        <p>{t("error.boundary.text")}</p>
        <code>{message}</code>
        <button type="button" className="btn btn--primary" onClick={onReload}>
          <RefreshCw size={16} />
          {t("error.boundary.reload")}
        </button>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void backend.logFrontendError(`${error.message}\n${error.stack ?? ""}\n${info.componentStack ?? ""}`).catch(() => {});
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback message={this.state.message} onReload={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}

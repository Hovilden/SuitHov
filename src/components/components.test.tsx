import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppCard } from "./AppCard";
import { ConfirmDialog } from "./ConfirmDialog";
import { Segmented, Toggle } from "./Controls";
import type { AppEntry } from "../lib/types";

const contextState = {
  installed: [] as Array<{ appId: string; name: string; version: string; installedAt: number; source: string; assetName: null; exePath: null; installDir: null; uninstallString: null; portable: boolean }>,
  updates: [] as Array<{ appId: string; name: string; installedVersion: string; latestVersion: string; releaseTag: string; publishedAt: string; notesExcerpt: string; assetId: number | null; portable: boolean }>,
};

vi.mock("../context/AppContext", () => ({
  useApp: () => contextState,
}));

const sampleApp: AppEntry = {
  id: "mohov",
  name: "MoHov",
  displayName: "MoHov",
  repo: "Hovilden/MoHov",
  releasesRepo: null,
  repoUrl: "https://github.com/Hovilden/MoHov",
  description: "Tu biblioteca multimedia local convertida en un cine privado.",
  category: "multimedia",
  language: "Rust",
  stars: 0,
  topics: [],
  license: "GPL-3.0",
  homepage: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2027-01-01T00:00:00Z",
  pushedAt: "2027-01-01T00:00:00Z",
  defaultBranch: "main",
  isLauncher: false,
  archived: false,
  isReleaseRepo: false,
  iconUrl: null,
  readme: "# MoHov",
  readmeUrl: "",
  platforms: ["windows", "android"],
  releases: [
    {
      tag: "v1.1.8",
      version: "1.1.8",
      name: "MoHov v1.1.8",
      body: "",
      htmlUrl: "",
      publishedAt: "2027-01-01T00:00:00Z",
      prerelease: false,
      assets: [],
    },
  ],
};

beforeEach(() => {
  document.documentElement.lang = "es";
  contextState.installed = [];
  contextState.updates = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AppCard", () => {
  it("muestra nombre, descripción (para la expansión) y plataformas", () => {
    render(<AppCard app={sampleApp} onOpen={() => {}} />);
    expect(screen.getByText("MoHov")).toBeInTheDocument();
    expect(screen.getByText(sampleApp.description)).toBeInTheDocument();
    expect(screen.getByText("Windows")).toBeInTheDocument();
    expect(screen.getByText("Android")).toBeInTheDocument();
    expect(screen.getByText("v1.1.8")).toBeInTheDocument();
    expect(screen.getByText("Ver ficha completa")).toBeInTheDocument();
  });

  it("abre la ficha al hacer clic y con Enter/Espacio", () => {
    const onOpen = vi.fn();
    render(<AppCard app={sampleApp} onOpen={onOpen} />);
    const card = screen.getByRole("button", { name: /MoHov/ });
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "Escape" });
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onOpen).toHaveBeenCalledWith("mohov");
  });

  it("refleja instalada y actualización disponible", () => {
    contextState.installed = [
      { appId: "mohov", name: "MoHov", version: "1.1.7", installedAt: 1, source: "detected", assetName: null, exePath: null, installDir: null, uninstallString: null, portable: false },
    ];
    contextState.updates = [
      { appId: "mohov", name: "MoHov", installedVersion: "1.1.7", latestVersion: "1.1.8", releaseTag: "v1.1.8", publishedAt: "2027-01-01T00:00:00Z", notesExcerpt: "", assetId: 1, portable: false },
    ];
    render(<AppCard app={sampleApp} onOpen={() => {}} />);
    expect(screen.getByText("Actualización v1.1.8")).toBeInTheDocument();
  });

  it("muestra Próximamente si no hay releases", () => {
    render(<AppCard app={{ ...sampleApp, releases: [], platforms: [] }} onOpen={() => {}} />);
    expect(screen.getByText("Próximamente")).toBeInTheDocument();
    expect(screen.getByText("Sin releases todavía")).toBeInTheDocument();
    expect(screen.getByText("Código fuente")).toBeInTheDocument();
  });
});

describe("controles", () => {
  it("Toggle alterna y refleja aria-checked", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Toggle checked={false} onChange={onChange} label="Iniciar con Windows" />);
    const sw = screen.getByRole("switch", { name: "Iniciar con Windows" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<Toggle checked onChange={onChange} label="Iniciar con Windows" />);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  });

  it("Toggle deshabilitado no dispara cambios", () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} label="X" disabled />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Segmented selecciona opciones y respeta la activa", () => {
    const onChange = vi.fn();
    render(
      <Segmented
        label="Tema"
        value="dark"
        onChange={onChange}
        options={[
          { value: "dark", label: "Oscuro" },
          { value: "light", label: "Claro" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Oscuro" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Claro" }));
    expect(onChange).toHaveBeenCalledWith("light");
    expect(screen.getByRole("radio", { name: "Oscuro" })).toHaveAttribute("aria-checked", "true");
  });
});

describe("ConfirmDialog", () => {
  it("no renderiza nada cerrado", () => {
    const { container } = render(
      <ConfirmDialog open={false} title="T" text="X" confirmLabel="Sí" cancelLabel="No" onConfirm={() => {}} onCancel={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("confirma, cancela con Escape y con el fondo", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog open title="¿Desinstalar?" text="Se borrará" confirmLabel="Desinstalar" cancelLabel="Cancelar" danger onConfirm={onConfirm} onCancel={onCancel} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Desinstalar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("ocupado bloquea la cancelación", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog open title="T" text="X" confirmLabel="Sí" cancelLabel="No" busy onConfirm={() => {}} onCancel={onCancel} />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(onCancel).not.toHaveBeenCalled();
  });
});

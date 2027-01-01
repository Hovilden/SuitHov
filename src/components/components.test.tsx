import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppCard } from "./AppCard";
import { AppIcon } from "./AppIcon";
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
  it("muestra nombre y plataformas, y abre la descripción en un panel flotante sin expandir la tarjeta", () => {
    const { container } = render(<AppCard app={sampleApp} onOpen={() => {}} />);
    const card = screen.getByRole("button", { name: /MoHov/ });
    expect(screen.getByText("MoHov")).toBeInTheDocument();
    expect(screen.getByText("Windows")).toBeInTheDocument();
    expect(screen.getByText("Android")).toBeInTheDocument();
    expect(screen.getAllByText("v1.1.8").length).toBeGreaterThan(0);
    // La descripción no forma parte de la tarjeta (no altera la rejilla).
    expect(screen.queryByText(sampleApp.description)).toBeNull();
    const heightBefore = container.querySelector(".app-card")!.className;

    fireEvent.mouseEnter(card);
    const float = screen.getByText(sampleApp.description).closest(".app-card__float");
    expect(float).not.toBeNull();
    // El panel vive en un portal sobre document.body, fuera de la tarjeta.
    expect(float!.parentElement).toBe(document.body);
    expect(screen.getByText("Ver ficha completa")).toBeInTheDocument();
    expect(container.querySelector(".app-card")!.className).toBe(heightBefore);
    expect(card.getAttribute("aria-expanded")).toBe("true");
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

describe("AppIcon", () => {
  const withIcon = { ...sampleApp, iconUrl: "https://raw.githubusercontent.com/Hovilden/AudioH/main/icon.png" };

  it("con icono remoto no pinta el monograma detrás (aunque el PNG sea transparente)", () => {
    const { container } = render(<AppIcon app={withIcon} size={56} />);
    const root = container.querySelector(".app-icon")!;
    expect(root).toHaveClass("app-icon--image");
    expect(container.querySelector(".app-icon__img")).not.toBeNull();
    expect(container.querySelector(".app-icon__mono")).toBeNull();
  });

  it("sin icono usa el monograma como respaldo real", () => {
    const { container } = render(<AppIcon app={{ ...sampleApp, iconUrl: null }} size={56} />);
    const root = container.querySelector(".app-icon")!;
    expect(root).toHaveClass("app-icon--glyph");
    expect(container.querySelector(".app-icon__img")).toBeNull();
    expect(container.querySelector(".app-icon__mono")?.textContent).toBe("MH");
  });

  it("si el icono falla aparece el monograma y se quita la imagen rota", () => {
    const { container } = render(<AppIcon app={withIcon} size={56} />);
    const img = container.querySelector(".app-icon__img")!;
    fireEvent.load(img);
    expect(container.querySelector(".app-icon__img")).toHaveClass("is-loaded");
    fireEvent.error(img);
    expect(container.querySelector(".app-icon__img")).toBeNull();
    expect(container.querySelector(".app-icon__mono")).not.toBeNull();
    expect(container.querySelector(".app-icon")).toHaveClass("app-icon--glyph");
  });

  it("SuitHov usa su propia marca como icono", () => {
    const { container } = render(<AppIcon app={{ ...sampleApp, id: "suithov", displayName: "SuitHov", iconUrl: null }} size={48} />);
    const img = container.querySelector<HTMLImageElement>(".app-icon__img")!;
    expect(img.getAttribute("src")).toBe("/suithov-mark.svg");
    expect(container.querySelector(".app-icon__mono")).toBeNull();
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

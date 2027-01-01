import { describe, expect, it } from "vitest";
import { dictionaries, translate } from "./i18n";
import { isMostlyCode, rehypeResolveUrls, resolveMarkdownUrl, resolveSrcSet } from "./markdown";

const repo = "Hovilden/MoHov";
const branch = "main";

describe("resolución de URLs de READMEs", () => {
  it("resuelve imágenes y enlaces relativos a raw/blob de GitHub", () => {
    expect(resolveMarkdownUrl("docs/capturas/inicio.png", "image", repo, branch)).toBe(
      "https://raw.githubusercontent.com/Hovilden/MoHov/main/docs/capturas/inicio.png",
    );
    expect(resolveMarkdownUrl("./docs/guia.md", "link", repo, branch)).toBe(
      "https://github.com/Hovilden/MoHov/blob/main/docs/guia.md",
    );
    expect(resolveMarkdownUrl("/assets/icon.png", "image", repo, branch)).toBe(
      "https://raw.githubusercontent.com/Hovilden/MoHov/main/assets/icon.png",
    );
    expect(resolveMarkdownUrl("../otro.md", "link", "Hovilden/App", "dev")).toBe(
      "https://github.com/Hovilden/App/blob/dev/../otro.md".replace("/dev/../", "/"),
    );
  });

  it("conserva URLs absolutas, anclas y correo", () => {
    expect(resolveMarkdownUrl("https://example.com/a?b=1", "link", repo, branch)).toBe("https://example.com/a?b=1");
    expect(resolveMarkdownUrl("http://example.com/x.png", "image", repo, branch)).toBe("http://example.com/x.png");
    expect(resolveMarkdownUrl("#seccion", "link", repo, branch)).toBe("#seccion");
    expect(resolveMarkdownUrl("#seccion", "image", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("mailto:hola@example.com", "link", repo, branch)).toBe("mailto:hola@example.com");
    expect(resolveMarkdownUrl("mailto:hola@example.com", "image", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("//cdn.example.com/a.png", "image", repo, branch)).toBe("https://cdn.example.com/a.png");
    expect(resolveMarkdownUrl("data:image/png;base64,AAAA", "image", repo, branch)).toBe("data:image/png;base64,AAAA");
    expect(resolveMarkdownUrl("data:text/html,<b>x</b>", "link", repo, branch)).toBe("");
  });

  it("bloquea esquemas peligrosos y entradas vacías", () => {
    expect(resolveMarkdownUrl("javascript:alert(1)", "link", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("JavaScript:alert(1)", "image", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("file:///C:/Windows/win.ini", "link", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("vbscript:msgbox(1)", "link", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("", "link", repo, branch)).toBe("");
    expect(resolveMarkdownUrl("   ", "image", repo, branch)).toBe("");
  });

  it("reescribe srcSet y nodos HTML crudos", () => {
    expect(resolveSrcSet("docs/a.png 1x, docs/b.png 2x", repo, branch)).toBe(
      "https://raw.githubusercontent.com/Hovilden/MoHov/main/docs/a.png 1x, https://raw.githubusercontent.com/Hovilden/MoHov/main/docs/b.png 2x",
    );
    const tree = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "p",
          properties: { align: "center" },
          children: [
            { type: "element", tagName: "img", properties: { src: "assets/icon-256.png", alt: "icon" }, children: [] },
            { type: "element", tagName: "a", properties: { href: "docs/guia.md" }, children: [] },
          ],
        },
      ],
    };
    rehypeResolveUrls({ repo, branch })(tree);
    const p: any = tree.children[0];
    expect(p.children[0].properties.src).toBe("https://raw.githubusercontent.com/Hovilden/MoHov/main/assets/icon-256.png");
    expect(p.children[1].properties.href).toBe("https://github.com/Hovilden/MoHov/blob/main/docs/guia.md");
  });

  it("detecta documentos casi totalmente compuestos por código", () => {
    expect(isMostlyCode("```js\nconsole.log('hola mundo largo y tendido');\n```")).toBe(true);
    expect(isMostlyCode("")).toBe(true);
    expect(isMostlyCode("# Hola\n\nEsto es una explicación suficientemente larga como para traducirse sin problema.")).toBe(false);
  });
});

describe("i18n", () => {
  it("los tres idiomas tienen exactamente las mismas claves y ninguna vacía", () => {
    const esKeys = Object.keys(dictionaries.es).sort();
    expect(Object.keys(dictionaries.en).sort()).toEqual(esKeys);
    expect(Object.keys(dictionaries.zh).sort()).toEqual(esKeys);
    for (const locale of ["es", "en", "zh"]) {
      for (const key of esKeys) {
        expect(dictionaries[locale][key as keyof typeof dictionaries.es].trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
    expect(esKeys.length).toBeGreaterThan(300);
  });

  it("interpola variables y cae a español si falta el idioma", () => {
    expect(translate("es", "catalog.count", { count: 5 })).toBe("5 proyectos");
    expect(translate("en", "catalog.count", { count: 5 })).toBe("5 projects");
    expect(translate("zh", "catalog.count", { count: 5 })).toBe("5 个项目");
    expect(translate("fr", "nav.home")).toBe("Inicio");
    expect(translate("es", "clave.inexistente")).toBe("clave.inexistente");
    expect(translate("en", "updates.installed.from", { old: "1.0", new: "1.1" })).toBe("From v1.0 to v1.1");
  });
});

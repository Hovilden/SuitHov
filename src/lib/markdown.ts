/** Resolución de URLs relativas de READMEs y reescritura de HTML crudo. */

export type MarkdownUrlKind = "image" | "link";

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function resolveMarkdownUrl(raw: string, kind: MarkdownUrlKind, repo: string, branch: string): string {
  const url = (raw ?? "").trim();
  if (!url) return "";
  if (url.startsWith("#")) return kind === "link" ? url : "";
  if (/^https?:\/\//i.test(url)) return url;
  if (/^mailto:/i.test(url)) return kind === "link" ? url : "";
  if (/^data:image\//i.test(url)) return kind === "image" ? url : "";
  if (url.startsWith("//")) return `https:${url}`;
  // Cualquier otro esquema (javascript:, file:, vbscript:, etc.) se bloquea.
  if (SCHEME_RE.test(url)) return "";

  const base =
    kind === "image"
      ? `https://raw.githubusercontent.com/${repo}/${branch}/`
      : `https://github.com/${repo}/blob/${branch}/`;
  const relative = url.replace(/^\.\//, "").replace(/^\/+/, "");
  try {
    const resolved = new URL(relative, base);
    if (resolved.protocol !== "https:") return "";
    return resolved.toString();
  } catch {
    return "";
  }
}

export function resolveSrcSet(srcSet: string, repo: string, branch: string): string {
  return srcSet
    .split(",")
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return "";
      const pieces = trimmed.split(/\s+/);
      const resolved = resolveMarkdownUrl(pieces[0], "image", repo, branch);
      if (!resolved) return "";
      return [resolved, ...pieces.slice(1)].join(" ");
    })
    .filter(Boolean)
    .join(", ");
}

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function walk(node: HastNode, repo: string, branch: string): void {
  if (node.type === "element" && node.properties) {
    const tag = node.tagName;
    if (tag === "img" || tag === "source" || tag === "video" || tag === "audio") {
      if (typeof node.properties.src === "string") {
        node.properties.src = resolveMarkdownUrl(node.properties.src, "image", repo, branch);
      }
      if (typeof node.properties.srcSet === "string") {
        node.properties.srcSet = resolveSrcSet(node.properties.srcSet, repo, branch);
      }
    }
    if (tag === "a" && typeof node.properties.href === "string") {
      node.properties.href = resolveMarkdownUrl(node.properties.href, "link", repo, branch);
    }
  }
  for (const child of node.children ?? []) walk(child, repo, branch);
}

export function rehypeResolveUrls(options: { repo: string; branch: string }) {
  return (tree: HastNode) => {
    walk(tree, options.repo, options.branch);
  };
}

/** Divide un texto Markdown en bloques simples para una traducción provisional. */
export function isMostlyCode(markdown: string): boolean {
  const total = markdown.length;
  if (total === 0) return true;
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
  return withoutFences.trim().length < Math.max(40, total * 0.25);
}

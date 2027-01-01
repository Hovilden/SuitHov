import { useMemo, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";
import { ImageOff } from "@keyline-icons/react";
import { rehypeResolveUrls, resolveMarkdownUrl } from "../lib/markdown";
import type { AppEntry } from "../lib/types";

type ExtraProps = { node?: unknown };

const defaultAttrs = defaultSchema.attributes ?? {};

const schema = {
  ...defaultSchema,
  tagNames: Array.from(
    new Set([
      ...(defaultSchema.tagNames ?? []),
      "details",
      "summary",
      "picture",
      "source",
      "kbd",
      "sup",
      "sub",
      "mark",
      "figure",
      "figcaption",
    ]),
  ),
  attributes: {
    ...defaultAttrs,
    img: [...(defaultAttrs.img ?? []), "align", "width", "height"],
    a: [...(defaultAttrs.a ?? []), "align"],
    p: [...(defaultAttrs.p ?? []), "align"],
    div: [...(defaultAttrs.div ?? []), "align"],
    h1: [...(defaultAttrs.h1 ?? []), "align"],
    h2: [...(defaultAttrs.h2 ?? []), "align"],
    h3: [...(defaultAttrs.h3 ?? []), "align"],
    h4: [...(defaultAttrs.h4 ?? []), "align"],
    table: [...(defaultAttrs.table ?? []), "align"],
    th: [...(defaultAttrs.th ?? []), "align"],
    td: [...(defaultAttrs.td ?? []), "align"],
    source: ["src", "srcSet", "type", "media"],
    details: ["open"],
    summary: [],
    kbd: [],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["http", "https", "data"],
  },
} as typeof defaultSchema;

function stripNode<T extends ExtraProps>(props: T): Omit<T, "node"> {
  const copy: Record<string, unknown> = { ...props };
  delete copy.node;
  return copy as Omit<T, "node">;
}

function MarkdownImage(props: ComponentPropsWithoutRef<"img"> & ExtraProps) {
  const clean = stripNode(props);
  const alt = clean.alt ?? "";
  const [failed, setFailed] = useState(false);
  const src = typeof clean.src === "string" ? clean.src : "";
  if (failed || !src) {
    return (
      <span className="md-img-fallback" role="img" aria-label={alt || "Imagen"}>
        <ImageOff size={14} />
        <span>{alt || "Imagen no disponible"}</span>
      </span>
    );
  }
  return (
    <img
      {...clean}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

function MarkdownLink({
  onOpenExternal,
  ...props
}: ComponentPropsWithoutRef<"a"> & ExtraProps & { onOpenExternal: (url: string) => void }) {
  const clean = stripNode(props);
  const href = typeof clean.href === "string" ? clean.href : "";
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!href) {
      e.preventDefault();
      return;
    }
    if (href.startsWith("#")) {
      // Ancla interna del README: desplazamiento suave dentro del contenedor.
      e.preventDefault();
      const root = e.currentTarget.closest(".md-body");
      const id = decodeURIComponent(href.slice(1));
      const target = root?.querySelector(`[id="${CSS.escape(id)}"]`) ?? document.getElementById(id);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    e.preventDefault();
    onOpenExternal(href);
  };
  return <a {...clean} href={href} onClick={onClick} rel="noreferrer noopener" />;
}

export function MarkdownView({
  markdown,
  app,
  onOpenExternal,
  className = "",
}: {
  markdown: string;
  app: Pick<AppEntry, "repo" | "defaultBranch">;
  onOpenExternal: (url: string) => void;
  className?: string;
}) {
  const rehypePlugins = useMemo(
    () =>
      [
        rehypeRaw,
        [rehypeResolveUrls, { repo: app.repo, branch: app.defaultBranch }],
        [rehypeSanitize, schema],
        rehypeSlug,
        [rehypeHighlight, { detect: false, ignoreMissing: true }],
      ] as never,
    [app.repo, app.defaultBranch],
  );

  const components = useMemo(
    () => ({
      img: MarkdownImage,
      a: (props: ComponentPropsWithoutRef<"a"> & ExtraProps) => <MarkdownLink {...props} onOpenExternal={onOpenExternal} />,
      table: ({ children }: { children?: ReactNode }) => (
        <div className="md-table-wrap">
          <table>{children}</table>
        </div>
      ),
    }),
    [onOpenExternal],
  );

  const urlTransform = useMemo(
    () => (url: string, key: string) =>
      resolveMarkdownUrl(url, key === "src" ? "image" : "link", app.repo, app.defaultBranch),
    [app.repo, app.defaultBranch],
  );

  return (
    <div className={`md-body ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        components={components as never}
        urlTransform={urlTransform}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

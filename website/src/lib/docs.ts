import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";

export type Locale = "en" | "zh";

export interface DocNavItem {
    slug: string;
    sectionEn: string;
    sectionZh: string;
    titleEn: string;
    titleZh: string;
    descriptionEn: string;
    descriptionZh: string;
    fileEn: string;
    fileZh: string;
}

export interface DocHeading {
    depth: number;
    text: string;
    slug: string;
}

export interface RenderedDoc {
    item: DocNavItem;
    locale: Locale;
    title: string;
    description: string;
    html: string;
    headings: DocHeading[];
    plainExcerpt: string;
}

const REPO_ROOT = resolve(process.cwd(), "..");

export const DOC_ITEMS: DocNavItem[] = [
    {
        slug: "getting-started",
        sectionEn: "Getting Started",
        sectionZh: "快速开始",
        titleEn: "Quick Start & Overview",
        titleZh: "快速上手与总览",
        descriptionEn: "Install @opendive/stream, launch Visual Studio, and run hybrid visual streams in 30 seconds.",
        descriptionZh: "30 秒安装 @opendive/stream、体验可视化工作台并启动混合视觉感知流。",
        fileEn: "README.md",
        fileZh: "README.zh-CN.md",
    },
    {
        slug: "llm-configuration",
        sectionEn: "Getting Started",
        sectionZh: "快速开始",
        titleEn: "Gemini Live 1, Duplex 1 & LLM Setup",
        titleZh: "Gemini Live 1、Duplex 1 与模型配置",
        descriptionEn: "Configure Live Interactions API (WebRTC & WebSocket), ephemeral auth_tokens, Vision REST, and local Ollama/vLLM.",
        descriptionZh: "配置 Live Interactions API（WebRTC / WebSocket）、临时 auth_token、视觉 REST 与本地 Ollama/vLLM。",
        fileEn: "docs/llm-configuration.md",
        fileZh: "docs/zh-CN/llm-configuration.md",
    },
    {
        slug: "mcp-guide",
        sectionEn: "Coding Agents",
        sectionZh: "编程代理集成",
        titleEn: "MCP Server & Visual Grounding",
        titleZh: "MCP 服务与画布级联定位",
        descriptionEn: "Connect opendive-mcp to Claude Code, Codex, Antigravity, Cursor & Hermes with 0..1000 grid zoom grounding.",
        descriptionZh: "通过 opendive-mcp 将混合感知与 0..1000 标尺定位挂载至 Claude Code、Codex、Antigravity、Cursor 与 Hermes。",
        fileEn: "docs/mcp-guide.md",
        fileZh: "docs/zh-CN/mcp-guide.md",
    },
    {
        slug: "architecture",
        sectionEn: "Core Architecture",
        sectionZh: "核心架构",
        titleEn: "7-Layer Acyclic Architecture",
        titleZh: "7 层无环架构设计",
        descriptionEn: "Tree-shakeable layered modules: chromatic diff, hybrid routing, SafetyGate v2.1, instant lane, and bounded sessions.",
        descriptionZh: "严格分层无环依赖设计：色度差分、跨模态路由、安全门控 v2.1、0-LLM 瞬时直达与有界会话引擎。",
        fileEn: "docs/architecture.md",
        fileZh: "docs/zh-CN/architecture.md",
    },
    {
        slug: "benchmarks",
        sectionEn: "Benchmarks & Evidence",
        sectionZh: "基准评测",
        titleEn: "Public Web & Offline Benchmarks",
        titleZh: "真实公开网站与离线基准评测",
        descriptionEn: "12-site × 4-paradigm (48-trial) public web results, 7-suite Freefall comparison, and 0px Chart.js grounding.",
        descriptionZh: "12 个真实网站 × 4 范式（48 次试验）量化对比、7 大离线套件对标 Freefall 及 Chart.js 0px 定位实测。",
        fileEn: "docs/benchmarks.md",
        fileZh: "docs/zh-CN/benchmarks.md",
    },
    {
        slug: "changelog",
        sectionEn: "Project",
        sectionZh: "项目演进",
        titleEn: "Changelog",
        titleZh: "版本变更日志",
        descriptionEn: "Release history including v0.5.0 decoupled sidecar, v0.4.0 Gemini Live 1 / Duplex 1, v0.3.0 MCP + Grounder, and v0.2.1 architecture.",
        descriptionZh: "版本发布记录，涵盖 v0.5.0 解耦双工侧车、v0.4.0 Gemini Live 1 / Duplex 1、v0.3.0 MCP 定位器与 v0.2.1 架构重构。",
        fileEn: "CHANGELOG.md",
        fileZh: "CHANGELOG.md",
    },
];

const LINK_REWRITE_MAP: Record<string, string> = {
    "README.md": "getting-started",
    "README.zh-CN.md": "getting-started",
    "llm-configuration.md": "llm-configuration",
    "mcp-guide.md": "mcp-guide",
    "architecture.md": "architecture",
    "benchmarks.md": "benchmarks",
    "CHANGELOG.md": "changelog",
};

let highlighterPromise: Promise<Highlighter> | null = null;

function getHighlighter(): Promise<Highlighter> {
    if (!highlighterPromise) {
        highlighterPromise = createHighlighter({
            themes: ["github-light", "github-dark-default"],
            langs: [
                "ts",
                "tsx",
                "typescript",
                "js",
                "javascript",
                "bash",
                "sh",
                "shell",
                "json",
                "yaml",
                "html",
                "css",
                "markdown",
                "md",
                "text",
                "dotenv",
                "ini",
            ],
        });
    }
    return highlighterPromise;
}

function slugifyHeading(text: string): string {
    return text
        .toLowerCase()
        .replace(/<[^>]+>/g, "")
        .replace(/[`*_~]/g, "")
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .trim()
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

function escapeHtml(str: string): string {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function rewriteHref(href: string, locale: Locale): string {
    if (!href || href.startsWith("http://") || href.startsWith("https://") || href.startsWith("#")) {
        return href;
    }
    const clean = href.replace(/^\.\//, "").replace(/^\.\.\//, "");
    if (clean === "llms.txt") return "/llms.txt";
    const [filePart, hashPart] = clean.split("#");
    const baseName = (filePart || "").split("/").pop() || "";
    const targetSlug = LINK_REWRITE_MAP[baseName];
    if (targetSlug) {
        const prefix = locale === "zh" ? "/zh/docs" : "/docs";
        return `${prefix}/${targetSlug}${hashPart ? `#${hashPart}` : ""}`;
    }
    if (
        clean.startsWith("src/") ||
        clean.startsWith("examples/") ||
        clean.startsWith("mcp/") ||
        clean.startsWith("test/")
    ) {
        return `https://github.com/cosin2077/opendive/blob/main/${clean}`;
    }
    return href;
}

function stripLeadingHeadingAndLocaleBar(markdown: string): string {
    return markdown
        .replace(/^#\s+.+\n+/, "")
        .replace(/^\[(?:English|中文|简体中文)\]\([^)]+\)\s*\|\s*[^\n]+\n+/m, "")
        .replace(/^(\*\*English\*\*|English|\*\*简体中文\*\*|中文)\s*\|\s*\[[^\]]+\]\([^)]+\)[^\n]*\n+/m, "")
        .trim();
}

export async function renderDoc(slug: string, locale: Locale): Promise<RenderedDoc> {
    const item = DOC_ITEMS.find((d) => d.slug === slug);
    if (!item) {
        throw new Error(`Unknown doc slug: ${slug}`);
    }

    const filePath = resolve(REPO_ROOT, locale === "zh" ? item.fileZh : item.fileEn);
    const raw = readFileSync(filePath, "utf-8");
    const bodyMd = stripLeadingHeadingAndLocaleBar(raw);
    const highlighter = await getHighlighter();

    const headings: DocHeading[] = [];
    const usedSlugs = new Map<string, number>();

    const marked = new Marked({
        gfm: true,
        breaks: false,
    });

    marked.use({
        renderer: {
            heading({ tokens, depth }) {
                const renderedText = this.parser.parseInline(tokens);
                const plainText = renderedText.replace(/<[^>]+>/g, "").trim();
                let id = slugifyHeading(plainText) || `section-${headings.length + 1}`;
                const seen = usedSlugs.get(id) ?? 0;
                usedSlugs.set(id, seen + 1);
                if (seen > 0) id = `${id}-${seen}`;

                if (depth >= 2 && depth <= 3) {
                    headings.push({ depth, text: plainText, slug: id });
                }
                return `<h${depth} id="${id}">${renderedText}</h${depth}>\n`;
            },
            code({ text, lang }) {
                const rawLang = (lang || "text").trim().toLowerCase();
                const langAlias: Record<string, string> = {
                    env: "ini",
                    dotenv: "ini",
                    mermaid: "text",
                    txt: "text",
                    plaintext: "text",
                    jsonc: "json",
                };
                const mappedLang = langAlias[rawLang] || rawLang;
                const loadedLangs = highlighter.getLoadedLanguages();
                const effectiveLang = loadedLangs.includes(mappedLang) ? mappedLang : "text";
                const highlighted = highlighter.codeToHtml(text, {
                    lang: effectiveLang,
                    themes: {
                        light: "github-light",
                        dark: "github-dark-default",
                    },
                    defaultColor: false,
                });
                const label = rawLang === "text" ? "text" : rawLang;
                const encoded = Buffer.from(text, "utf-8").toString("base64");
                const copyLabel = locale === "zh" ? "复制" : "Copy";
                return `<div class="code-block-wrapper"><div class="code-block-header"><span class="font-mono uppercase tracking-wider text-[11px] text-slate-500 dark:text-[#7b818c]">${escapeHtml(label)}</span><button type="button" class="copy-code-btn inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-slate-900/20 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:hover:border-white/20 dark:hover:text-white transition" data-code-b64="${encoded}">${copyLabel}</button></div>${highlighted}</div>\n`;
            },
            table(token) {
                const header = `<thead><tr>${token.header
                    .map((cell) => {
                        const align = cell.align ? ` style="text-align:${cell.align}"` : "";
                        return `<th${align}>${this.parser.parseInline(cell.tokens)}</th>`;
                    })
                    .join("")}</tr></thead>`;
                const body = `<tbody>${token.rows
                    .map(
                        (row) =>
                            `<tr>${row
                                .map((cell) => {
                                    const align = cell.align
                                        ? ` style="text-align:${cell.align}"`
                                        : "";
                                    return `<td${align}>${this.parser.parseInline(cell.tokens)}</td>`;
                                })
                                .join("")}</tr>`,
                    )
                    .join("")}</tbody>`;
                return `<div class="table-wrap"><table>${header}${body}</table></div>\n`;
            },
            link({ href, title, tokens }) {
                const resolvedHref = rewriteHref(href || "", locale);
                const label = this.parser.parseInline(tokens);
                const isExternal = resolvedHref.startsWith("http://") || resolvedHref.startsWith("https://");
                const attrs = [
                    `href="${escapeHtml(resolvedHref)}"`,
                    title ? `title="${escapeHtml(title)}"` : "",
                    isExternal ? 'target="_blank" rel="noopener noreferrer"' : "",
                ]
                    .filter(Boolean)
                    .join(" ");
                return `<a ${attrs}>${label}</a>`;
            },
        },
    });

    const html = await marked.parse(bodyMd);
    const plainExcerpt = bodyMd
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/[#>*`|\-[\]()]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 420);

    return {
        item,
        locale,
        title: locale === "zh" ? item.titleZh : item.titleEn,
        description: locale === "zh" ? item.descriptionZh : item.descriptionEn,
        html,
        headings,
        plainExcerpt,
    };
}

export interface SearchIndexItem {
    slug: string;
    href: string;
    section: string;
    title: string;
    description: string;
    headings: string[];
    excerpt: string;
}

export async function buildSearchIndex(locale: Locale): Promise<SearchIndexItem[]> {
    const prefix = locale === "zh" ? "/zh/docs" : "/docs";
    const items: SearchIndexItem[] = [
        {
            slug: "studio",
            href: locale === "zh" ? "/zh/studio" : "/studio",
            section: locale === "zh" ? "在线体验" : "Interactive App",
            title: locale === "zh" ? "OpenDive Live Studio（Gemini Live 1 / Duplex 1）" : "OpenDive Live Studio (Gemini Live 1 & Duplex 1)",
            description:
                locale === "zh"
                    ? "填入 Gemini API Key，在线体验全双工实时视频流、隐私遮罩、实时画板竞猜与语音+视觉工具调用。"
                    : "Bring your Gemini API key to experience full-duplex 1 FPS video, privacy masking, live co-drawing & voice+vision tool use.",
            headings: ["WebRTC", "Duplex 1", "Privacy Mask", "Co-Draw", "Tool Calling"],
            excerpt: "gemini-live-duplex-1 gemini-live-1 WebRTC WebSocket Rolling Captions privacy mask BYOK",
        },
    ];
    for (const item of DOC_ITEMS) {
        const rendered = await renderDoc(item.slug, locale);
        items.push({
            slug: item.slug,
            href: `${prefix}/${item.slug}`,
            section: locale === "zh" ? item.sectionZh : item.sectionEn,
            title: rendered.title,
            description: rendered.description,
            headings: rendered.headings.map((h) => h.text),
            excerpt: rendered.plainExcerpt,
        });
    }
    return items;
}

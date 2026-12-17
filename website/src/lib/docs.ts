import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";

export type Locale = "en" | "zh";

export interface DocNavItem {
    slug: string;
    sectionEn: string;
    sectionZh: string;
    titleEn: "Get started",
    titleZh: "快速接入",
    descriptionEn: "Detect a change locally, ask about a frame, or connect a coding agent.",
    descriptionZh: "先在本地检测变化，再尝试让 Agent 看图或操作浏览器。",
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
        titleEn: "Get started",
        titleZh: "快速接入",
        descriptionEn: "Detect a change locally, ask about a frame, or connect a coding agent.",
        descriptionZh: "先在本地检测变化，再尝试让 Agent 看图或操作浏览器。",
        fileEn: "README.md",
        fileZh: "README.zh-CN.md",
    },
    {
        slug: "llm-configuration",
        sectionEn: "Getting Started",
        sectionZh: "快速开始",
        titleEn: "Choose a vision model",
        titleZh: "选择视觉模型",
        descriptionEn: "Set up Gemini Live for screen sharing or use an OpenAI-compatible model for individual images.",
        descriptionZh: "用 Gemini Live 理解连续画面，或用 OpenAI 兼容模型分析单张图片。",
        fileEn: "docs/llm-configuration.md",
        fileZh: "docs/zh-CN/llm-configuration.md",
    },
    {
        slug: "mcp-guide",
        sectionEn: "Coding Agents",
        sectionZh: "编程代理集成",
        titleEn: "Browser tools via MCP",
        titleZh: "通过 MCP 接入浏览器工具",
        descriptionEn: "Connect your coding agent to inspect pages and locate targets on a canvas.",
        descriptionZh: "让编程 Agent 检查网页、等待画面变化、定位画布中的目标。",
        fileEn: "docs/mcp-guide.md",
        fileZh: "docs/zh-CN/mcp-guide.md",
    },
    {
        slug: "architecture",
        sectionEn: "Core Architecture",
        sectionZh: "核心架构",
        titleEn: "How OpenDive works",
        titleZh: "OpenDive 的工作原理",
        descriptionEn: "How the SDK detects changes, selects frames, and handles actions.",
        descriptionZh: "了解 SDK 如何检测变化、选择画面和处理操作。",
        fileEn: "docs/architecture.md",
        fileZh: "docs/zh-CN/architecture.md",
    },
    {
        slug: "benchmarks",
        sectionEn: "Benchmarks & Evidence",
        sectionZh: "基准评测",
        titleEn: "Benchmark results",
        titleZh: "评测结果",
        descriptionEn: "Compare four approaches on 12 web tasks and explore the offline tests.",
        descriptionZh: "查看四种方案在 12 项网页任务中的表现和离线测试结果。",
        fileEn: "docs/benchmarks.md",
        fileZh: "docs/zh-CN/benchmarks.md",
    },
    {
        slug: "changelog",
        sectionEn: "Project",
        sectionZh: "项目演进",
        titleEn: "Changelog",
        titleZh: "版本记录",
        descriptionEn: "See what changed in each SDK release.",
        descriptionZh: "查看各版本新增的功能和修复。",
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
    const clean = href.replace(/^\.\//, "").replace(/^(\.\.\/)+/, "");
    if (clean === "LICENSE") return "https://github.com/cosin2077/opendive/blob/main/LICENSE";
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
                    ? "使用自己的 Gemini API Key，边画边问或分享屏幕。"
                    : "Bring your Gemini API key to draw, ask questions, or share your screen.",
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

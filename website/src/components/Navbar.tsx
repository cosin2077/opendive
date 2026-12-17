import { AnimatePresence, motion } from "framer-motion";
import {
    ArrowRight,
    BookOpen,
    Command,
    FileCode2,
    Github,
    Globe,
    Menu,
    Moon,
    Radio,
    Search,
    Sun,
    X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Locale, SearchIndexItem } from "../lib/docs";

interface NavbarProps {
    locale: Locale;
    currentPath: string;
    searchIndex: SearchIndexItem[];
}

export function Navbar({ locale, currentPath, searchIndex }: NavbarProps) {
    const [searchOpen, setSearchOpen] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [activeIdx, setActiveIdx] = useState(0);
    const [theme, setTheme] = useState<"light" | "dark">("light");

    const isZh = locale === "zh";
    const homeHref = isZh ? "/zh" : "/";
    const studioHref = isZh ? "/zh/studio" : "/studio";
    const docsHref = isZh ? "/zh/docs/getting-started" : "/docs/getting-started";
    const archHref = isZh ? "/zh/docs/architecture" : "/docs/architecture";
    const benchHref = isZh ? "/zh/docs/benchmarks" : "/docs/benchmarks";

    useEffect(() => {
        setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    }, []);

    const toggleTheme = () => {
        const next = theme === "dark" ? "light" : "dark";
        setTheme(next);
        document.documentElement.classList.toggle("dark", next === "dark");
        try {
            localStorage.setItem("opendive-theme", next);
        } catch {}
    };

    const altLocaleHref = useMemo(() => {
        if (isZh) {
            if (currentPath === "/zh" || currentPath === "/zh/") return "/";
            return currentPath.replace(/^\/zh/, "") || "/";
        }
        if (currentPath === "/" || currentPath === "") return "/zh";
        return `/zh${currentPath}`;
    }, [isZh, currentPath]);

    const filteredResults = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return searchIndex.slice(0, 7);
        return searchIndex
            .filter((item) => {
                const hay = [
                    item.title,
                    item.section,
                    item.description,
                    ...item.headings,
                    item.excerpt,
                ]
                    .join(" ")
                    .toLowerCase();
                return hay.includes(q);
            })
            .slice(0, 8);
    }, [query, searchIndex]);

    useEffect(() => {
        setActiveIdx(0);
    }, [query]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setSearchOpen((prev) => !prev);
            } else if (e.key === "Escape") {
                setSearchOpen(false);
                setMobileMenuOpen(false);
            } else if (searchOpen && e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((prev) => (prev + 1) % Math.max(1, filteredResults.length));
            } else if (searchOpen && e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx(
                    (prev) =>
                        (prev - 1 + Math.max(1, filteredResults.length)) %
                        Math.max(1, filteredResults.length),
                );
            } else if (searchOpen && e.key === "Enter" && filteredResults[activeIdx]) {
                window.location.href = filteredResults[activeIdx].href;
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [searchOpen, filteredResults, activeIdx]);

    const navLinks = [
        { label: isZh ? "Live Studio" : "Live Studio", href: studioHref, live: true },
        { label: isZh ? "架构原理" : "Architecture", href: archHref },
        { label: isZh ? "基准评测" : "Benchmarks", href: benchHref },
        { label: isZh ? "文档中心" : "Docs", href: docsHref },
        { label: "llms.txt", href: "/llms.txt", mono: true },
    ];

    return (
        <>
            <header className="sticky top-0 z-50 linear-glass">
                <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
                    <div className="flex items-center gap-6">
                        <a href={homeHref} className="group flex items-center gap-2.5">
                            <span className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-slate-900/10 bg-white shadow-xs dark:border-white/15 dark:bg-gradient-to-br dark:from-[#1b1e2b] dark:to-[#0a0b0e]">
                                <svg
                                    viewBox="0 0 24 24"
                                    className="h-4 w-4"
                                    fill="none"
                                    stroke="url(#nav-od)"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    <defs>
                                        <linearGradient id="nav-od" x1="0" y1="0" x2="24" y2="24">
                                            <stop offset="0%" stopColor="#4f46e5" />
                                            <stop offset="55%" stopColor="#0284c7" />
                                            <stop offset="100%" stopColor="#10b981" />
                                        </linearGradient>
                                    </defs>
                                    <rect x="4" y="5" width="16" height="14" rx="3.5" />
                                    <circle cx="12" cy="12" r="2.7" fill="url(#nav-od)" stroke="none" />
                                </svg>
                            </span>
                            <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
                                opendive
                            </span>
                            <span className="hidden rounded-full border border-slate-900/10 bg-slate-900/[0.03] px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ea4b0] sm:inline-block">
                                v0.4
                            </span>
                        </a>

                        <nav className="hidden items-center gap-1 md:flex">
                            {navLinks.map((link) => {
                                const active =
                                    link.href !== "/llms.txt" &&
                                    (link.href === studioHref
                                        ? currentPath.startsWith(studioHref)
                                        : currentPath.startsWith(
                                              link.href.replace(/\/getting-started$/, ""),
                                          ));
                                return (
                                    <a
                                        key={link.href}
                                        href={link.href}
                                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] transition ${
                                            link.mono ? "font-mono text-[12px]" : ""
                                        } ${
                                            active
                                                ? "bg-slate-900/[0.06] font-medium text-slate-950 dark:bg-white/[0.07] dark:text-white"
                                                : link.live
                                                  ? "font-medium text-indigo-700 hover:bg-indigo-500/[0.08] dark:text-[#a5b4fc] dark:hover:bg-[#5e6ad2]/15"
                                                  : "text-slate-600 hover:bg-slate-900/[0.04] hover:text-slate-950 dark:text-[#8a8f98] dark:hover:bg-white/[0.04] dark:hover:text-white"
                                        }`}
                                    >
                                        {link.live && (
                                            <span className="relative flex h-2 w-2">
                                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                                            </span>
                                        )}
                                        <span>{link.label}</span>
                                    </a>
                                );
                            })}
                        </nav>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2">
                        <button
                            type="button"
                            onClick={() => setSearchOpen(true)}
                            className="flex items-center gap-2 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[12.5px] text-slate-500 shadow-2xs transition hover:border-slate-900/20 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#8a8f98] dark:shadow-none dark:hover:border-white/20 dark:hover:bg-white/[0.06] dark:hover:text-white"
                            aria-label="Search documentation"
                        >
                            <Search className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">
                                {isZh ? "搜索文档..." : "Search docs..."}
                            </span>
                            <kbd className="hidden items-center gap-0.5 rounded border border-slate-900/10 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-[#7b818c] sm:inline-flex">
                                <Command className="h-2.5 w-2.5" />K
                            </kbd>
                        </button>

                        <button
                            type="button"
                            onClick={toggleTheme}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 bg-white text-slate-600 shadow-2xs transition hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:shadow-none dark:hover:border-white/20 dark:hover:text-white"
                            aria-label={theme === "dark" ? "Light mode" : "Dark mode"}
                            title={theme === "dark" ? (isZh ? "亮色主题" : "Light mode") : isZh ? "暗色主题" : "Dark mode"}
                        >
                            {theme === "dark" ? (
                                <Sun className="h-3.5 w-3.5 text-amber-300" />
                            ) : (
                                <Moon className="h-3.5 w-3.5 text-slate-700" />
                            )}
                        </button>

                        <a
                            href={altLocaleHref}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[12px] text-slate-600 shadow-2xs transition hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-[#9ea4b0] dark:shadow-none dark:hover:border-white/20 dark:hover:text-white"
                            title={isZh ? "Switch to English" : "切换到简体中文"}
                        >
                            <Globe className="h-3.5 w-3.5" />
                            <span>{isZh ? "EN" : "中文"}</span>
                        </a>

                        <a
                            href="https://github.com/cosin2077/opendive"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hidden items-center gap-1.5 rounded-lg border border-slate-900/15 bg-slate-900 px-3 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-slate-800 dark:border-white/15 dark:bg-white/[0.08] dark:hover:border-white/25 dark:hover:bg-white/[0.14] sm:inline-flex"
                        >
                            <Github className="h-3.5 w-3.5" />
                            <span>GitHub</span>
                        </a>

                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen((v) => !v)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-600 hover:text-slate-950 dark:border-white/10 dark:text-[#9ea4b0] dark:hover:text-white md:hidden"
                            aria-label="Toggle menu"
                        >
                            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                        </button>
                    </div>
                </div>

                {/* Mobile drawer */}
                <AnimatePresence>
                    {mobileMenuOpen && (
                        <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            className="overflow-hidden border-t border-slate-900/[0.08] bg-white dark:border-white/[0.07] dark:bg-[#0b0c0f] md:hidden"
                        >
                            <div className="flex flex-col gap-1 px-4 py-3">
                                {navLinks.map((link) => (
                                    <a
                                        key={link.href}
                                        href={link.href}
                                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-900/[0.04] dark:text-[#cfd3da] dark:hover:bg-white/[0.05]"
                                    >
                                        {link.live && <Radio className="h-3.5 w-3.5 text-emerald-500" />}
                                        <span>{link.label}</span>
                                    </a>
                                ))}
                                <a
                                    href="https://github.com/cosin2077/opendive"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-1 inline-flex items-center gap-2 rounded-md bg-slate-900 px-3 py-2 text-sm text-white dark:border dark:border-white/10 dark:bg-white/[0.05]"
                                >
                                    <Github className="h-4 w-4" /> GitHub
                                </a>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </header>

            {/* Linear-style Command Palette Search Modal */}
            <AnimatePresence>
                {searchOpen && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.14 }}
                        className="fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/35 px-4 pt-[12vh] backdrop-blur-sm dark:bg-black/70"
                        onClick={() => setSearchOpen(false)}
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.96, y: -8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96, y: -8 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-900/12 bg-white shadow-2xl dark:border-white/15 dark:bg-[#101115]"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center gap-3 border-b border-slate-900/[0.08] px-4 py-3 dark:border-white/[0.08]">
                                <Search className="h-4 w-4 text-slate-400 dark:text-[#8a8f98]" />
                                <input
                                    type="text"
                                    autoFocus
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder={
                                        isZh
                                            ? "搜索 Live Studio、Duplex 1、MCP、架构、评测..."
                                            : "Search Live Studio, Duplex 1, MCP, architecture, benchmarks..."
                                    }
                                    className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none dark:text-white dark:placeholder-[#5f6570]"
                                />
                                <button
                                    type="button"
                                    onClick={() => setSearchOpen(false)}
                                    className="rounded border border-slate-900/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 hover:text-slate-900 dark:border-white/10 dark:text-[#7b818c] dark:hover:text-white"
                                >
                                    ESC
                                </button>
                            </div>

                            <div className="max-h-[55vh] overflow-y-auto p-2">
                                {filteredResults.length === 0 ? (
                                    <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-[#6b717c]">
                                        {isZh ? "未找到匹配文档" : "No matching documentation found."}
                                    </div>
                                ) : (
                                    filteredResults.map((item, idx) => (
                                        <a
                                            key={item.slug}
                                            href={item.href}
                                            onMouseEnter={() => setActiveIdx(idx)}
                                            className={`flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5 transition ${
                                                idx === activeIdx
                                                    ? "bg-indigo-500/10 text-slate-950 dark:bg-[#5e6ad2]/20 dark:text-white"
                                                    : "text-slate-700 hover:bg-slate-900/[0.03] dark:text-[#cfd3da] dark:hover:bg-white/[0.04]"
                                            }`}
                                        >
                                            <div className="flex items-start gap-3">
                                                {item.slug === "studio" ? (
                                                    <Radio className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                                                ) : (
                                                    <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-[#818cf8]" />
                                                )}
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[13.5px] font-medium text-slate-900 dark:text-white">
                                                            {item.title}
                                                        </span>
                                                        <span className="rounded bg-slate-900/[0.05] px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-white/[0.06] dark:text-[#8a8f98]">
                                                            {item.section}
                                                        </span>
                                                    </div>
                                                    <p className="mt-0.5 line-clamp-1 text-[12px] text-slate-500 dark:text-[#8a8f98]">
                                                        {item.description}
                                                    </p>
                                                </div>
                                            </div>
                                            <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#6b717c]" />
                                        </a>
                                    ))
                                )}
                            </div>

                            <div className="flex items-center justify-between border-t border-slate-900/[0.07] bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.015] dark:text-[#6b717c]">
                                <span className="inline-flex items-center gap-1.5">
                                    <FileCode2 className="h-3.5 w-3.5 text-sky-600 dark:text-[#38bdf8]" />
                                    <a href="/llms.txt" className="font-mono hover:text-slate-900 dark:hover:text-white">
                                        /llms.txt
                                    </a>
                                    <span>· Agent-First onboarding</span>
                                </span>
                                <span className="font-mono">↑↓ navigate · ↵ open</span>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
}

// After pnpm website:build run node website/scripts/test-studio.mjs.
// Uses the compiled Studio with a local Gemini protocol fixture. No key or external services.
import { chromium } from "playwright-core";
import { existsSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, chromiumSandbox: true });
try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => {
        errors.push(e.message);
        console.log(e.message.slice(0, 200));
    });
    page.setDefaultTimeout(18000);
    await ctx.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.host === "generativelanguage.googleapis.com") {
            if (route.request().method() === "OPTIONS")
                return route.fulfill({
                    status: 200,
                    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
                });
            const req = route.request().postDataJSON();
            if (req.tools)
                assert.deepEqual(
                    req.tools.map((t) => t.name),
                    ["click_at", "type_text", "drag", "scroll"],
                );
            return route.fulfill({
                json: { id: "demo", auth_token: "fixture" },
                headers: { "access-control-allow-origin": "*" },
            });
        }
        if (url.host !== "od.localhost") return route.abort();
        let file = resolve(dist, "." + url.pathname);
        if (!file.startsWith(resolve(dist) + sep)) return route.abort();
        if (!existsSync(file)) {
            errors.push(url.pathname);
            return route.abort();
        }
        if (statSync(file).isDirectory()) file += "/index.html";
        return route.fulfill({ path: file });
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    async function click(name) {
        await btn(name).click();
    }
    async function verifyFrame() {
        await page.waitForFunction(() => {
            const c = document.querySelector("canvas.hidden");
            return c
                .getContext("2d")
                .getImageData(0, 0, c.width, c.height)
                .data.some((v) => v > 0);
        });
    }
    await page.goto("http://od.localhost/zh/studio/");

    let socket,
        frames = 0,
        count = 0;
    const calls = new Map();
    await page.routeWebSocket(/generativelanguage/, (ws) => {
        socket = ws;
        ws.onMessage((data) => {
            const event = JSON.parse(data);
            if (event.event_type === "interaction.connect")
                ws.send(JSON.stringify({ event_type: "interaction.connected" }));
            if (event.event_type === "input.video.append") frames++;
            if (event.event_type === "function_result") calls.get(event.call_id)?.(event.result);
        });
    });
    async function tool(name, args, shouldFail = false) {
        const call_id = "test" + ++count;
        const result = await new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error("no response " + name + JSON.stringify(args))), 14000);
            calls.set(call_id, (r) => {
                clearTimeout(t);
                resolve(r);
            });
            socket.send(JSON.stringify({ event_type: "function_call", name, arguments: args, call_id }));
        });

        if (shouldFail) assert(result.error);
        else assert(result.ok, JSON.stringify(result));
    }
    const tap = (label) => tool("click_at", { label });
    await click("酒店地图");
    await page.getByRole("button", { name: /设置（模型、音色、传输与 Key）/ }).click();
    await page
        .locator("select")
        .filter({ has: page.locator("option[value=ws]") })
        .selectOption("ws");
    await page.getByRole("button", { name: /设置（模型、音色、传输与 Key）/ }).click();
    await click("开始实时对话");
    await page.getByPlaceholder("AIzaSy...").fill("fixture");
    await page.getByPlaceholder("AIzaSy...").press("Enter");
    // Auto Cinema Theater Mode activates on connect: hides Navbar, collapses right sidebar, and maximizes stage (~1319px at 1440x940)
    await page.getByRole("button", { name: "退出大屏", exact: true }).waitFor();
    const stageWidth = await page.locator(".od-viewport").evaluate((e) => e.getBoundingClientRect().width);
    assert(stageWidth >= 1200, `Expected Cinema Theater stage >= 1200px at 1440x940, got ${stageWidth}`);
    // Open the floating chat drawer to verify live status & messages without shrinking stage
    await page.getByRole("button", { name: /对话记录/ }).click();
    await page.getByText(/已连通 Gemini Live 1.*酒店地图/).waitFor();
    const stageWidthWithDrawer = await page.locator(".od-viewport").evaluate((e) => e.getBoundingClientRect().width);
    assert.equal(Math.round(stageWidthWithDrawer), Math.round(stageWidth), "Overlay drawer must not shrink stage");
    await page.getByRole("button", { name: "关闭对话抽屉", exact: true }).click();
    await tap("价格");
    await tap("1500");
    await tap("4.5+");
    await tap("海景");
    await tap("地铁 5 分钟内");
    await tap("含早餐");
    await tap("高分");
    await page.getByText("2 家酒店", { exact: true }).waitFor();
    await tap("映湾酒店");
    await tap("收藏 映湾酒店");
    await page.getByText("收藏 1").waitFor();
    await tap("高层海景房 +180");
    await tool("type_text", { label: "入住备注", text: "尽量安排高层" });
    await tap("确认行程单");
    await page.locator(".od-confirmed").filter({ hasText: "映湾酒店" }).filter({ hasText: "尽量安排高层" }).waitFor();
    await verifyFrame();
    await tap("关闭详情");
    await tap("清空筛选");
    await tool("scroll", { dy: 260 });
    await tool("drag", { x: 700, y: 800, toX: 620, toY: 740 });
    await verifyFrame();
    await tool("click_at", { x: 1200, y: 500 }, true);
    await tool("click_at", { label: "退出大屏" }, true);
    await click("海报编辑器");
    await page.getByRole("button", { name: /对话记录/ }).click();
    await page.getByText(/已连通 Gemini Live 1.*海报编辑器/).waitFor();
    await page.getByRole("button", { name: "关闭对话抽屉", exact: true }).click();
    await page.waitForTimeout(400);
    await tap("公路");
    await tap("标签");
    await tool("type_text", { label: "文字", text: "AUTUMN · 2026" });
    await tap("橙色");
    await tap("标题");
    await tool("type_text", { label: "文字", text: "山野公路" });
    await tap("水平居中");
    await tap("副标题");
    await tool("type_text", { label: "文字", text: "穿越阿尔卑斯黄金线" });
    await tap("水平居中");
    await tap("按钮");
    await tap("深蓝");
    await tap("水平居中");
    await tap("预览");
    await tap("导出成品");
    await page.locator(".od-exported").waitFor();
    await verifyFrame();
    assert.equal(await page.locator(".od-title span").textContent(), "山野公路");
    assert.equal(await page.locator(".od-button").evaluate((e) => e.style.background), "rgb(35, 52, 152)");
    await tap("返回编辑");
    await tool("drag", { x: 480, y: 849, toX: 520, toY: 810 });
    const movedLeft = await page.locator(".od-button").evaluate((e) => e.style.left);
    await tap("撤销");
    assert.notEqual(await page.locator(".od-button").evaluate((e) => e.style.left), movedLeft);
    console.log("frames", frames);
    assert(frames >= 2);
    await page.setViewportSize({ width: 390, height: 660 });
    await page.getByRole("button", { name: "示例指令", exact: true }).scrollIntoViewIfNeeded();
    await tap("标题");
    await tap("橙色");
    assert.equal(await page.locator(".od-title").evaluate((e) => e.style.color), "rgb(255, 189, 80)");
    await click("结束对话");
    await click("重置示例");
    await page.locator(".od-title span").filter({ hasText: "Wild Alps" }).waitFor();
    // Verify Keyless Demo Mode runs full real-DOM hotel & poster flows with ZERO API key
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => localStorage.removeItem("opendive-gemini-api-key"));
    await page.reload({ waitUntil: "networkidle" });
    await click("酒店地图");
    await click("Demo 演示");
    await page.getByRole("button", { name: "再看一遍", exact: true }).waitFor({ timeout: 25000 });
    await page.locator(".od-confirmed").filter({ hasText: "映湾酒店" }).filter({ hasText: "尽量安排高层" }).waitFor();
    await page.getByText("收藏 1").waitFor();
    await click("看海报编辑器演示");
    await page.getByRole("button", { name: "再看一遍", exact: true }).waitFor({ timeout: 25000 });
    await page.locator(".od-exported").waitFor();
    assert.equal(await page.locator(".od-title span").textContent(), "山野公路");
    assert.equal(await page.locator(".od-button").evaluate((e) => e.style.background), "rgb(35, 52, 152)");
    await click("退出大屏");
    await click("画板");
    assert.equal(await page.locator(".od-page-root").count(), 0);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("http://od.localhost/studio/");
    await click("Hotel map");
    await click("Sea view");
    await page.getByText("5 stays").waitFor();
    await click("Poster editor");
    await click("Button");
    await click("Blue");
    assert.equal(await page.locator(".od-button").evaluate((e) => e.style.background), "rgb(22, 89, 229)");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
} finally {
    await browser.close();
}

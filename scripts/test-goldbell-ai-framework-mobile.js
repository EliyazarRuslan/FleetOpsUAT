const { chromium } = require("playwright");
const path = require("path");

async function main() {
  const filePath = path.resolve(__dirname, "../public/goldbell-ai-framework-mobile.html");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true
  });

  await page.goto(`file://${filePath}`, { waitUntil: "domcontentloaded" });

  const title = await page.locator("h1").textContent();
  if (!title || !title.includes("AI Mastery")) {
    throw new Error("Mobile page title is missing.");
  }

  await page.getByRole("link", { name: "Tools" }).click();
  const toolsText = await page.locator("#tools").textContent();
  if (!toolsText || !toolsText.includes("ChatGPT") || !toolsText.includes("Claude") || !toolsText.includes("Gemini")) {
    throw new Error("Mobile tools section should compare ChatGPT, Claude, and Gemini.");
  }

  await page.getByRole("link", { name: "Daily Life" }).click();
  const dailyText = await page.locator("#daily-life").textContent();
  if (!dailyText || !dailyText.includes("Cooking") || !dailyText.includes("MRT") || !dailyText.includes("Verify live timing")) {
    throw new Error("Mobile Daily Life use cases should include cooking and MRT live timing guidance.");
  }

  await page.getByRole("link", { name: "Excel" }).click();
  const excelText = await page.locator("#excel").textContent();
  if (!excelText || !excelText.includes("Excel Analysis") || !excelText.includes("Dashboard")) {
    throw new Error("Mobile Excel use cases should include Excel Analysis and Dashboard.");
  }

  await page.locator("#mContext").fill("I need to create a report from Excel downtime data.");
  await page.locator("#mRole").fill("business analyst");
  await page.locator("#mInstruction").fill("summarise trends and recommend dashboard charts");
  await page.locator("#mTarget").fill("short management report");
  await page.getByRole("button", { name: "Build Prompt" }).click();
  const prompt = await page.locator("#mPromptOutput").textContent();
  if (!prompt || !prompt.includes("Context: I need") || !prompt.includes("Role: Act as a business analyst")) {
    throw new Error("Mobile CRIT builder did not generate expected prompt.");
  }

  await page.getByLabel("Remove sensitive data").check();
  await page.getByLabel("Verify AI answer").check();
  await page.getByLabel("Use approved tools").check();
  const safetyScore = await page.locator("#safetyScore").textContent();
  if (!safetyScore || !safetyScore.includes("3 / 3")) {
    throw new Error("Mobile safety checklist should score 3 / 3.");
  }

  const supportText = await page.locator("body").textContent();
  if (!supportText || !supportText.includes("ITSupport@goldbell.com.sg")) {
    throw new Error("Mobile IT support contact is missing.");
  }

  const noJsContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    javaScriptEnabled: false
  });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto(`file://${filePath}`, { waitUntil: "domcontentloaded" });
  await noJsPage.getByRole("link", { name: "Excel" }).click();
  if (!noJsPage.url().includes("#excel")) {
    throw new Error("Mobile use-case navigation should work without JavaScript.");
  }
  await noJsPage.getByRole("link", { name: "Safety" }).click();
  if (!noJsPage.url().includes("#safety")) {
    throw new Error("Mobile bottom navigation should work without JavaScript.");
  }
  await noJsContext.close();

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

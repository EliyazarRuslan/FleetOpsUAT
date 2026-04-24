const { chromium } = require("playwright");
const path = require("path");

async function main() {
  const filePath = path.resolve(__dirname, "../public/goldbell-ai-framework.html");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

  await page.goto(`file://${filePath}`, { waitUntil: "domcontentloaded" });

  await page.getByRole("button", { name: "Mid Management" }).click();
  const recommendation = await page.locator("#roleRecommendation").textContent();
  if (!recommendation || !recommendation.includes("ChatGPT") || !recommendation.includes("Claude")) {
    throw new Error("Mid Management recommendation should include ChatGPT and Claude.");
  }

  await page.locator("#promptContext").fill("A customer is asking why vehicle repair is delayed.");
  await page.locator("#promptRole").fill("customer service advisor");
  await page.locator("#promptInstruction").fill("draft a short customer update");
  await page.locator("#promptTarget").fill("WhatsApp message, professional and reassuring");
  await page.getByRole("button", { name: "Generate Prompt" }).click();
  const promptOutput = await page.locator("#promptOutput").textContent();
  if (!promptOutput || !promptOutput.includes("Context: A customer") || !promptOutput.includes("Role: Act as a customer service advisor")) {
    throw new Error("CRIT prompt builder did not generate the expected prompt.");
  }

  await page.getByRole("button", { name: "Daily Life" }).click();
  const useCasePanel = await page.locator("#useCaseExplorer").textContent();
  if (!useCasePanel || !useCasePanel.includes("Cooking Recipe") || !useCasePanel.includes("MRT") || !useCasePanel.includes("Verify live timing")) {
    throw new Error("Daily Life use cases should include recipe, transport, and live timing guidance.");
  }

  await page.getByRole("button", { name: "Excel & Reports" }).click();
  const excelPanel = await page.locator("#useCaseExplorer").textContent();
  if (!excelPanel || !excelPanel.includes("Excel Analysis") || !excelPanel.includes("data driven report") || !excelPanel.includes("dashboard")) {
    throw new Error("Excel & Reports use cases should include analysis, data driven reports, and dashboards.");
  }

  await page.locator("label[for='quiz1b']").click();
  await page.locator("label[for='quiz2b']").click();
  await page.locator("label[for='quiz3b']").click();
  await page.getByRole("button", { name: "Check Answers" }).click();
  const quizResult = await page.locator("#quizResult").textContent();
  if (!quizResult || !quizResult.includes("3 / 3")) {
    throw new Error("Risk quiz should score 3 / 3 for the correct answers.");
  }

  const supportText = await page.locator("body").textContent();
  if (!supportText || !supportText.includes("ITSupport@goldbell.com.sg")) {
    throw new Error("IT support contact is missing.");
  }

  await browser.close();
}

main().catch(async (error) => {
  console.error(error);
  process.exit(1);
});

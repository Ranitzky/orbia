import assert from "node:assert/strict";
import { test } from "node:test";
import { context, pageFor } from "./fixture.ts";

test("URL templates persist and take input directly on the dashboard", async () => {
  const page = await pageFor({}, "en");
  const editor = page.locator("#editor-dialog");
  for (const [name, code, template] of [
    ["Jira", "AB-", "https://jira.example.test/browse/AB-%s"],
    ["npm packages", "NPM", "https://www.npmjs.com/search?q=%s"],
    ["GitHub repositories", "GITHUB", "https://github.com/search?type=repositories&q=%s"],
  ]) {
    await page.keyboard.press("+");
    await editor.getByLabel("Name", { exact: true }).fill(name);
    await editor.getByLabel("Code", { exact: true }).fill(code);
    const url = editor.getByLabel("Destination URL");
    const save = editor.getByRole("button", { name: "Save", exact: true });
    if (code === "AB-") {
      await url.fill("https://jira.example.test/browse/%s?q=%s");
      await save.click();
      await editor.getByText("Use an HTTP(S) URL with %s once after the host.").waitFor();
    }
    await url.fill(template);
    await save.click();
    await editor.waitFor({ state: "hidden" });
  }
  await page.reload();
  await page.getByRole("button", { name: "AB- Jira" }).waitFor();

  const form = page.locator("#quick-query-form");
  const query = form.getByRole("textbox");
  await context.route("https://jira.example.test/**", route => route.fulfill({ body: "Jira ticket" }));
  await page.evaluate(() => {
    document.addEventListener("focusin", () => {
      sessionStorage.setItem("lastFocusedElement", document.activeElement?.id ?? "");
    });
  });
  await page.keyboard.type("ab-324");
  assert.equal(await query.inputValue(), "324");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await query.press("Enter");
  await page.waitForURL("https://jira.example.test/browse/AB-324");
  await page.goBack({ waitUntil: "commit" });
  await page.getByRole("button", { name: "AB- Jira" }).waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("lastFocusedElement")), "main");
  assert.equal(await page.locator(".quicklink:focus, #quick-query:focus").count(), 0);

  // A longer provider code can start with the existing fixed GIT code.
  await page.keyboard.type("git");
  assert.equal(await form.isVisible(), false);
  await page.keyboard.type("hub orbia");
  assert.equal(await query.inputValue(), "orbia");
  await page.keyboard.press("Escape");
  await form.waitFor({ state: "hidden" });

  await page.keyboard.type("np");
  assert.equal(await form.isVisible(), false);
  await page.keyboard.press("m");
  assert.equal(await query.evaluate(input => document.activeElement === input), true);
  await page.keyboard.type("react");
  assert.equal(await query.inputValue(), "react");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "NPM npm packages" }).click();
  assert.equal(await query.inputValue(), "");
  await form.getByRole("button", { name: "Cancel" }).click();
  await form.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "NPM npm packages" }).click();
  await query.fill("@scope/pkg & Grüße #tag");

  await context.route("https://www.npmjs.com/**", route => route.fulfill({ body: "npm results" }));
  await form.getByRole("button", { name: "Open", exact: true }).click();
  await page.waitForURL("https://www.npmjs.com/search?q=%40scope%2Fpkg%20%26%20Gr%C3%BC%C3%9Fe%20%23tag");
});

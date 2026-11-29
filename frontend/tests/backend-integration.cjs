const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { mkdtempSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CARDEX_CHROMIUM ||
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
  });
  try {
    const evidence = mkdtempSync(path.join(tmpdir(), "moment-integration-"));
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(process.env.CARDEX_TEST_URL || "http://127.0.0.1:8765");
    let releasePolicies;
    const policyGate = new Promise(resolve => { releasePolicies = resolve; });
    await page.route('**/api/auth/consent-policies', async route => {
      await policyGate;
      await route.continue();
    }, {times:1});
    await page.locator("#account-toggle").click();
    assert.equal(await page.locator('[name=loginId]').isDisabled(),true);
    releasePolicies();
    await page.locator("[name=email]").waitFor();
    const suffix = Date.now();
    await page.locator("[name=loginId]").fill("test" + suffix);
    await page
      .locator("[name=password]")
      .fill("Integration-test-password-123!");
    await page.locator("[name=email]").fill(`test${suffix}@example.com`);
    for (const checkbox of await page
      .locator("#account-form input[type=checkbox]")
      .all())
      await checkbox.check();
    await page.locator("#account-form button").click();
    try { await page.locator("#diary-text").waitFor(); }
    catch (error) {
      console.error('Auth screen:', await page.locator('#account-form [role=alert]').textContent().catch(() => 'none'));
      console.error('Runtime errors:', errors);
      console.error('Form validity:', await page.locator('#account-form').evaluate(form => ({
        valid:form.checkValidity(), fields:[...form.elements].map(el => ({name:el.name,type:el.type,valid:el.checkValidity(),message:el.validationMessage,checked:el.checked})),
      })));
      throw error;
    }
    await page.locator("#diary-text").fill("친구와 즐겁게 산책했다.");
    await page.locator("[data-action=save]").first().click();
    if (await page.locator("#confirm-dialog[open]").isVisible())
      await page.locator("[data-confirm=accept]").click();
    await page.waitForFunction(
      () =>
        window.DiaryReview?.getState().sessions[0]?.analysis.status === "valid",
    );
    const saved = await page.evaluate(
      () => window.DiaryReview.getState().sessions[0],
    );
    const collection = await page.evaluate(() => MomentBackend.fetchCollectedCards());
    assert(collection.cards.some(card => card.card_key === saved.analysis.card_key && card.record_ids.includes(saved.id)));
    assert.equal(saved.analysis.card_policy_version, "card-stage-strict-gt-v1");

    const manifestResponse = await page.request.get(new URL("/assets/cards/manifest.json", page.url()).href);
    assert.equal(manifestResponse.ok(), true);
    const manifest = await manifestResponse.json();
    const artwork = manifest.cards.find(card => card.card_key === saved.analysis.card_key);
    assert.equal(artwork?.kind, "full_card");
    const cardImage = page.locator(".flip-front .art-card image[data-card-key]");
    assert.equal(await cardImage.getAttribute("data-card-key"), artwork.card_key);
    assert.equal(await cardImage.getAttribute("href"), artwork.src);
    const artworkResponse = await page.request.get(new URL(artwork.src, page.url()).href);
    assert.equal(artworkResponse.ok(), true);
    assert.match(artworkResponse.headers()["content-type"], /^image\/png/);

    await page.locator("#celebrate-dialog[open] .celebrate-close").click({ timeout: 10000 });
    await page.screenshot({ path: path.join(evidence, "analyzed-card.png") });
    await page.locator("[popovertarget=card-more]").click();
    const downloading = page.waitForEvent("download");
    await page.locator("[data-action=download]").click();
    const exported = readFileSync(await (await downloading).path());
    assert.equal(exported.readUInt32BE(16), 1080);
    assert.equal(exported.readUInt32BE(20), 1512);
    const maxPixelDifference = await page.evaluate(async ({ src, encoded }) => {
      const [source, result] = await Promise.all(
        [src, "data:image/png;base64," + encoded].map(async url =>
          createImageBitmap(await (await fetch(url)).blob()),
        ),
      );
      const canvas = document.createElement("canvas");
      canvas.width = result.width;
      canvas.height = result.height;
      const ctx = canvas.getContext("2d");
      const getPixel = x => ctx.getImageData(x, 756, 1, 1).data;
      const xs = [320, 540, 760];
      const fit = Math.min(canvas.width / source.width, canvas.height / source.height);
      const width = source.width * fit, height = source.height * fit;
      ctx.drawImage(source, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      const expected = xs.map(getPixel);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(result, 0, 0);
      return Math.max(...xs.flatMap((x, index) =>
        Array.from(getPixel(x), (channel, i) => Math.abs(channel - expected[index][i])),
      ));
    }, { src: artwork.src, encoded: exported.toString("base64") });
    assert(maxPixelDifference < 24, "export retains the provided card artwork");
    await page.locator("[data-action=share]").click();
    assert.equal(await page.locator(".share-art image[data-card-key]").getAttribute("href"), artwork.src);
    await page.locator("[data-action=share-close]").click();
    await page.locator(".card-info-actions [data-action=card-catalog]").click();
    const catalogImage = page.locator(`.slot img[data-card-key="${artwork.card_key}"]`);
    assert.equal(await catalogImage.getAttribute("src"), artwork.src);
    console.log("PASS: analyzed card key resolves to the provided PNG in the card, catalog, share preview, and export");

    await page.reload();
    await page.waitForFunction(
      () =>
        window.DiaryReview?.isReady() &&
        window.DiaryReview.getState().sessions.length === 1,
    );
    const restored = await page.evaluate(
      () => window.DiaryReview.getState().sessions[0],
    );
    assert.equal(restored.id, saved.id);
    assert.equal(restored.analysis.card_key, saved.analysis.card_key);
    await page.route(
      "**/api/analyze",
      (route) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            code: "MODEL_NOT_READY",
            detail: "모델 준비 중",
          }),
        }),
      { times: 1 },
    );
    await page.locator("#diary-text").fill("두 번째 기록 내용입니다.");
    await page.locator("[data-action=save]").first().click();
    if (await page.locator("#confirm-dialog[open]").isVisible())
      await page.locator("[data-confirm=accept]").click();
    await page.waitForFunction(() => {
      const record = window.DiaryReview.getState().sessions[0];
      return record.version === 2 && record.analysis.status === "pending";
    });
    await page.locator("[data-action=retry-analysis]").click();
    await page.waitForFunction(
      () =>
        window.DiaryReview.getState().sessions[0].analysis.status === "valid",
    );
    assert.equal(
      await page.evaluate(
        () => window.DiaryReview.getState().sessions[0].version,
      ),
      2,
    );
    await page.locator("[data-action=write]").first().click();
    await page
      .locator("#diary-text")
      .fill("저장에 실패해도 남아 있어야 합니다.");
    await page.route(
      "**/api/records/*",
      (route) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "저장 실패 테스트" }),
        }),
      { times: 1 },
    );
    await page.locator("[data-action=save]").first().click();
    if (await page.locator("#confirm-dialog[open]").isVisible())
      await page.locator("[data-confirm=accept]").click();
    await page.waitForFunction(() => window.DiaryReview.getState().error);
    assert.equal(
      await page.locator("#diary-text").inputValue(),
      "저장에 실패해도 남아 있어야 합니다.",
    );
    assert.equal(
      await page.evaluate(
        () => window.DiaryReview.getState().sessions[0].version,
      ),
      2,
    );
    await page.locator("[data-action=save]").first().click();
    if (await page.locator("#confirm-dialog[open]").isVisible())
      await page.locator("[data-confirm=accept]").click();
    await page.waitForFunction(
      () => window.DiaryReview.getState().sessions[0].version === 3,
    );
    await page.waitForFunction(
      () =>
        window.DiaryReview.getState().sessions[0].analysis.status === "valid",
    );
    await page.locator("[data-action=write]").first().click();
    await page.screenshot({ path: path.join(evidence, "desktop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#diary-text').fill('로그아웃 전에 보관한 초안입니다.');
    await page.locator("[data-action=settings]").click();
    await page.locator("[data-action=account-logout]").click();
    await page.locator("#account-form").waitFor();
    await page.locator("[name=loginId]").fill("test" + suffix);
    await page
      .locator("[name=password]")
      .fill("Integration-test-password-123!");
    await page.locator("#account-form button").click();
    await page.waitForFunction(
      () => window.DiaryReview?.getState().sessions.length === 1,
    );
    const relogged = await page.evaluate(
      () => window.DiaryReview.getState().sessions[0],
    );
    assert.equal(relogged.id, saved.id);
    assert.equal(await page.locator('#diary-text').inputValue(), '로그아웃 전에 보관한 초안입니다.');
    if (process.env.MOMENT_TEST_REAL_MODEL === "1") {
      assert.match(relogged.analysis.model_version, /^ensemble-seed42-/);
      const longResult = await page.evaluate(async (id) => {
        const current = (
          await MomentBackend.fetchAccountRecords()
        ).records.find((record) => record.id === id);
        const updated = await MomentBackend.updateAccountRecord(id, {
          text: "기록하는 문장입니다. ".repeat(500),
          recordDate: current.recordDate,
          expectedVersion: current.version,
        });
        const result = await MomentBackend.requestRecordAnalysis({
          recordId: id,
          version: updated.version,
          requestId: crypto.randomUUID(),
          text: updated.text,
        });
        const restored = (
          await MomentBackend.fetchAccountRecords()
        ).records.find((record) => record.id === id);
        return { result, restored };
      }, saved.id);
      assert.equal(longResult.result.errorCode, "INPUT_TRUNCATED");
      assert.equal(longResult.restored.analysis.status, "error");
      assert.equal(
        longResult.restored.text.length,
        "기록하는 문장입니다. ".repeat(500).length,
      );
      console.log(
        "PASS: real ensemble model version, long-input rejection and original-text persistence",
      );
    }
    await page.screenshot({ path: path.join(evidence, "mobile.png") });
    await page.evaluate(async () => {
      const legacy = DiaryStorage.create(indexedDB);
      await legacy.load();
      await legacy.save({
        text:'', date:new Date().toLocaleDateString('en-CA'), policy:'single',
        currentEntryId:null, savedText:null,
        sessions:[{
          id:'legacy-integration-record', text:'이전 브라우저에 남긴 기록입니다.', recordDate:'2026-11-28',
          version:4, favorite:true, createdAt:'2026-11-28T10:00:00Z',updatedAt:'2026-11-28T10:00:00Z',
        }],
      });
    });
    await page.locator('[data-action=settings]').click();
    await page.locator('[data-action=account-import]').click();
    await page.locator('[data-confirm=accept]').click();
    await page.waitForFunction(() => window.DiaryReview.getState().sessions.length === 2);
    await page.locator('[data-action=write]').first().click();
    await page.locator('[data-action=archive-records]').first().click();
    await page.locator('[data-open="legacy-integration-record"]').first().click();
    await page.locator('[popovertarget=card-more]').click();
    await page.locator('[data-action=delete-example]').click();
    await page.locator('[data-confirm=accept]').click();
    await page.waitForFunction(() => window.DiaryReview.getState().sessions.length === 1);
    await page.locator('[data-toast-undo]').click();
    await page.waitForFunction(() => window.DiaryReview.getState().sessions.length === 2);
    const recovered = await page.evaluate(() => window.DiaryReview.getState().sessions.find(record => record.id === 'legacy-integration-record'));
    assert.equal(recovered.version,4);
    assert.equal(recovered.favorite,true);
    console.log('PASS: legacy IndexedDB import, deletion and server-backed undo');
    console.log("Screenshots: " + evidence);

    assert.deepEqual(errors, []);
    console.log(
      "PASS: registration, consent, save, analysis, model-unavailable retry, failed-save preservation, refresh, logout/login, mobile layout, no runtime errors",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

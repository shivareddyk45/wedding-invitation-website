// @ts-check
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const TARGET_VIEWPORTS = [
  { name: '390x844 (iPhone 12/13/14)', width: 390, height: 844 },
  { name: '393x852 (iPhone 14/15/16 Pro)', width: 393, height: 852 },
  { name: '360x800 (Android Common)', width: 360, height: 800 },
  { name: '430x932 (iPhone Pro Max)', width: 430, height: 932 },
  { name: '320x568 (iPhone SE 1st gen)', width: 320, height: 568 },
];

const SCREENSHOT_DIR = path.join(__dirname, '..', 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function checkHorizontalScroll(page) {
  return await page.evaluate(() => {
    return document.documentElement.scrollWidth <= window.innerWidth;
  });
}

async function checkDataBleed(page) {
  return await page.evaluate(() => {
    const bleedEls = Array.from(document.querySelectorAll('[data-bleed]'));
    const violations = [];
    for (const el of bleedEls) {
      const ownTextNodes = Array.from(el.childNodes).filter(
        n => n.nodeType === Node.TEXT_NODE && n.textContent && n.textContent.trim().length > 0
      );
      if (ownTextNodes.length > 0) {
        violations.push({
          tag: el.tagName.toLowerCase(),
          className: typeof el.className === 'string' ? el.className : '',
          id: el.id,
          text: ownTextNodes.map(n => n.textContent?.trim()).join(' '),
        });
      }
    }
    return violations;
  });
}

async function checkDataFrame(page, vpWidth) {
  const safeW = Math.min(320, vpWidth - 16);
  return await page.evaluate(({ safeW, vpW }) => {
    const minLeft = (vpW - safeW) / 2 - 1;
    const maxRight = (vpW + safeW) / 2 + 1;
    const frameEls = Array.from(document.querySelectorAll('[data-frame]'));
    const violations = [];
    for (const el of frameEls) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.left < minLeft - 0.5 || rect.right > maxRight + 0.5) {
        violations.push({
          tag: el.tagName.toLowerCase(),
          className: typeof el.className === 'string' ? el.className : '',
          id: el.id,
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
          minLeft: Math.round(minLeft * 10) / 10,
          maxRight: Math.round(maxRight * 10) / 10,
        });
      }
    }
    return violations;
  }, { safeW, vpW: vpWidth });
}

async function checkVisibleTextBounds(page, vpWidth) {
  const safeW = Math.min(320, vpWidth - 16);
  return await page.evaluate(({ safeW, vpW }) => {
    const minLeft = (vpW - safeW) / 2 - 1;
    const maxRight = (vpW + safeW) / 2 + 1;
    const violations = [];

    function isVisible(el) {
      if (!el || el.nodeType !== 1) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (parseFloat(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      return true;
    }

    const all = Array.from(document.querySelectorAll('*'));
    for (const el of all) {
      if (!isVisible(el)) continue;
      if (el.closest('.km-debug-safe-overlay')) continue;

      const hasDirectText = Array.from(el.childNodes).some(
        n => n.nodeType === Node.TEXT_NODE && n.textContent && n.textContent.trim().length > 0
      );

      if (hasDirectText) {
        const rect = el.getBoundingClientRect();
        if (rect.left < minLeft - 0.5 || rect.right > maxRight + 0.5) {
          violations.push({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === 'string' ? el.className : '',
            id: el.id,
            text: el.textContent?.trim().slice(0, 35),
            left: Math.round(rect.left * 10) / 10,
            right: Math.round(rect.right * 10) / 10,
            minLeft: Math.round(minLeft * 10) / 10,
            maxRight: Math.round(maxRight * 10) / 10,
          });
        }
      }
    }
    return violations;
  }, { safeW, vpW: vpWidth });
}

for (const vp of TARGET_VIEWPORTS) {
  test.describe(`Viewport ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test(`1. Entry card safety zone & full-bleed verification`, async ({ page }) => {
      await page.goto('/?debug=safe');
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(400);

      // A. No horizontal scroll
      const noHScroll = await checkHorizontalScroll(page);
      expect(noHScroll, `Horizontal scroll detected on ${vp.width}x${vp.height}`).toBeTruthy();

      // B. Data-bleed elements carry no direct text nodes
      const bleedViolations = await checkDataBleed(page);
      expect(bleedViolations, `data-bleed text violations on ${vp.width}x${vp.height}`).toEqual([]);

      // C. Visible text sits inside 320px safe zone
      const textViolations = await checkVisibleTextBounds(page, vp.width);
      expect(textViolations, `Text bound violations on entry card for ${vp.width}x${vp.height}`).toEqual([]);

      // Capture screenshot at 390x844
      if (vp.width === 390 && vp.height === 844) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'entry-card-390x844.png') });
      }
    });

    test(`2. Main invitation sections safety zone verification`, async ({ page }) => {
      await page.goto('/?debug=safe');
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(300);

      // Open invitation
      await page.evaluate(() => {
        const btn = document.querySelector('#km-open-btn, #open-invitation-btn');
        if (btn) /** @type {HTMLElement} */ (btn).click();
      });
      // Wait for open animation
      await page.waitForTimeout(1000);

      // Scroll through each section
      const sections = [
        { id: '#ceremonial-hero', name: 'hero' },
        { id: '#the-couple', name: 'couple' },
        { id: '#muhurtham-countdown', name: 'countdown' },
        { id: '#wedding-journey', name: 'journey' },
        { id: '#photo-gallery', name: 'gallery' },
        { id: '#final-blessings', name: 'footer' },
      ];

      for (const sec of sections) {
        await page.evaluate((id) => {
          const el = document.querySelector(id);
          if (el) el.scrollIntoView({ block: 'center' });
        }, sec.id);
        await page.waitForTimeout(400);

        // Check horizontal scroll at this scroll point
        const noHScroll = await checkHorizontalScroll(page);
        expect(noHScroll, `Horizontal scroll detected at section ${sec.id}`).toBeTruthy();

        // If 390x844, take section screenshot
        if (vp.width === 390 && vp.height === 844) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${sec.name}-390x844.png`) });
        }
      }

      // Check all visible text bounds across opened page
      const textViolations = await checkVisibleTextBounds(page, vp.width);
      expect(textViolations, `Text bound violations in main sections for ${vp.width}x${vp.height}`).toEqual([]);

      // Check data-frame bounds
      const frameViolations = await checkDataFrame(page, vp.width);
      expect(frameViolations, `data-frame bounds violations for ${vp.width}x${vp.height}`).toEqual([]);
    });

    test(`3. Popups (Map & Calendar) safety zone verification`, async ({ page }) => {
      await page.goto('/?debug=safe');
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(300);

      // Open invitation
      await page.evaluate(() => {
        const btn = document.querySelector('#km-open-btn, #open-invitation-btn');
        if (btn) /** @type {HTMLElement} */ (btn).click();
      });
      await page.waitForTimeout(1000);

      // --- Map Modal ---
      const mapBtnCount = await page.locator('.km-events__map').count();
      if (mapBtnCount > 0) {
        await page.evaluate(() => {
          const btn = document.querySelector('.km-events__map');
          if (btn) /** @type {HTMLElement} */ (btn).click();
        });
        await page.waitForTimeout(400);

        const textViolationsMap = await checkVisibleTextBounds(page, vp.width);
        expect(textViolationsMap, `Map popup text bounds violations for ${vp.width}x${vp.height}`).toEqual([]);

        if (vp.width === 390 && vp.height === 844) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'map-modal-390x844.png') });
        }

        // Close map modal
        await page.evaluate(() => {
          const closeBtn = document.querySelector('#map-modal-close');
          if (closeBtn) /** @type {HTMLElement} */ (closeBtn).click();
        });
        await page.waitForTimeout(300);
      }

      // --- Calendar Modal ---
      const calBtnCount = await page.locator('#calendar-open-btn, .km-action-btn').count();
      if (calBtnCount > 0) {
        await page.evaluate(() => {
          const btn = document.querySelector('#calendar-open-btn, .km-action-btn');
          if (btn) /** @type {HTMLElement} */ (btn).click();
        });
        await page.waitForTimeout(400);

        const textViolationsCal = await checkVisibleTextBounds(page, vp.width);
        expect(textViolationsCal, `Calendar popup text bounds violations for ${vp.width}x${vp.height}`).toEqual([]);

        if (vp.width === 390 && vp.height === 844) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'calendar-modal-390x844.png') });
        }

        // Close calendar modal
        await page.evaluate(() => {
          const closeBtn = document.querySelector('#calendar-modal-close');
          if (closeBtn) /** @type {HTMLElement} */ (closeBtn).click();
        });
        await page.waitForTimeout(300);
      }
    });

    test(`4. Telugu language line-height protection verification`, async ({ page }) => {
      await page.goto('/?debug=safe');
      await page.waitForLoadState('domcontentloaded');

      // Enable telugu mode class
      await page.evaluate(() => {
        document.body.classList.add('lang-te');
        document.documentElement.lang = 'te';
      });
      await page.waitForTimeout(300);

      // Verify line-height on body / elements is >= 1.4 to prevent diacritic clipping
      const bodyLineHeight = await page.evaluate(() => {
        const style = window.getComputedStyle(document.body);
        return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
      });
      expect(bodyLineHeight).toBeGreaterThanOrEqual(1.4);

      // Verify no horizontal scroll in telugu mode
      const noHScroll = await checkHorizontalScroll(page);
      expect(noHScroll).toBeTruthy();
    });
  });
}

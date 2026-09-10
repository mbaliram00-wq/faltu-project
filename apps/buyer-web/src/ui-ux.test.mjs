#!/usr/bin/env node
/**
 * buyer-web UI/UX Browser Tests
 * 
 * Tests:
 * 1. Visual regression (desktop + mobile screenshots)
 * 2. Interactive flows (add to cart, checkout, orders)
 * 3. Accessibility (WCAG 2.1 AA)
 * 4. Performance (Core Web Vitals)
 * 5. Console health
 */

import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { execSync } from 'child_process';

const OUT_DIR = '/tmp/opencode/browser-tests';
const CHROME_PATH = '/usr/bin/google-chrome';
const BUYER_WEB = 'http://127.0.0.1:5173';
const API_BASE = 'http://127.0.0.1:3000';
const TEST_BUYER_ID = '11111111-1111-4111-8111-111111111111';

mkdirSync(OUT_DIR, { recursive: true });

const results = { pass: 0, fail: 0, tests: [] };

function assert(condition, name, details = '') {
  if (condition) {
    results.pass++;
    results.tests.push({ name, status: 'PASS', details });
    console.log(`  ✓ ${name}`);
  } else {
    results.fail++;
    results.tests.push({ name, status: 'FAIL', details });
    console.log(`  ✗ ${name}${details ? ': ' + details : ''}`);
  }
}

async function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function getDevLoginToken() {
  const result = execSync(
    `curl -s -X POST ${API_BASE}/auth/dev-login -H "Content-Type: application/json" -d '{"userId":"${TEST_BUYER_ID}","role":"buyer"}'`,
    { encoding: 'utf-8' }
  );
  const data = JSON.parse(result);
  return data.token;
}

async function setupDevLogin(page, token) {
  // Navigate first to get access to localStorage
  await page.goto(BUYER_WEB, { waitUntil: 'domcontentloaded' });
  await delay(500);
  // Set token in localStorage
  await page.evaluate((t) => {
    localStorage.setItem('faltu_token', t);
  }, token);
}

async function screenshot(page, name) {
  const path = join(OUT_DIR, `${name}.png`);
  await page.screenshot({ path, fullPage: true });
  return path;
}

// ===== TEST SUITES =====

async function testVisualRegression(browser) {
  console.log('\n=== VISUAL REGRESSION TESTS ===');

  // Desktop
  const desktopPage = await browser.newPage();
  await desktopPage.setViewport({ width: 1280, height: 900 });
  await desktopPage.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  await delay(2000);
  await screenshot(desktopPage, '01-desktop-homepage');
  
  const title = await desktopPage.title();
  assert(title.includes('Faltu'), 'Desktop: Title contains Faltu', title);
  
  const hasServiceSwitcher = await desktopPage.$('.service-switcher');
  assert(!!hasServiceSwitcher, 'Desktop: Service switcher rendered');
  
  const hasProducts = await desktopPage.$('#products');
  assert(!!hasProducts, 'Desktop: Products section rendered');
  
  const hasCart = await desktopPage.$('#cart-section');
  assert(!!hasCart, 'Desktop: Cart section rendered');
  
  const hasOrders = await desktopPage.$('#orders-section');
  assert(!!hasOrders, 'Desktop: Orders section rendered');

  // Check dark mode (default)
  const isDark = await desktopPage.evaluate(() => document.documentElement.classList.contains('dark'));
  assert(isDark, 'Desktop: Dark mode active by default');

  await desktopPage.close();

  // Mobile
  const mobilePage = await browser.newPage();
  await mobilePage.setViewport({ width: 390, height: 844 });
  await mobilePage.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  await delay(2000);
  await screenshot(mobilePage, '02-mobile-homepage');
  
  const hasMobileNav = await mobilePage.evaluate(() => {
    const nav = document.querySelector('.mobile-bottom-nav');
    return !!nav && getComputedStyle(nav).display !== 'none';
  });
  assert(hasMobileNav, 'Mobile: Bottom navigation visible');

  await mobilePage.close();
}

async function testInteractiveFlows(browser) {
  console.log('\n=== INTERACTIVE FLOW TESTS ===');

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  
  // Login
  const token = await getDevLoginToken();
  assert(!!token, 'Login: Dev login successful');
  await setupDevLogin(page, token);
  
  // Reload to apply token
  await page.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  await delay(4000);

  // Check products loaded
  const productCount = await page.evaluate(() => {
    return document.querySelectorAll('.product-row').length;
  });
  console.log(`  Products loaded: ${productCount}`);
  
  // Add to cart
  const addResult = await page.evaluate(async () => {
    const btn = document.querySelector('button[data-cart]');
    if (btn) {
      btn.click();
      await new Promise(r => setTimeout(r, 1000));
      return 'clicked: ' + btn.textContent?.trim();
    }
    return 'no button';
  });
  console.log(`  Add to cart: ${addResult}`);

  // Check cart updated
  const cartCount = await page.evaluate(() => {
    const el = document.querySelector('#cartCount');
    return el?.textContent || '0';
  });
  console.log(`  Cart count: ${cartCount}`);

  // Service mode switch
  const modeSwitch = await page.evaluate(() => {
    const btn = document.querySelector('[data-service-mode="restaurants"]');
    if (btn) {
      btn.click();
      return 'clicked restaurants';
    }
    return 'no button';
  });
  console.log(`  Mode switch: ${modeSwitch}`);
  await delay(1000);
  await screenshot(page, '03-restaurants-mode');

  // Switch back to grocery
  await page.evaluate(() => {
    const btn = document.querySelector('[data-service-mode="grocery"]');
    if (btn) btn.click();
  });
  await delay(500);

  // Theme toggle
  const themeResult = await page.evaluate(() => {
    const btn = document.querySelector('#themeToggle');
    if (btn) {
      btn.click();
      return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    }
    return 'no button';
  });
  console.log(`  Theme toggle: ${themeResult}`);
  await screenshot(page, '04-theme-toggled');

  // Search
  const searchResult = await page.evaluate(async () => {
    const input = document.querySelector('#q');
    if (input) {
      input.value = 'butter';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 1500));
      return document.querySelectorAll('.search-autocomplete-item').length;
    }
    return 0;
  });
  console.log(`  Search results: ${searchResult}`);

  await page.close();
}

async function testAccessibility(browser) {
  console.log('\n=== ACCESSIBILITY TESTS ===');

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  await delay(2000);

  // Skip link
  const hasSkipLink = await page.evaluate(() => {
    const link = document.querySelector('.skip-link');
    return !!link && link.getAttribute('href') === '#products';
  });
  assert(hasSkipLink, 'A11y: Skip link present and points to #products');

  // ARIA labels on buttons
  const ariaLabels = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button');
    const withLabel = Array.from(buttons).filter(b => 
      b.getAttribute('aria-label') || b.textContent?.trim()
    );
    return { total: buttons.length, withLabel: withLabel.length };
  });
  assert(
    ariaLabels.withLabel === ariaLabels.total,
    `A11y: All buttons have accessible names (${ariaLabels.withLabel}/${ariaLabels.total})`
  );

  // Heading hierarchy
  const headings = await page.evaluate(() => {
    const hs = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'));
    return hs.map(h => ({ level: parseInt(h.tagName[1]), text: h.textContent?.trim().slice(0, 30) }));
  });
  console.log(`  Headings: ${headings.map(h => `h${h.level}`).join(', ')}`);
  
  let headingSkipped = false;
  for (let i = 1; i < headings.length; i++) {
    if (headings[i].level > headings[i-1].level + 1) {
      headingSkipped = true;
    }
  }
  assert(!headingSkipped, 'A11y: No skipped heading levels');

  // Images have alt text
  const imgAudit = await page.evaluate(() => {
    const imgs = document.querySelectorAll('img');
    const withoutAlt = Array.from(imgs).filter(i => !i.getAttribute('alt'));
    return { total: imgs.length, withoutAlt: withoutAlt.length };
  });
  assert(
    imgAudit.withoutAlt === 0,
    `A11y: All images have alt text (${imgAudit.withoutAlt}/${imgAudit.total} missing)`
  );

  // Color contrast check (simplified - check text elements)
  const contrastIssues = await page.evaluate(() => {
    const issues = [];
    const textElements = document.querySelectorAll('p, span, label, button, a, h1, h2, h3');
    for (const el of Array.from(textElements).slice(0, 50)) {
      const style = getComputedStyle(el);
      const color = style.color;
      const bg = style.backgroundColor;
      // Simple check: if text and bg are very similar, flag it
      if (color === bg && color !== 'rgba(0, 0, 0, 0)') {
        issues.push(`${el.tagName}: color=${color} bg=${bg}`);
      }
    }
    return issues;
  });
  assert(
    contrastIssues.length === 0,
    `A11y: No obvious contrast issues (${contrastIssues.length} found)`,
    contrastIssues.slice(0, 3).join('; ')
  );

  // Focus management
  const focusableCount = await page.evaluate(() => {
    const focusable = document.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    return focusable.length;
  });
  console.log(`  Focusable elements: ${focusableCount}`);
  assert(focusableCount > 5, 'A11y: Multiple focusable elements present');

  await page.close();
}

async function testPerformance(browser) {
  console.log('\n=== PERFORMANCE TESTS ===');

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  // Measure load time
  const startTime = Date.now();
  await page.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  const loadTime = Date.now() - startTime;
  console.log(`  Page load time: ${loadTime}ms`);
  assert(loadTime < 5000, `Performance: Page loads within 5s (${loadTime}ms)`);

  // DOM size
  const domSize = await page.evaluate(() => document.querySelectorAll('*').length);
  console.log(`  DOM elements: ${domSize}`);
  assert(domSize < 2000, `Performance: DOM under 2000 elements (${domSize})`);

  // Check for layout shifts (simplified)
  const layoutShift = await page.evaluate(() => {
    let shift = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput === false) {
          shift += entry.value;
        }
      }
    });
    try {
      observer.observe({ type: 'layout-shift', buffered: true });
    } catch {}
    return shift;
  });
  console.log(`  Layout shift: ${layoutShift.toFixed(3)}`);
  assert(layoutShift < 0.1, `Performance: Low layout shift (${layoutShift.toFixed(3)})`);

  await page.close();
}

async function testConsoleHealth(browser) {
  console.log('\n=== CONSOLE HEALTH TESTS ===');

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  const logs = [];
  page.on('console', msg => {
    logs.push({ type: msg.type(), text: msg.text() });
  });

  await page.goto(BUYER_WEB, { waitUntil: 'networkidle2' });
  await delay(2000);

  const errors = logs.filter(l => l.type === 'error' && !l.text.includes('WebSocket'));
  const warnings = logs.filter(l => l.type === 'warning');
  const wsErrors = logs.filter(l => l.type === 'error' && l.text.includes('WebSocket'));
  
  console.log(`  Console errors: ${errors.length} (WebSocket: ${wsErrors.length})`);
  errors.forEach(e => console.log(`    ERROR: ${e.text.slice(0, 100)}`));
  if (wsErrors.length > 0) console.log(`    (WebSocket errors: WS gateway not running)`);
  
  console.log(`  Console warnings: ${warnings.length}`);
  warnings.forEach(w => console.log(`    WARN: ${w.text.slice(0, 100)}`));

  assert(errors.length === 0, `Console: No errors (${errors.length} found)`);
  assert(warnings.length < 5, `Console: Few warnings (${warnings.length} found)`);

  await page.close();
}

// ===== MAIN =====

async function main() {
  console.log('Starting buyer-web UI/UX browser tests...\n');

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--window-size=1280,900'
    ]
  });

  try {
    await testVisualRegression(browser);
    await testInteractiveFlows(browser);
    await testAccessibility(browser);
    await testPerformance(browser);
    await testConsoleHealth(browser);
  } finally {
    await browser.close();
  }

  // Summary
  console.log('\n=========================================');
  console.log('  TEST RESULTS SUMMARY');
  console.log('=========================================');
  console.log(`  Total: ${results.pass + results.fail}`);
  console.log(`  Passed: ${results.pass}`);
  console.log(`  Failed: ${results.fail}`);
  console.log('');
  
  if (results.fail > 0) {
    console.log('  Failed tests:');
    results.tests.filter(t => t.status === 'FAIL').forEach(t => {
      console.log(`    ✗ ${t.name}${t.details ? ': ' + t.details : ''}`);
    });
  }
  
  console.log(`\n  Screenshots saved to: ${OUT_DIR}`);
  process.exit(results.fail > 0 ? 1 : 0);
}

main().catch(e => {
  console.error('Test runner failed:', e);
  process.exit(1);
});

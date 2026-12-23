import { chromium } from '@playwright/test';
import fs from 'node:fs';

const WEB_BASE = 'http://localhost:3000/en';
const STATE_FILE = 'C:/Users/abhis/AppData/Local/Temp/claude/8f29461abebfc85d/1eeddb79-865d-4f8c-bbf3-30e53a063d0e/scratchpad/at07-state.json';
const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addCookies(state.cookies.map(([name, value]) => ({ name, value, domain: 'localhost', path: '/' })));
const page = await ctx.newPage();
await page.goto(`${WEB_BASE}/revision`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
fs.mkdirSync('C:/Users/abhis/.rajyarank-devsvc/at07-shots', { recursive: true });
await page.screenshot({ path: 'C:/Users/abhis/.rajyarank-devsvc/at07-shots/revision-page-due-retest.png', fullPage: true });
console.log('shot taken');
await browser.close();

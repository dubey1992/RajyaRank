import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at01-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

await page.goto('http://localhost:3000/en/exams/76a3d7cc-de99-4648-9f63-3c07ac7d9922/syllabus', { waitUntil: 'networkidle' });
await page.screenshot({ path: `${SHOT_DIR}/at01-syllabus-en.png`, fullPage: true });

await page.goto('http://localhost:3000/hi/exams/76a3d7cc-de99-4648-9f63-3c07ac7d9922/syllabus', { waitUntil: 'networkidle' });
await page.screenshot({ path: `${SHOT_DIR}/at01-syllabus-hi.png`, fullPage: true });

await browser.close();
console.log('done');

// Films the stage frame by frame and writes demo/demo.mp4 and demo/demo.srt.
// Needs Playwright, Chrome, ffmpeg and Python with NumPy. Run it with `make video`.
// `node scripts/video/record.mjs still 4 20 60` saves those seconds as PNG files instead.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUES, DURATION } from './script.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = createRequire(join(process.env.NODE_PATH ?? root, 'x.js'))('playwright');
const FPS = 30;
const PARTS = 4;
const PORT = '4191';
const stills = process.argv[2] === 'still' ? process.argv.slice(3).map(Number) : null;
const work = join(tmpdir(), 'allheard-video');
mkdirSync(work, { recursive: true });
mkdirSync(join(root, 'demo'), { recursive: true });

const server = spawn('node', ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, PORT }, stdio: 'ignore' });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

async function openStage() {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: 'America/New_York', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', (error) => { console.error(error); process.exitCode = 1; });
  await page.clock.setFixedTime(new Date('2026-12-30T11:40:00-05:00'));
  // The app refuses to be framed. For filming only, drop the headers that say so.
  await page.route('**/*.html', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  await page.goto(`http://127.0.0.1:${PORT}/scripts/video/stage.html`);
  await page.frameLocator('#app').getByTestId('cta-demo').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

// Every part replays the app from the start and films only its own share, so parts run side by side.
async function film(first, last, file) {
  const page = await openStage();
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise((resolve) => { encoder.on('close', resolve); });
  for (let i = 0; i < last; i += 1) {
    await page.evaluate((time) => window.seek(time), i / FPS);
    if (i < first) continue;
    const image = await page.screenshot({ type: 'jpeg', quality: 96 });
    if (!encoder.stdin.write(image)) await new Promise((resolve) => { encoder.stdin.once('drain', resolve); });
  }
  encoder.stdin.end();
  if (await closed) throw new Error('ffmpeg could not encode the frames.');
}

try {
  await new Promise((resolve) => { setTimeout(resolve, 700); });
  const frames = Math.round(DURATION * FPS);
  if (stills) {
    const page = await openStage();
    for (let i = 0; i < frames; i += 1) {
      await page.evaluate((time) => window.seek(time), i / FPS);
      if (stills.some((s) => Math.round(s * FPS) === i)) await page.screenshot({ path: join(work, `still-${(i / FPS).toFixed(1).padStart(5, '0')}.png`) });
    }
  } else {
    const share = Math.ceil(frames / PARTS);
    const parts = Array.from({ length: PARTS }, (_, n) => join(work, `part-${n}.mp4`));
    await Promise.all(parts.map((file, n) => film(n * share, Math.min(frames, (n + 1) * share), file)));
    const video = join(work, 'parts.txt');
    writeFileSync(video, parts.map((file) => `file '${file}'\n`).join(''));
    const stamp = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
    writeFileSync(join(root, 'demo/demo.srt'), CUES.map(([a, b, text], i) => `${i + 1}\n${stamp(a)} --> ${stamp(b)}\n${text}\n`).join('\n'));
    const music = join(work, 'music.wav');
    execFileSync('python3', [join(root, 'scripts/video/music.py'), music, String(DURATION)], { stdio: 'inherit' });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', video, '-i', music, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-t', String(DURATION), '-map_metadata', '-1', '-metadata', 'title=AllHeard: swap an ingredient, everyone hears what changed', '-metadata', 'artist=Palash Jakhotia',
      '-movflags', '+faststart', join(root, 'demo/demo.mp4')]);
  }
} finally {
  await browser.close();
  server.kill();
}

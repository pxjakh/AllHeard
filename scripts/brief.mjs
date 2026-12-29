// Renders submission/business_brief.html to a one-page PDF.
// Usage: NODE_PATH=$(npm root -g) node scripts/brief.mjs
// Needs Playwright and Chrome (set CHROME to override its path). Python needs pypdf, fonttools and brotli.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const source = new URL('../submission/business_brief.html', import.meta.url);
const output = fileURLToPath(new URL('../submission/business_brief.pdf', import.meta.url));

// Chrome embeds a variable font as Type 3. Fixed cuts embed as ordinary, sharper TrueType.
const CUTS = `
import base64, io, json, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
cuts = []
for weight, width in [(400, 100), (600, 100), (700, 100), (800, 75)]:
    font = instantiateVariableFont(TTFont(sys.argv[1]), {'wght': weight, 'wdth': width})
    font.flavor = None
    name = f'Archivo-{width}-{weight}'
    for record in list(font['name'].names):
        if record.nameID in (3, 4, 6):
            font['name'].setName(name, record.nameID, record.platformID, record.platEncID, record.langID)
    out = io.BytesIO()
    font.save(out)
    cuts.append({'weight': weight, 'width': width, 'data': base64.b64encode(out.getvalue()).decode()})
print(json.dumps(cuts))
`;

const FINISH = `
import sys
from pypdf import PdfReader, PdfWriter
path = sys.argv[1]
writer = PdfWriter(clone_from=path)
writer.metadata = None
writer.add_metadata({'/Title': 'AllHeard: business brief', '/Author': 'Palash Jakhotia', '/Creator': 'AllHeard', '/Producer': 'AllHeard'})
writer.pdf_header = '%PDF-1.4'
writer.write(path)
print(len(PdfReader(path).pages))
`;

const font = fileURLToPath(new URL('../fonts/archivo.woff2', import.meta.url));
const cuts = JSON.parse(execFileSync('python3', ['-c', CUTS, font], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] }));
const faces = cuts.map(({ weight, width, data }) =>
  `@font-face { font-family: ArchivoCut; font-weight: ${weight}; font-stretch: ${width}%; src: url(data:font/ttf;base64,${data}); }`);

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 816, height: 1056 } });
  await page.goto(source.href);
  await page.addStyleTag({ content: `${faces.join('\n')}\n:root { --face: ArchivoCut; }` });
  await page.evaluate(() => { document.body.offsetHeight; return document.fonts.ready; });
  const problem = await page.evaluate(() => {
    if (![...document.fonts].filter((font) => font.family === 'ArchivoCut').every((font) => font.status === 'loaded')) return 'Archivo did not load';
    const { scrollHeight, clientHeight } = document.body;
    if (scrollHeight > clientHeight) return `content is ${scrollHeight - clientHeight}px too tall`;
    return null;
  });
  if (problem) throw new Error(`Brief not rendered: ${problem}`);
  await page.pdf({ path: output, preferCSSPageSize: true, printBackground: true, tagged: true });
} finally {
  await browser.close();
}

const pages = Number(execFileSync('python3', ['-c', FINISH, output], { encoding: 'utf8' }).trim());
if (pages !== 1) {
  rmSync(output);
  throw new Error(`The brief must be one page, got ${pages}`);
}
console.log('submission/business_brief.pdf: 1 page');

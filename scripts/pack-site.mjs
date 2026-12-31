import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ChromeExtension from 'crx';

const extDir = path.resolve('.output/chrome-mv3');
const siteDir = path.resolve('site');
const keyPath = process.env.CRX_KEY_PATH ?? 'key.pem';
const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
if (!owner || !repo) throw new Error('GITHUB_REPOSITORY is not set');

const base =
  repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
    ? `https://${owner.toLowerCase()}.github.io/`
    : `https://${owner.toLowerCase()}.github.io/${repo}/`;
// Both the page that triggers the install and the CRX itself must match this.
const sourcePattern = `${base}*`;

// Let installed copies check for updates from GitHub Pages.
const manifestPath = path.join(extDir, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.update_url = `${base}update.xml`;
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));

// Pack the CRX with the stable key stored in the CRX_KEY secret.
const privateKey = await readFile(keyPath, 'utf8');
const crx = new ChromeExtension({
  privateKey,
  codebase: `${base}webpage-summary.crx`,
});
await crx.load(extDir);
const id = crx.generateAppId(privateKey);
const crxBuffer = await crx.pack();
const updateXml = crx.generateUpdateXML();
console.log('extension id:', id);
console.log('install page:', base);

// Generate the static install site published to GitHub Pages.
await rm(siteDir, { recursive: true, force: true });
await mkdir(siteDir, { recursive: true });
await writeFile(path.join(siteDir, 'webpage-summary.crx'), crxBuffer);
await writeFile(path.join(siteDir, 'update.xml'), updateXml);
await writeFile(
  path.join(siteDir, 'install-chrome.reg'),
  regFile('Google\\Chrome', id, sourcePattern),
);
await writeFile(
  path.join(siteDir, 'install-edge.reg'),
  regFile('Microsoft\\Edge', id, sourcePattern),
);
await writeFile(
  path.join(siteDir, 'uninstall-chrome.reg'),
  unRegFile('Google\\Chrome'),
);
await writeFile(
  path.join(siteDir, 'uninstall-edge.reg'),
  unRegFile('Microsoft\\Edge'),
);
await writeFile(
  path.join(siteDir, 'index.html'),
  installPage({ id, base, version: manifest.version }),
);

function toReg(text) {
  // .reg files must be UTF-16LE with a BOM for regedit to read them reliably.
  return Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(text, 'utf16le'),
  ]);
}

function regFile(vendor, extensionId, pattern) {
  return toReg(
    'Windows Registry Editor Version 5.00\r\n\r\n' +
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${vendor}\\ExtensionInstallAllowlist]\r\n` +
      `"1"="${extensionId}"\r\n\r\n` +
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${vendor}\\ExtensionInstallSources]\r\n` +
      `"1"="${pattern}"\r\n`,
  );
}

function unRegFile(vendor) {
  return toReg(
    'Windows Registry Editor Version 5.00\r\n\r\n' +
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${vendor}\\ExtensionInstallAllowlist]\r\n` +
      '"1"=-\r\n\r\n' +
      `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${vendor}\\ExtensionInstallSources]\r\n` +
      '"1"=-\r\n',
  );
}

function installPage({ id, base, version }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>webpage-summary 安装</title>
</head>
<body style="font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.7">
<h1>webpage-summary 安装</h1>
<p>扩展 ID：<code>${id}</code> · 版本 ${version}</p>
<ol>
<li>Chrome：下载并双击 <a href="./install-chrome.reg">install-chrome.reg</a>；Edge：下载并双击 <a href="./install-edge.reg">install-edge.reg</a>。</li>
<li>打开 <code>chrome://policy</code>（Edge 为 <code>edge://policy</code>），点击“重新加载政策”。</li>
<li>回到本页，点击 <a href="./webpage-summary.crx">安装扩展</a>（必须从页面上的链接点击，直接粘贴 CRX 地址无效）。</li>
<li>卸载原来的“加载已解压”版本，并关闭开发者模式。</li>
</ol>
<p>以后推送新版本后，扩展会通过 <code>${base}update.xml</code> 自动更新。</p>
</body>
</html>`;
}

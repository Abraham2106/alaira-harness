import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../../..');
const payload = path.join(import.meta.dirname, 'payload-final');
const nodeDirectory = process.env.ALAIRA_NODE_DIRECTORY;
const qvacModules = process.env.ALAIRA_QVAC_NODE_MODULES;
if (!nodeDirectory || !fs.existsSync(path.join(nodeDirectory, 'node.exe'))) {
  throw new Error('Set ALAIRA_NODE_DIRECTORY to a Windows x64 Node distribution.');
}
if (!qvacModules || !fs.existsSync(path.join(qvacModules, '@qvac/sdk/package.json'))) {
  throw new Error('Set ALAIRA_QVAC_NODE_MODULES to node_modules containing @qvac/sdk.');
}
if (!fs.existsSync(path.join(payload, 'runtime/package.json'))) {
  throw new Error('Deploy the installer runtime into payload-final/runtime first.');
}
fs.mkdirSync(payload, { recursive: true });
fs.cpSync(path.join(import.meta.dirname, 'defaults'), path.join(payload, 'defaults'), { recursive: true });
fs.copyFileSync(path.join(import.meta.dirname, 'restore-links.ps1'), path.join(payload, 'restore-links.ps1'));
fs.copyFileSync(path.join(repo, 'LICENSE'), path.join(payload, 'LICENSE.txt'));
fs.copyFileSync(path.join(repo, 'THIRD_PARTY_NOTICES.md'), path.join(payload, 'THIRD_PARTY_NOTICES.txt'));
fs.cpSync(nodeDirectory, path.join(payload, 'node'), { recursive: true });
fs.cpSync(qvacModules, path.join(payload, 'qvac/node_modules'), { recursive: true, dereference: true });
fs.writeFileSync(path.join(payload, 'LEEME.txt'), `Alaira Harness

Local models do not require an account. No model weights or user credentials are included.
llama.cpp and Ollama can be installed from Settings > Local models; initial installation requires internet.
Tools use workspace permissions and ask for approval by default. Telemetry and session uploads are disabled.
Data and model files are preserved when uninstalling. Existing user configuration is preserved during updates.
Derived from DeepSeek Harness (MIT). See LICENSE.txt and THIRD_PARTY_NOTICES.txt.
`);
console.log('Prepared public defaults, Node, QVAC and license notices; no user data copied.');

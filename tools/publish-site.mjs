// Publishes the built site (app/out) to Vercel. Usage: VERCEL_TOKEN=… node tools/publish-site.mjs <project>
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const name = process.argv[2]; if (!name) throw new Error('Name the Vercel project.');
const root = fileURLToPath(new URL('../app/out', import.meta.url));
const api = async (path, init = {}) => {
  const r = await fetch(`https://api.vercel.com${path}`, { ...init, headers: { authorization: `Bearer ${process.env.VERCEL_TOKEN ?? 'proxy'}`, ...(typeof init.body === 'string' && { 'content-type': 'application/json' }), ...init.headers } });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(`${path}: ${j.error?.message ?? r.status}`), { status: r.status }); return j;
};
const project = await api(`/v9/projects/${name}`).catch((e) => { if (e.status !== 404) throw e; return api('/v11/projects', { method: 'POST', body: JSON.stringify({ name, framework: null }) }); });
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const p = join(f.parentPath, f.name); return { file: relative(root, p), data: readFileSync(p) }; });
files.push({ file: 'vercel.json', data: readFileSync(new URL('../app/vercel.json', import.meta.url)) });
const list = files.map(({ file, data }) => ({ file, data, sha: createHash('sha1').update(data).digest('hex'), size: data.length }));
for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map((f) => api('/v2/files', { method: 'POST', body: f.data, headers: { 'x-vercel-digest': f.sha, 'content-type': 'application/octet-stream' } })));
let d = await api('/v13/deployments?skipAutoDetectionConfirmation=1', { method: 'POST', body: JSON.stringify({ name, project: project.id, target: 'production', files: list.map(({ file, sha, size }) => ({ file, sha, size })), projectSettings: { framework: null, buildCommand: null, outputDirectory: null, installCommand: null } }) });
for (let i = 0; i < 40 && !['READY', 'ERROR', 'CANCELED'].includes(d.readyState); i++) { await new Promise((r) => setTimeout(r, 1500)); d = await api(`/v13/deployments/${d.id}`); }
console.log(d.readyState, d.id, `${list.length} files`, '\naddresses:', d.alias, '\nprotection:', JSON.stringify((await api(`/v9/projects/${project.id}`)).ssoProtection ?? null));
if (d.readyState !== 'READY') process.exit(1);

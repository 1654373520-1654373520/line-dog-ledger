#!/usr/bin/env node
/**
 * 使用 GitHub REST API 将本项目部署到 GitHub Pages。
 * 不依赖 git 命令，不把 token 写入任何文件。
 *
 * 前置：
 *   1. 在 GitHub 手动创建一个空仓库（建议 public，不勾选 README）。
 *   2. 创建 fine-grained PAT：Contents = Read and write，Pages = Read and write。
 *   3. 临时设置环境变量 GITHUB_TOKEN，运行：
 *
 *   Windows PowerShell:
 *     $env:GITHUB_TOKEN="github_pat_xxx"
 *     node scripts/deploy-github.mjs --owner 你的用户名 --repo line-dog-ledger
 *
 *   macOS / Linux:
 *     GITHUB_TOKEN=github_pat_xxx node scripts/deploy-github.mjs --owner 你的用户名 --repo line-dog-ledger
 *
 * 部署完成后请立即在 GitHub 撤销该 token。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.github.com';
const VERSION = '1.3.0';

function parseArgs(argv) {
  const args = {
    owner: '',
    repo: '',
    branch: 'main',
    token: process.env.GITHUB_TOKEN || '',
    dryRun: false,
    skipPages: false,
    message: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--owner') args.owner = argv[++i] || '';
    else if (arg === '--repo') args.repo = argv[++i] || '';
    else if (arg === '--branch') args.branch = argv[++i] || 'main';
    else if (arg === '--message') args.message = argv[++i] || '';
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--skip-pages') args.skipPages = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else if (!arg.startsWith('--') && args.token && !process.env.GITHUB_TOKEN) args.token = arg;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

function usage() {
  console.log(`
线条小狗记账本 · GitHub Pages 部署

用法：
  $env:GITHUB_TOKEN="github_pat_xxx"          # PowerShell
  node scripts/deploy-github.mjs --owner <用户名> --repo <仓库名> [选项]

选项：
  --branch <名称>    发布分支，默认 main
  --message <文字>   提交说明
  --dry-run          只列出将上传的文件，不调用 API
  --skip-pages       只推送代码，不自动配置 Pages
  --help             显示帮助

需要的 Token 权限（fine-grained）：
  Contents: Read and write
  Pages:    Read and write
  Metadata: Read-only（自动）

仓库需先在 GitHub 网页上创建。推荐 public 空仓库。
`);
}

if (args.help || !args.owner || !args.repo) {
  usage();
  process.exit(args.help ? 0 : 1);
}
if (!args.dryRun && !args.token) {
  console.error('缺少 GITHUB_TOKEN。请先设置环境变量，不要把 token 写进代码或提交到仓库。');
  process.exit(1);
}
if (!/^[A-Za-z0-9_.-]+$/.test(args.owner) || !/^[A-Za-z0-9_.-]+$/.test(args.repo)) {
  console.error('owner / repo 格式不正确。');
  process.exit(1);
}
if (!/^[A-Za-z0-9._/-]+$/.test(args.branch)) {
  console.error('分支名格式不正确。');
  process.exit(1);
}

const INCLUDE_ROOT = new Set([
  'index.html', 'manifest.webmanifest', 'sw.js', '.nojekyll', 'robots.txt',
  'README.md', 'package.json', '.gitignore', 'LICENSE'
]);
const INCLUDE_DIRS = ['css', 'js', 'assets', 'docs', 'scripts', 'tests'];
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'tests/artifacts', 'backups', 'private', '__pycache__']);

function walk() {
  const files = [];
  for (const name of INCLUDE_ROOT) {
    const file = path.join(ROOT, name);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) files.push(name);
  }
  for (const dir of INCLUDE_DIRS) {
    const base = path.join(ROOT, dir);
    if (!fs.existsSync(base)) continue;
    const stack = [base];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const abs = path.join(current, entry.name);
        const rel = path.relative(ROOT, abs).split(path.sep).join('/');
        if (entry.isDirectory()) {
          if (IGNORE_DIRS.has(rel) || entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__') continue;
          stack.push(abs);
        } else if (entry.isFile()) {
          if (rel.startsWith('tests/') && rel.endsWith('.png')) continue;
          if (rel.endsWith('.log') || rel.endsWith('.ldog') || rel.endsWith('.pyc')) continue;
          if (/账本.*\.json$/i.test(rel)) continue;
          files.push(rel);
        }
      }
    }
  }
  return Array.from(new Set(files)).sort();
}

class GitHubError extends Error {
  constructor(status, method, endpoint, payload, requestId) {
    const detail = payload && (payload.message || payload.documentation_url);
    super(`GitHub API ${status} (${method} ${endpoint})${detail ? `：${detail}` : ''}`);
    this.status = status;
    this.payload = payload;
    this.requestId = requestId || '';
  }
}

async function gh(endpoint, options = {}) {
  if (process.env.DEPLOY_DEBUG) {
    console.log(`[debug] ${options.method || 'GET'} ${endpoint} tokenLength=${args.token.length}`);
  }
  const res = await fetch(`${API}${endpoint}`, {
    method: options.method || 'GET',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${args.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'line-dog-ledger-deployer'
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let payload = null;
  if (text) {
    try { payload = JSON.parse(text); } catch (_) { payload = { message: text.slice(0, 300) }; }
  }
  if (!res.ok) {
    throw new GitHubError(
      res.status,
      options.method || 'GET',
      endpoint,
      payload,
      res.headers.get('x-github-request-id')
    );
  }
  return payload;
}

function repoUrl() {
  return `/repos/${encodeURIComponent(args.owner)}/${encodeURIComponent(args.repo)}`;
}

function pagesUrl() {
  if (args.repo.toLowerCase() === `${args.owner.toLowerCase()}.github.io`) {
    return `https://${args.owner}.github.io/`;
  }
  return `https://${args.owner}.github.io/${args.repo}/`;
}

async function main() {
  const files = walk();
  console.log(`准备部署 ${files.length} 个文件到 ${args.owner}/${args.repo}@${args.branch}`);
  if (args.dryRun) {
    for (const f of files) {
      console.log(`  ${f}  (${(fs.statSync(path.join(ROOT, f)).size / 1024).toFixed(1)} KB)`);
    }
    console.log('\n--dry-run：未调用 GitHub API。');
    return;
  }

  let repo;
  try {
    repo = await gh(repoUrl());
  } catch (err) {
    if (err.status === 404) {
      throw new Error(`找不到仓库 ${args.owner}/${args.repo}。请先在 GitHub 网页创建一个空仓库，再重新运行。`);
    }
    if (err.status === 401) throw new Error('Token 无效或已过期。');
    if (err.status === 403) throw new Error('Token 没有访问该仓库的权限，请检查 Repository access 与 Contents 权限。');
    throw err;
  }
  console.log(`仓库：${repo.full_name}（${repo.private ? 'private' : 'public'}）`);
  if (repo.private) {
    console.log('提示：GitHub Pages 对私有仓库的可用性取决于你的 GitHub 套餐，若失败请改为 public。');
  }

  // 当前分支的父提交与基础树
  let parentSha = null;
  let baseTree = null;
  try {
    const ref = await gh(`${repoUrl()}/git/ref/heads/${encodeURIComponent(args.branch)}`);
    parentSha = ref.object.sha;
    const commit = await gh(`${repoUrl()}/git/commits/${parentSha}`);
    baseTree = commit.tree.sha;
    console.log(`基于现有分支 ${args.branch}（${parentSha.slice(0, 7)}）更新。`);
  } catch (err) {
    if (err.status !== 404 && err.status !== 409) throw err;
    console.log(`仓库为空或分支 ${args.branch} 尚不存在，先创建初始化提交。`);
    // GitHub 对完全空的仓库不允许直接 POST /git/blobs（409）。
    // 先用 Contents API 创建一个极小文件，得到首个提交与分支。
    await gh(`${repoUrl()}/contents/.nojekyll`, {
      method: 'PUT',
      body: {
        message: 'chore: initialize repository for GitHub Pages',
        content: Buffer.from('\n').toString('base64'),
        branch: args.branch
      }
    });
    const ref = await gh(`${repoUrl()}/git/ref/heads/${encodeURIComponent(args.branch)}`);
    parentSha = ref.object.sha;
    const commit = await gh(`${repoUrl()}/git/commits/${parentSha}`);
    baseTree = commit.tree.sha;
    console.log(`初始化提交完成（${parentSha.slice(0, 7)}）。`);
  }

  // 上传 blob
  const treeEntries = [];
  let index = 0;
  for (const rel of files) {
    index++;
    const abs = path.join(ROOT, rel);
    const stat = fs.statSync(abs);
    if (stat.size > 10 * 1024 * 1024) throw new Error(`文件过大：${rel}`);
    const content = fs.readFileSync(abs).toString('base64');
    const blob = await gh(`${repoUrl()}/git/blobs`, {
      method: 'POST',
      body: { content, encoding: 'base64' }
    });
    treeEntries.push({ path: rel, mode: '100644', type: 'blob', sha: blob.sha });
    process.stdout.write(`\r上传 ${index}/${files.length}：${rel.slice(0, 48).padEnd(48)}`);
  }
  process.stdout.write('\n');

  const treeBody = { tree: treeEntries };
  if (baseTree) treeBody.base_tree = baseTree;
  const tree = await gh(`${repoUrl()}/git/trees`, { method: 'POST', body: treeBody });
  const message = args.message || `deploy: 线条小狗记账本 v${VERSION}`;
  const commit = await gh(`${repoUrl()}/git/commits`, {
    method: 'POST',
    body: { message, tree: tree.sha, parents: parentSha ? [parentSha] : [] }
  });

  if (parentSha) {
    await gh(`${repoUrl()}/git/refs/heads/${encodeURIComponent(args.branch)}`, {
      method: 'PATCH',
      body: { sha: commit.sha, force: false }
    });
  } else {
    await gh(`${repoUrl()}/git/refs`, {
      method: 'POST',
      body: { ref: `refs/heads/${args.branch}`, sha: commit.sha }
    });
  }
  console.log(`代码已提交：${commit.sha.slice(0, 7)}`);

  if (!args.skipPages) {
    const source = { source: { branch: args.branch, path: '/' } };
    let pages = null;
    try {
      pages = await gh(`${repoUrl()}/pages`);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    if (!pages) {
      try {
        pages = await gh(`${repoUrl()}/pages`, { method: 'POST', body: source });
        console.log('GitHub Pages 已启用。');
      } catch (err) {
        if (err.status === 409) {
          pages = await gh(`${repoUrl()}/pages`, { method: 'PUT', body: source });
          console.log('GitHub Pages 配置已更新。');
        } else {
          if (err.status === 403) {
            console.error('无法配置 Pages：Token 缺少 Pages: Read and write 权限。');
            console.error('你仍可在仓库 Settings → Pages 手动选择分支与根目录。');
          }
          throw err;
        }
      }
    } else {
      await gh(`${repoUrl()}/pages`, { method: 'PUT', body: source });
      console.log('GitHub Pages 发布源已更新为分支根目录。');
    }

    let status = 'queued';
    for (let i = 0; i < 24; i++) {
      await new Promise(r => setTimeout(r, 5000));
      try {
        const build = await gh(`${repoUrl()}/pages/builds/latest`);
        status = build.status || status;
        if (status === 'built') break;
        if (status === 'errored') {
          console.error(`Pages 构建失败：${build.error?.message || '请到 Actions / Pages 面板查看日志'}`);
          break;
        }
        console.log(`等待 Pages 构建…（${status}）`);
      } catch (_) {
        console.log('等待 Pages 构建记录…');
      }
    }
    console.log(`Pages 构建状态：${status}`);
  }

  console.log('\n部署完成，站点地址（通常 1–2 分钟内生效）：');
  console.log(`  ${pagesUrl()}`);
  console.log('\n现在请在 GitHub 撤销本次使用的临时 Token。');
}

main().catch(err => {
  console.error('\n部署失败：');
  console.error(err.message || err);
  if (err.requestId) console.error(`GitHub 请求 ID：${err.requestId}`);
  if (err.payload && err.payload.errors) console.error(JSON.stringify(err.payload.errors, null, 2));
  console.error('\nToken 不会写入文件。若权限不足，请按 --help 中的权限说明重建 Token。');
  process.exit(1);
});

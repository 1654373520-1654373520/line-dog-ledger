# GitHub Pages 部署

本项目是纯静态站点，没有构建步骤。部署完成后，GitHub 只保存程序代码、图标、文档和配置；真实账本仍然只存在每部手机的 IndexedDB 中。

---

## 一、准备

- 一个 GitHub 账号。
- 本机安装 Node.js 20 或更高版本（仅用于运行部署脚本；浏览器运行应用不需要 Node）。
- 项目源码在当前电脑上。

---

## 二、创建空仓库

打开：

**<https://github.com/new>**

填写：

| 字段 | 填写 |
| --- | --- |
| Repository name | `line-dog-ledger`（可换成别的名字） |
| Description | 可选 |
| Public / Private | 推荐 **Public** |
| Add a README file | **不勾选** |
| Add .gitignore | **不勾选** |
| Choose a license | **不勾选** |

点击 **Create repository**。

> 为什么必须为空？
> 我们的部署脚本会创建第一个提交。如果网页初始化了 README，也没有问题，脚本会在已有分支上新增提交并保留其他文件。不过空仓库最干净。

---

## 三、创建临时 Token（推荐 Fine-grained）

### 1. 打开创建页面

**<https://github.com/settings/personal-access-tokens/new>**

> 如果这个链接打不开，也可以从 GitHub 右上角头像 → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token。

### 2. 按以下内容填写

**Token name**

```text
line-dog-ledger-pages-deploy
```

**Expiration**

选择 `7 days`。部署完成后立即撤销，不需要长期有效。

**Resource owner**

选择你自己的 GitHub 账号。

**Repository access**

选择 **Only select repositories**，然后选中刚才创建的仓库（例如 `line-dog-ledger`）。

> 如果列表里找不到仓库，说明仓库还没创建，或者 Token 的 Resource owner 选错了。

**Permissions → Repository permissions**

只添加下面两项：

| 权限 | 级别 | 用途 |
| --- | --- | --- |
| Contents | **Read and write** | 上传代码、创建提交 |
| Pages | **Read and write** | 配置 GitHub Pages 发布源 |
| Metadata | Read-only | 自动包含，无法取消 |

其余全部保持 **No access**。

点击页面底部 **Generate token**。

> 备选：Classic Token 勾选 `repo` 也可以直接运行同一部署脚本（权限范围更大，用完立即撤销）。  
> Fine-grained Token 无法创建仓库，所以必须先手动建空仓库；如果创建后仍返回 403/404，请确认 Repository access 包含该仓库且 Contents 是 Read and write。

复制以 `github_pat_` 开头的 Token。**这个字符串只显示一次。**

> ❌ 不要给 Administration、Actions、Workflows、Secrets 等权限。  
> ❌ 不要把 Token 写进代码、配置文件、README 或提交到仓库。  
> ❌ 不要把 GitHub 密码、邮箱验证码、恢复码发给任何人。

### 3. 如果你想自己部署（推荐）

在项目目录打开 PowerShell：

```powershell
cd line-dog-ledger
$env:GITHUB_TOKEN = "把刚才的 github_pat_xxx 粘贴到这里"
node scripts/deploy-github.mjs --owner <你的GitHub用户名> --repo line-dog-ledger
Remove-Item Env:GITHUB_TOKEN
```

脚本会：

1. 检查仓库和 Token 权限；
2. 把项目应用/文档文件通过 GitHub Git Data API 上传；
3. 如果是空仓库，先创建一个极小的初始化提交，再上传全部文件；
4. 创建提交并推送到 `main`；
5. 自动配置 Pages 的发布源为 `main` + `/ (root)`；
6. 轮询构建状态并打印最终网址。

部署完成后马上回到 **<https://github.com/settings/tokens?type=beta>**，点击这个 Token → **Revoke**。

### 4. 如果你希望由我代为部署

请提供：

- GitHub 用户名；
- 仓库名；
- 仓库可见性（public/private）；
- 上面创建的**临时 Token**。

我会用脚本部署，并在完成后提醒你撤销。

> ⚠️ 把 Token 直接发在聊天里会让它出现在对话记录中。请务必：
> - 用 7 天有效期；
> - 只勾选刚才那一个仓库；
> - 只给 Contents / Pages 写权限；
> - 部署完成后立刻 Revoke；
> - 不要发 GitHub 密码或其他验证码。

---

## 四、等待首次构建

首次开启 Pages 通常需要 1–2 分钟。打开：

```text
https://<你的用户名>.github.io/<仓库名>/
```

例如：

```text
https://xiaogou.github.io/line-dog-ledger/
```

如果 404：

1. 等待 2 分钟再刷新；
2. 打开仓库 **Settings → Pages**，确认 Source 是 **Deploy from a branch**，分支 `main`，目录 `/ (root)`；
3. 打开仓库 **Actions** 或 Pages 构建记录查看错误；
4. 确认仓库根目录能看到 `index.html`、`.nojekyll`、`manifest.webmanifest`；
5. 检查是否把项目放在子目录里导致 `index.html` 不在根目录。

---

## 五、手动部署（不用脚本）

如果脚本因 Token 权限失败，或你想用 Git：

```bash
cd line-dog-ledger
git init
git add .
git commit -m "feat: line dog family ledger"
git branch -M main
git remote add origin https://github.com/<你的用户名>/line-dog-ledger.git
git push -u origin main
```

然后：

1. 打开仓库 **Settings → Pages**；
2. **Build and deployment → Source** 选择 **Deploy from a branch**；
3. Branch 选择 `main`，目录选择 `/ (root)`；
4. Save；
5. 等待构建完成后访问上面的网址。

项目包含 `.nojekyll`，会跳过 Jekyll 处理，保留所有静态文件。

---

## 六、更新应用

修改文件后重新运行部署脚本，或：

```bash
git add .
git commit -m "update: ..."
git push
```

GitHub Pages 会自动重建。

如果修改了被 Service Worker 缓存的 `css/`、`js/`、`index.html`，请同时修改 `sw.js` 顶部的：

```js
const CACHE_VERSION = 'line-dog-ledger-v1.5.0';
```

否则已经安装过的用户可能仍使用旧缓存。版本号递增即可，旧缓存会被自动清理。

**更新程序不会清空 IndexedDB 账本**，但仍建议先导出备份。

---

## 七、自定义域名（可选）

1. 仓库 **Settings → Pages → Custom domain** 填写域名；
2. 在 DNS 服务商添加 CNAME 记录指向 `<用户名>.github.io`；
3. 等 DNS 生效；
4. 开启 **Enforce HTTPS**。

使用自定义域名时，应用仍然使用相对路径，无需改代码。PWA 需要 HTTPS，GitHub 自动证书即可。

---

## 八、安全检查

部署后确认：

- [ ] 仓库里没有 `*.json` 账本导出、备份文件夹、`.env`；
- [ ] `tests/artifacts/` 没有被提交（`.gitignore` 已忽略）；
- [ ] 没有把共享密码或 Token 写进任何文件；
- [ ] GitHub 的 Token 已撤销；
- [ ] 仓库设置里的 Pages 只有自己在维护；
- [ ] 常用账本已在手机“导出全部”保存到自己的私有位置。

---

## 九、Token 权限对照表

| 操作 | 需要的权限 |
| --- | --- |
| 读取仓库信息 | Metadata: Read |
| 上传 blob / 创建 tree / commit / 更新 ref | Contents: Write |
| 开启或更新 GitHub Pages | Pages: Write |
| 创建仓库 | 本脚本不执行；请网页创建 |
| 修改仓库 Settings / Secrets | 不需要，也不应授权 |

如果 Token 只给 Contents 没有 Pages，脚本会推送代码成功，但配置 Pages 会失败；此时到 **Settings → Pages** 手动选分支即可，或者重新创建一个带 Pages 写权限的临时 Token。

# 线条小狗 · 情侣家庭记账本

> 给两个人一起认真生活的小账本。  
> 预算每天自动结转，钱只留在自己的手机里。

> **v1.5.0 更新：** 月度统计新增「累计总存款」卡片和「每月存款记录」，自动汇总从开始记账至今所有已保存月份，支持负数月份、切换月份和刷新后保持正确；直接复用现有 `computeMonth` 存款公式，不新增数据库字段。
>
> **v1.4.0 更新：** 14 张线条小狗图片已全部转为真正的透明背景 PNG；首页、四个导航和所有模块去除白色相框/底色，只保留小狗主体。原图完整保留，记账业务和 IndexedDB 数据不变。

一个面向 **情侣 / 家庭** 的移动端 PWA 记账应用。纯 HTML + CSS + 原生 JavaScript，无后端、无账号、无付费 API、无需打包。工资、消费、预算和密码提示全部只写入当前浏览器的 **IndexedDB**，GitHub 只托管程序本身。

**在线使用（已部署）：** <https://1654373520-1654373520.github.io/line-dog-ledger/>

<p align="center">
  <img src="docs/images/home.png" width="24%" alt="首页">
  <img src="docs/images/daily.png" width="24%" alt="每日记账">
  <img src="docs/images/stats.png" width="24%" alt="月度统计">
  <img src="docs/images/settings.png" width="24%" alt="家庭设置">
</p>

<p align="center"><sub>界面示意数据为隔离测试环境生成的假数据，不代表任何真实账本。</sub></p>

---

## 目录

- [为什么是它](#为什么是它)
- [核心功能](#核心功能)
- [快速开始](#快速开始)
- [数据放在哪里](#数据放在哪里)
- [项目结构](#项目结构)
- [测试](#测试)
- [部署到 GitHub Pages](#部署到-github-pages)
- [安卓安装](#安卓安装)
- [情侣共享账本](#情侣共享账本)
- [GitHub Token 怎么创建](#github-token-怎么创建)
- [文档](#文档)
- [已知边界](#已知边界)

---

## 为什么是它

很多记账 App 把“今天还能花多少”做成一个需要手动调整的数字。这个项目反过来：

- **不保存预算结果，只保存事实。** 收入、固定开支、每一笔消费是唯一数据源；每日预算、结转、超支、统计全部实时推导。
- **改一笔旧账，整月自动重算。** 修改、补记或删除历史消费后，后面的每一天的可用预算都会重新计算。
- **金额只用整数分。** 不出现 `0.1 + 0.2` 这类浮点误差。
- **先本地，后共享。** 不注册、不上传、不依赖服务器。两个人通过加密 JSON 文件轮流交换账本并智能合并。
- **真正的移动端 PWA。** 可添加到安卓桌面，全屏运行，断网后仍可记账。
- **不是 UI 演示。** 所有按钮都接了 IndexedDB、表格、图表、文件加密和导入合并。

## 核心功能

### 首页 · 今日预算

- 每月单独录入：我的工资、女朋友工资、其他收入、家庭总收入。
- 独立的**主动存款**：先从收入中预留，不参与日常消费。
- 必要固定开支：房租、水电、通讯、交通、贷款/分期、其他，支持自定义名称、金额、备注。
- `可支配预算 = 家庭总收入 − 主动存款 − 必要固定开支`
- 预算起始方式：**从月初开始**，或**自定义某一天开始**。自定义模式只按起始日至月末的天数分配，起始日前不产生虚拟预算或结转。
- 按预算周期**实际天数**和闰年自动拆分每日基础预算。
- 动态结转：`今日可用 = 今日基础 + 昨日结转`，`当日结转 = 今日可用 − 今日已花`。
- 超支会变成负结转，自动扣减之后日期的预算，不需要手动调整。
- 首页展示：今日剩余、今日基础、昨日结转、今日可用、今日消费、本月累计消费、必要开支、主动存款、可支配预算、存款、累计超支。
- 可选的“月末结余转入下月”：只转正结余，且只计算一次。

### 每日记账

- 大号金额输入、消费分类、日期、时间、备注。
- **已移除付款人选择**；历史消费里的原付款人数据仍然保留，不会丢。
- 预设：日常饮食、日常用品、外出吃饭、送礼、交通出行、购物、水电、医疗、奶茶、其他。
- 分类可新增、改名、换图标与颜色、归档；历史消费记录不会被删除。
- 按日期查看明细，支持补记过去日期，不允许记录未来消费。
- 修改、删除、撤销删除（tombstone 软删除）。
- 按分类筛选。
- 历史消费搜索：备注、分类、金额、日期均可搜；历史付款人字段仍可被检索。
- 快捷操作：重复上一笔、最近 60 天出现 2 次以上的常用消费一键填入。
- 每天显示：基础预算、前日结转、当天可用、当天消费、当天剩余、超支金额。
- 起始日之前的日期显示“未纳入每日预算”，消费只计入月度统计。

### 月度统计

- 本月总收入、**主动存款**、固定支出、日常消费、总支出、实际存款、可支配剩余、储蓄率。
- `本月存款 = 主动存款 + (可支配预算 − 本月全部日常消费)`。
- 起始日前的历史消费计入月度消费与存款，但不参与每日结转。
- 期末结转余额不会再次叠加进本月存款。
- 动态环形图：分类金额、百分比、颜色全部来自真实数据；点击分类或图例查看明细。
- 每日消费趋势折线图。
- 每周消费汇总。
- 近 6 个月收入/支出对比。
- 近 6 个月存款变化。
- 仅当本月存在历史付款人记录时，显示“历史付款人统计”；改版后新记录统一为“未指定”。
- 月份切换；无记录时显示友好空状态。

### 数据安全与共享

- **IndexedDB** 本地持久化，刷新、关闭网页、重启手机后数据仍在。
- 启动时不会用示例数据覆盖真实账本；数据库从 v1 升级到 v2 时，只给旧月度计划补 `主动存款=0、从月初开始` 默认字段，收入、消费、时间戳和其他记录全部保留。
- 导出全部或指定月份；可加密为 JSON 文件。
- 加密算法：**AES-GCM 256**；密钥由共享密码经 **PBKDF2-SHA256（310,000 次）** 派生；每次导出随机 salt/IV。
- 导入先解密、校验、生成合并预览，用户确认后才写入。
- 每条记录有 UUID、更新时间、设备 ID、删除 tombstone；按记录合并，不会重复消费，也不会覆盖本地全部数据。
- 最近备份时间、本地存储用量、申请持久存储。
- 清空账本需二次确认并输入“清空”。

### 体验

- 奶油白 / 浅粉 / 浅黄 / 浅蓝的手账风格，使用用户提供的 14 张本地线条小狗 PNG。
- 14 张图片已完成透明背景处理，页面不再出现白色/棋盘格矩形底色；原图保留在 `assets/dogs/`。
- 月度统计新增「累计总存款」：从开始记账至今所有月份实际存款之和；同时显示本月存款、历史累计和逐月存款记录。
- 线上 4 个月测试账本验收：累计 ¥11,300.00、本月 ¥3,500.00、历史 ¥7,800.00，切换月份和刷新后仍正确。
- 四组底部导航各有 normal / active 两张透明图，点击后切换并播放独立轻柔动画。
- 三套主题：奶油小狗、樱花小狗、晴空小狗。
- 适配 320 / 360 / 390 / 430px 手机宽度，无横向溢出。
- PWA：离线缓存、安装到桌面、应用快捷方式、安全区适配。
- 无第三方字体、无图片 CDN、无追踪、无广告；页面不引用外部图片 URL。

---

## 快速开始

项目没有构建步骤，也没有 npm 运行时依赖。

### 方式一：Python（最省事）

```bash
cd line-dog-ledger
python -m http.server 8080
```

打开 <http://localhost:8080/>。

### 方式二：Node（>= 20）

```bash
cd line-dog-ledger
node scripts/serve.mjs 8080
# 或
npm start
```

打开 <http://localhost:8080/>。

> ⚠️ 请通过 `http://localhost` 或 HTTPS 访问。直接双击 `index.html`（`file://`）时 IndexedDB 可能受限，Service Worker 也无法注册，不能测试 PWA 离线与安装。  
> 手机联调时，让手机和电脑在同一个 Wi-Fi，访问 `http://电脑局域网IP:8080/`；此时安卓 Chrome 的 PWA 安装需要 HTTPS，正式使用请部署到 GitHub Pages。

首次打开会创建空账本，只有 10 个预设消费分类，不会有示例工资或示例消费。点击“先设置 11 月预算”开始。

---

## 数据放在哪里

| 数据 | 位置 | 是否会上传 |
| --- | --- | --- |
| 月度收入 / 固定开支 | 本机 IndexedDB | 否 |
| 消费记录 / 删除标记 | 本机 IndexedDB | 否 |
| 自定义分类 | 本机 IndexedDB | 否 |
| 家庭名称 / 昵称 / 结转设置 | 本机 IndexedDB | 否 |
| 共享密码提示 | 本机 IndexedDB | 否 |
| 共享密码明文 | 仅当前页面内存 | 否（关闭页面即失） |
| 主题 / 上次标签页 / 设备 ID | LocalStorage（轻量 UI 设置） | 否 |
| 导出的账本 JSON | 用户选择的下载位置 | 由用户自行发送 |

**GitHub 仓库中没有任何工资、消费、密码或真实账本。** `.gitignore` 还会主动忽略导出文件、备份目录和环境变量。

---

## 项目结构

```text
line-dog-ledger/
├── index.html                  # 应用外壳
├── manifest.webmanifest        # PWA 清单、图标、快捷方式
├── sw.js                       # Service Worker 离线缓存
├── robots.txt                  # 禁止搜索引擎收录
├── .nojekyll                   # GitHub Pages 静态发布
├── .gitignore                  # 阻止备份/数据误提交
├── package.json                # 无依赖脚本入口
├── css/
│   └── style.css               # 移动端主题与全部组件样式
├── js/
│   ├── core.js                 # 纯业务：金额、日期、预算结转、统计、合并
│   ├── crypto.js               # PBKDF2 + AES-GCM 导入导出加密
│   ├── db.js                   # IndexedDB 存储与升级
│   └── app.js                  # 路由、渲染、表单、交互、PWA
├── assets/
│   ├── dogs/                   # 用户提供的 14 张原始 PNG（完整保留）
│   ├── dogs/transparent/       # 页面实际引用的 14 张透明 RGBA PNG
│   └── README.md               # 图片用途、透明化与路径说明
├── docs/
│   ├── 使用说明.md
│   ├── GitHub-Pages部署.md
│   ├── 数据与算法.md
│   ├── 测试报告.md
│   └── images/                 # README 示意截图 + transparency 对比图
├── scripts/
│   ├── serve.mjs               # 零依赖本地服务器
│   ├── deploy-github.mjs       # GitHub REST API 部署脚本
│   └── prepare_screenshots.py  # 压缩测试截图
└── tests/
    ├── core.test.js            # 预算/日期/统计/合并单元测试
    ├── crypto.test.js          # AES-GCM 加密单元测试
    ├── migration-e2e.js        # IndexedDB v1 → v2 数据保护测试
    └── browser-e2e.js          # Chrome 真机尺寸端到端测试
```

---

## 测试

环境：Windows 11 + Chrome 158 + Node 24.21。测试使用**独立的临时浏览器 profile**，不会碰你日常浏览器的账本。

```bash
# 45 项：40 项核心 + 5 项加密（预算、主动存款、累计存款、合并、加密）
npm test

# 7 项：旧版 IndexedDB v1 写入 -> 新版 v2 升级 -> 数据完整保留
npm run test:migration

# 48 项：真实 UI 设置预算、记账、刷新、离线、统计、累计存款、导入导出、清空、14 图与导航动画
npm run test:e2e

# 合计 100 项
npm run test:all
```

最近结果：**45/45 单元与加密测试、7/7 迁移数据保护检查、48/48 浏览器端检查通过**；PWA 安装资格检查为 `0` 错误；模拟 GitHub Pages 子路径 `/line-dog-ledger/` 下离线重载成功。完整矩阵见 [测试报告](docs/测试报告.md)。

> E2E 默认按 Windows 路径查找 Chrome/Edge，也会尝试常见 macOS/Linux 路径；其他环境可设置 `CHROME_PATH` 指向浏览器可执行文件。运行一次 E2E 需要约 1–2 分钟。

---

## 部署到 GitHub Pages

完整图文步骤见 **[docs/GitHub-Pages部署.md](docs/GitHub-Pages部署.md)**。最短路径：

1. 在 GitHub 创建一个**空的 public 仓库**，例如 `line-dog-ledger`，不要勾选 README。
2. 创建临时 fine-grained PAT（权限：Contents 读写、Pages 读写；7 天过期）。
3. 在 PowerShell 中：

```powershell
$env:GITHUB_TOKEN = "github_pat_xxx"
node scripts/deploy-github.mjs --owner <你的用户名> --repo line-dog-ledger
```

4. 打开 `https://<你的用户名>.github.io/line-dog-ledger/`，等待 1–2 分钟首次构建。
5. 立即在 GitHub 撤销该 Token。

脚本会自动上传应用文件、提交到 `main`、配置 Pages 源为 `main / (root)`。不依赖 `git` 命令，不写 token 到文件。

也可以手动用 Git：

```bash
git init
git add .
git commit -m "feat: line dog family ledger"
git branch -M main
git remote add origin https://github.com/<你的用户名>/line-dog-ledger.git
git push -u origin main
```

然后在仓库 **Settings → Pages** 选择 **Deploy from a branch → main → / (root)**。

> 项目通过相对路径工作，部署在 `用户名.github.io/仓库名/` 子路径也正常；E2E 已专门在该子路径下验证。

---

## 安卓安装

1. 用 **Chrome** 打开部署后的 HTTPS 地址。
2. 等待页面首次加载完成（Service Worker 需要注册一次）。
3. 点 Chrome 右上角 `⋮` → **添加到主屏幕 / 安装应用**；或在设置页点“安装”。
4. 桌面出现“小狗记账本”图标，打开后全屏运行。
5. 安装后断网仍可打开、记账，数据保存在手机本地。

注意事项：

- 必须通过 **HTTPS**（GitHub Pages 自带）或 `localhost` 访问。
- 不要使用“无痕/隐私模式”作为长期账本，关闭后数据会被清理。
- 建议在设置页点一次“申请持久保存”，并定期导出备份。
- 清除 Chrome 的站点数据 / 卸载浏览器会删除 IndexedDB；备份文件才是跨设备与防清理的保险。

---

## 情侣共享账本

两个人各自在自己的手机使用，各自拥有独立 IndexedDB。共享是“人工文件传递”，不依赖服务器：

1. A 打开 **家庭设置 → 导出家庭账本**，选择“完整家庭账本”或“指定月份”。
2. 设置共享密码，勾选加密，导出 JSON。
3. 通过微信文件、蓝牙、数据线等方式发给 B。
4. B 打开 **家庭设置 → 导入家庭账本**，选择文件，输入同一个密码。
5. B 查看“合并前预览”：新增、更新、删除、冲突数量；确认后合并。
6. B 再导出，发回给 A；如此轮流同步。

规则：

- 同一条消费有唯一 UUID，重复导入不会重复记账。
- 修改按 `updatedAt` 取较新版本；删除使用 tombstone，旧文件不会把已删除记录复活。
- 两台设备各自新增的不同记录取并集。
- **不会用导入文件覆盖本地全部数据**；文件里没有的本地月份会保留。
- 每次导入前建议先导出本地备份。
- 共享密码不会保存明文，下次导出需要重新输入；设置页可以保存密码提示。

---

## GitHub Token 怎么创建

> **先创建仓库，再创建 Token。** Fine-grained Token 的仓库选择列表只显示已经存在的仓库。

### 1. 创建空仓库

打开 <https://github.com/new>：

- Repository name：`line-dog-ledger`
- 可见性：**Public**（免费 GitHub Pages 最稳妥）
- **不要**勾选 Add a README file / .gitignore / license
- 点击 Create repository

### 2. 创建 Token

打开 **<https://github.com/settings/personal-access-tokens/new>**

按下表填写：

| 字段 | 填写 |
| --- | --- |
| Token name | `line-dog-ledger-pages-deploy` |
| Expiration | `7 days`（部署完即撤销） |
| Resource owner | 你的 GitHub 账号 |
| Repository access | **Only select repositories** → 选择 `line-dog-ledger` |
| Repository permissions → **Contents** | **Read and write** |
| Repository permissions → **Pages** | **Read and write** |
| Repository permissions → Metadata | Read-only（自动，无法取消） |

其他权限全部保持 **No access**。点击 **Generate token**，复制 `github_pat_...`。

> 备选：Classic Token（Settings → Developer settings → Personal access tokens → Tokens classic）勾选 `repo` 也能完成部署，权限范围更大，仅建议短期使用并及时撤销。  
> Fine-grained Token 不能创建仓库；必须先建空仓库。若仓库创建后 Token 仍返回 403/404，请检查 Repository access 是否包含该仓库，以及 Contents 是否为 Read and write。

> 如果只是自己部署，推荐直接在本地运行上面的 deploy 命令，**不必把 Token 发到聊天里**。  
> 如果希望由我代为部署：请把**用户名、仓库名、临时 Token** 发来；Token 会出现在聊天记录中，请务必使用 7 天有效期，并在部署完成后立刻 Revoke。不要发送你的 GitHub 密码、邮箱验证码或恢复码。

### 3. 部署与撤销

```powershell
cd line-dog-ledger
$env:GITHUB_TOKEN = "github_pat_xxx"
node scripts/deploy-github.mjs --owner <你的用户名> --repo line-dog-ledger
Remove-Item Env:GITHUB_TOKEN
```

成功后访问 `https://<你的用户名>.github.io/line-dog-ledger/`。最后回到 <https://github.com/settings/tokens?type=beta> 撤销该 Token。

如果 Pages 权限不足，脚本会提示你在仓库 **Settings → Pages** 手动选择 `main` + `/ (root)`。

---

## 文档

- [使用说明：第一次使用、每天记账、共享、备份、排错](docs/使用说明.md)
- [GitHub Pages 部署（含 Token 详细填写）](docs/GitHub-Pages部署.md)
- [数据模型与预算/合并算法](docs/数据与算法.md)
- [测试报告](docs/测试报告.md)

---

## 已知边界

- 纯本地应用，**没有云端自动同步**；共享依赖双方手动导出、导入文件。
- 同一账号（同一个浏览器站点）多标签页同时操作可能互相覆盖内存状态；请避免多标签同时编辑。
- 浏览器清理站点数据会删除 IndexedDB，必须靠备份恢复。
- 共享密码无法找回；密码提示不是密码本身。
- 删除分类采用归档，历史消费仍会出现在统计中，以保证账目不丢失。
- 月末结转默认关闭；开启后只转上月**正结余**，负结余不回滚到下月。
- 预算起始日默认从月初开始；如果月中启用，请在月度预算里选择“自定义起始日”。起始日前的消费仍计入月度统计，但不参与每日结转。
- 付款人选择已移除；旧记录中的 me / partner / shared 保留并按历史统计展示，新记录统一为“未指定”，不再要求选择。
- E2E 覆盖 Chromium 内核；未在 iOS Safari、微信内置浏览器上做自动化测试。

---

**数据是你们的，程序只是工具。**  
如果这个小小账本能帮你们少一点“钱花哪了”的争执，多一点一起规划未来的时刻，它就值得。

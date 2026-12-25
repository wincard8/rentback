# RentBack — SOL 子账户租金回收

> 非托管 · 支持 SPL Token / Token-2022 · 烧毁余额并关闭 · 自动分批签名

**在线访问：** https://wincard8.github.io/rentback/  
**源码仓库：** https://github.com/wincard8/rentback

![RentBack 首页](docs/preview.png)

## 它做什么

Solana 钱包名下的每一个 SPL 代币账户（ATA / 代币子账户）都会锁定一笔租金；主网上普通代币账户约为
**0.00203928 SOL**。不再使用的空账户可以直接关闭，租金退回钱包。账户里仍有余额时，需要先烧毁余额，
再关闭账户。

RentBack 是一个纯前端、非托管的网页工具：

1. 连接 Solana 钱包（Phantom、Solflare、Backpack、Glow，以及通过 Wallet Standard 自动发现的钱包）。
2. 自动扫描钱包名下的全部 **SPL Token** 与 **Token-2022** 代币子账户。
3. 默认只选中空账户，一键关闭并回收租金。
4. 需要清理有余额的账户时，点击“全选可关闭”或手动勾选，在确认窗口中确认烧毁后再关闭。
5. 交易按大小自动分批，由你的钱包逐批签名，租金和 wSOL 解包金额退回同一个钱包。

页面不会接触私钥。所有交易都在浏览器中构建，只有你在钱包中确认后才会广播。

## 功能

- **全量扫描**：SPL Token 与 Token-2022 两个代币程序，读取余额、租金、关闭权限、冻结状态与原生 wSOL 余额。
- **安全默认值**：只自动选中余额为零、可直接关闭的账户。
- **烧毁保险栓**：选择有余额账户后，确认窗口必须手动勾选“理解不可逆”才能继续；疑似 NFT 会额外提醒。
- **wSOL 解包**：wSOL 账户不会被烧毁，关闭时会自动解包为 SOL 并返还。
- **SOL ⇄ wSOL**：页面内提供包装/解包面板。可以把任意 SOL 金额包装为 wSOL；也可以一键解包全部 wSOL，
  同时关闭 wSOL 关联账户并回收其租金。
- **执行前复核**：签名前再次读取链上状态，任何所选账户的余额 / 关闭权限发生变化时中止，避免误烧。
- **分批签名**：按交易字节数自动拆分，避免超过 Solana 的 1232 字节限制。
- **RPC 自定义**：内置公共节点预设，也可以填入 Helius、QuickNode 等自定义 RPC，并自动识别主网 / 开发网。
- **优先费可调**：默认 `20,000 microLamports/CU`，确认窗口中展示预估网络费。
- **代币识别**：主网通过 Jupiter Token API 获取名称、图标与参考价格，失败时回退到 Mint 地址。
- **交易浏览器链接**：结果窗口可直接跳转查看每笔交易。
- **移动端适配**：窄屏下响应式布局，表格支持横向滑动。

## 快速开始

环境要求：**Node.js >= 20.19**（Vite 7 的要求）与 **pnpm**。

```bash
pnpm install
pnpm dev
```

打开终端提示的本地地址（默认 `http://127.0.0.1:5173/`）。

生产构建与预览：

```bash
pnpm build
pnpm preview
```

GitHub Pages 静态站点构建（输出到 `docs/`，保留 README 使用的 `docs/preview.png`）：

```bash
pnpm build:pages
```

在线版本从 `main` 分支的 `docs/` 目录发布，静态资源使用相对路径，因此可以直接放在
`https://<user>.github.io/rentback/` 子路径下。

Windows 下也可以直接双击 [`start.cmd`](start.cmd)：脚本优先使用当前 DSH 自带的 Node/pnpm 运行时，
找不到时回退到系统已安装的 `pnpm`。需要停止服务时，双击 [`stop.cmd`](stop.cmd)；它会结束监听
5173（开发）或 4173（预览）的 Node/Vite 进程。

## 使用说明

### 1. 连接钱包

点击右上角或首页的“连接钱包”，选择钱包并在扩展中确认。连接后会自动开始扫描。

### 2. 查看扫描结果

- 首页卡片展示可回收租金总额、可关闭账户数和钱包 SOL 余额。
- “代币子账户”表格支持按全部 / 空账户 / 含余额 / wSOL / 不可关闭筛选，也支持按代币、Mint 或账户地址搜索。
- 默认只选中空账户。鼠标悬停在有余额账户的勾选框上会提示“选择后将烧毁该账户的代币余额”。

### 3. 关闭并回收

- 空账户：底部操作条显示“回收租金”，点击后核对确认窗口并签名即可。
- 有余额账户：底部操作条会变为红色“烧毁并关闭”。确认窗口中会列出将被烧毁的代币和数量，
  必须勾选确认后按钮才会启用。
- wSOL：关闭后会解包为 SOL，按 SOL 返还，不涉及烧毁。

### 4. 分批确认

交易较多时会拆成多笔。每一笔都会单独请求钱包签名；请逐笔确认，不要关闭用于签名的钱包弹窗。

### 5. SOL ⇄ wSOL 包装与解包

- 扫描完成后，在“SOL ⇄ wSOL”面板的左侧输入要包装的 SOL 数量，点击“包装为 wSOL”并在钱包中确认。
  第一次包装会自动创建 wSOL 关联账户（ATA），因此需要额外支付该账户的租金；解包时会返还。
- 右侧显示当前 wSOL 关联账户余额。点击“解包全部为 SOL”会关闭该 ATA，把全部 wSOL 和账户租金一并转回 SOL。
  原生 wSOL 账户只支持整体解包，不能只解包其中一部分。
- 如果钱包里还有额外的 wSOL 账户（非 ATA），可以继续在下方子账户列表中单独关闭并回收。
- 包装和解包都会显示预估网络费；金额不足、需要创建 ATA 或余额不足时，按钮会禁用并给出提示。

## 处理规则与限制

满足以下条件的代币账户才可处理：

- 账户所有者是当前钱包；
- 关闭权限为空（默认属于所有者）或等于当前钱包；
- 账户已初始化；
- 有余额时账户未被冻结（冻结且余额非零的账户需要发行方先解冻）。

其他限制：

- 本工具只处理 **代币子账户**，不处理质押账户、程序账户、多重签名账户或其他非代币账户。
- Token-2022 的基础账户（包括常见扩展）已支持；某些扩展可能对烧毁/关闭有额外限制，此时交易预检会失败并报错。
- 疑似 NFT 也是代币账户。如果你选中了它，余额会被烧毁。请务必确认该 NFT 不再需要。
- 烧毁余额和关闭账户都是不可逆操作；已经关闭的账户无法恢复。
- 本工具不是审计过的金融产品，请自行核对交易内容并承担使用风险。

## RPC、隐私与第三方服务

- 默认 RPC 为 `https://moltnode.ag/solana`（免 Key 公共网关），可能限流。**正式使用建议换成自己的
  Helius / QuickNode 等 RPC**，在右上角网络按钮或设置按钮中修改。
- RPC 地址与优先费只保存在当前浏览器的 `localStorage` 中，不会发送到本项目的服务器。
- 页面会把 RPC 请求发送到你配置的节点。主网模式下，为了显示代币名称 / 图标 / 参考价格，会把 Mint 地址发送给
  Jupiter Token API（`lite-api.jup.ag`）。如果介意，可以只使用自己信任的 RPC，并自行评估是否接受该元数据请求。
- 页面没有自有后端，没有分析脚本，也不会上传私钥或助记词。
- 交易由你的钱包签名；页面无法代替你签名，也无法在未确认的情况下发送交易。

## 技术栈

- Vite 7 + React 18 + TypeScript
- `@solana/web3.js` 1.99、`@solana/spl-token` 0.4
- Solana Wallet Adapter（Phantom / Solflare / Backpack / Glow）与 Wallet Standard
- `lucide-react` 图标、`vite-plugin-node-polyfills`

关键实现：

- [`src/lib/solana.ts`](src/lib/solana.ts)：RPC 扫描、Token-2022 / SPL Token 解析、交易打包与费用计算。
- [`src/lib/execute.ts`](src/lib/execute.ts)：执行前复核、逐批签名 / 发送 / 确认、错误处理。
- [`src/lib/wrap.ts`](src/lib/wrap.ts)：SOL 包装为 wSOL、wSOL 解包与账户关闭逻辑。
- [`src/hooks/useTokenScan.ts`](src/hooks/useTokenScan.ts)：扫描状态与代币元数据加载。
- [`src/components/FlowModal.tsx`](src/components/FlowModal.tsx)：确认、进度与结果窗口。
- [`src/components/AccountsPanel.tsx`](src/components/AccountsPanel.tsx)：账户表格、筛选与批量选择。
- [`src/components/WrapPanel.tsx`](src/components/WrapPanel.tsx)：SOL ⇄ wSOL 面板。

## 已验证

- `tsc --noEmit` 与 `vite build` 通过。
- 浏览器端使用注入的 Phantom 测试提供器连接钱包，成功扫描一个主网钱包的 26 个代币子账户（包含 SPL Token 与
  Token-2022），并验证了默认空账户选择、烧毁确认窗口和设置窗口。
- Devnet 真实闭环测试：使用一个生成的开发网钱包创建 4 个子账户——有余额 SPL、空 SPL、有余额 Token-2022、
  有余额 wSOL——通过本项目的 `executeBurnClose` 在一笔交易中完成烧毁、解包和关闭。交易确认成功，4 个账户
  全部清除。交易：
  [`2bnGCoX3wr7tPERKvDJuTUyND68pNE9sS16orx3MCPVb5L87DtRS4dsw2omtSZfhtv7Sfz8FwhnMUVwaTvqGGdBe`](https://explorer.solana.com/tx/2bnGCoX3wr7tPERKvDJuTUyND68pNE9sS16orx3MCPVb5L87DtRS4dsw2omtSZfhtv7Sfz8FwhnMUVwaTvqGGdBe?cluster=devnet)
  （Devnet）。
- Devnet SOL ⇄ wSOL 测试：首次包装自动创建 wSOL ATA，随后追加包装；最后一次解包关闭 ATA。三次交易均确认成功，
  解包时同时收回了 wSOL 余额和账户租金。
- 页面端到端测试：在 Devnet 模式下使用注入的测试钱包，通过页面的“SOL ⇄ wSOL”面板包装 0.002 SOL，
  再点击“解包全部为 SOL”；两次交易均由页面发起并确认成功，面板余额和钱包余额正确刷新。
- 主网只进行了只读扫描与交易打包测试，没有在真实主网资金上执行烧毁。首次使用建议先用不常用的小额钱包或在
  Devnet 上验证。

## 免责声明

RentBack 按“现状”提供，不构成任何财务、投资或安全建议。请自行确认所选账户、余额与网络。烧毁代币余额和关闭
账户均不可撤销。

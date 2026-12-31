# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-28 · 人脸检测完成或超时且至少有一个框之后，两个导出按钮和处理流程才可用；检测期间允许手工画框、删框，检测完成前不许导出。 — owner's words: "检测中允许手工画框删框，但两个导出按钮与处理器均等检测完成或超时、且至少有框后才可用。……打码完成后才允许导出，避免漏掉仍在识别的脸或误存旧图。" — examples, not rules: 异步 PNG、JPG 导出; 文件名; 失败可重试 — why: 打码完成后才导出，避免漏掉仍在识别的脸或误存旧图。 (from owner)
- 2026-12-28 · 导出按当前手框与自动框合并的遮罩执行（原图视图同样），检测完成前不留旧画布兜底；换图、重置、改框或改强度时立即丢弃旧的检测结果；扫描失败或超时后仍保留手动画框导出。 — owner's words: "按当前手框与自动框合并遮罩导出，原图视图也一样，切勿使用旧画布兜底。编码时换图、重置、改框或改强度即丢弃旧结果。保留扫描失败或超时后的手动画框导出。" — examples, not rules: 原图视图 — why: 保证导出的遮罩始终对应访客当前看到的框和图，不用过期的结果。 (from owner)
- 2026-12-27 · The Face Blur tool keeps local, in-browser processing with local models, anonymous download, and the current pricing and paid-tier styling unchanged. — owner's words: "保留本地处理、模型、匿名下载、价格、登录、权益和本版定价样式。" — why: The operator wants the fix done narrowly in the current version without touching the product's local-processing and pricing decisions. (from owner)
- 2026-12-27 · 修复并保持导出保护：自动人脸检测、手框打码与原图对比都要受保护，没有选区或删除最后一个框时不允许导出；保持本地处理、原分辨率导出（PNG/JPG）与25 MiB上限及原有权益。 — owner's words: "修复自动人脸检测、手框打码和原图对比时的导出保护。无框或移除最后一框时不导出。以原PNG手框样例验证选区内变、外边界不变，并确认PNG和JPG原分辨率及25 MiB上限，保留本地处理和原权益。" — examples, not rules: 自动人脸检测; 手框打码; 原图对比; 原PNG手框样例 — why: 导出保护逻辑有缺陷，需要修复并以原PNG手框样例验证选区内变化、外边界不变。 (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-31 · QA keeps finding: commerce:site-payment-redirect: the buyer stayed on the pricing page instead of reaching Stripe's hosted checkout (HTTP 200) — Trace the selected buy control, its sign-in return and the response that ke — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_40697355-dc3)
- 2026-12-29 · QA keeps finding: route-1:jtbd-e2e-failed:file-transform:local-face-blur:success state reached but the output surface is empty — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_e5855b50-a3e-infra-qa)

## Lessons
- 2026-12-23 · 首页渲染在本阶段被 owner_browser_unavailable:cloud_browser_held 拦住（三次尝试），渲染不是设计问题；下轮直接重试 render_draft，草稿（H1 已改为批准标题 "Blur face online — free, no upload"）保留在工具中。 — why: 站长本月 Cloudflare 浏览器额度用尽且站点 runner 不可用，工具明确指示"carry on with check_design and look_at_reference"，设计文档已 passes:true。 (from run_24c4b41d-417-design)

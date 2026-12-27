# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-27 · 修复并保持导出保护：自动人脸检测、手框打码与原图对比都要受保护，没有选区或删除最后一个框时不允许导出；保持本地处理、原分辨率导出（PNG/JPG）与25 MiB上限及原有权益。 — owner's words: "修复自动人脸检测、手框打码和原图对比时的导出保护。无框或移除最后一框时不导出。以原PNG手框样例验证选区内变、外边界不变，并确认PNG和JPG原分辨率及25 MiB上限，保留本地处理和原权益。" — examples, not rules: 自动人脸检测; 手框打码; 原图对比; 原PNG手框样例 — why: 导出保护逻辑有缺陷，需要修复并以原PNG手框样例验证选区内变化、外边界不变。 (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
_(none yet)_

## Lessons
- 2026-12-23 · 首页渲染在本阶段被 owner_browser_unavailable:cloud_browser_held 拦住（三次尝试），渲染不是设计问题；下轮直接重试 render_draft，草稿（H1 已改为批准标题 "Blur face online — free, no upload"）保留在工具中。 — why: 站长本月 Cloudflare 浏览器额度用尽且站点 runner 不可用，工具明确指示"carry on with check_design and look_at_reference"，设计文档已 passes:true。 (from run_24c4b41d-417-design)

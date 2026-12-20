# 实现状态

更新时间：2026-12-20

| 里程碑 | 状态 | 证据 |
|---|---|---|
| M0 能力探测 + 空壳 | ✅ | 真实 DSH Web 面板可见；16 会话枚举；RA preset 创建；probe 全绿 |
| M1 项目数据 + 画布只读 | ✅ | ProjectStore/SessionReader/lineage/brief/tree/context；13 tracked/3 untracked |
| M2 RA 会话 + 继续 | ✅ | 真实 RA 调 4 工具；route 提议确认；目标收到 prompt |
| M3 分叉 + 新建 | ✅ | atSeq 16 fork；sidecar lineage；子节点挂父下；新建首条=任务 |
| M4 模式/权限 + 自动 | ✅ | 真实 `/plan`/permission set；真实 auto route；auto ask 三策略（keep/suggest/decide） |
| M5 停止/恢复 + 压缩 | ✅ | 父停子根/恢复回挂；真实 import 会话 36.6k→24.3k；会话索引勾选批量索引 |
| M6 增量/旁路/标题/历史 | ✅ | turn/end 按日志 revision 刷新；brief 每会话串行去重；sidecar 标题；派发历史 |
| M7 真实集成 + UI 打磨 | ✅ | 真实 DSH 0.2.2 Web；light/dark；窄屏；手动派发；两列会话索引；环形上下文 |
| M8 验收 + 文档 | ✅ | `npm test` 90、README/API/ACCEPTANCE/STATUS 与代码一致 |
| M9 审查修复 | ✅ | 缓存新鲜度、幂等派发、fail-closed、工具白名单、跨进程锁、脱敏、性能清理 |
| M10 索引确认/手动派发/工作区归属 | ✅ | 索引确认卡、手动派发直发、换目标/重新判断/取消任务、workspaceId 创建与迁移、会话索引两列 |
| M11 代码审查修复 | ✅ | 并发摘要串行化、ask 仅在变化时写 settings、raMode 不覆盖用户修改、换目标仅 route/fork、死代码清理、文档同步 |
| M12 画布展示会话轮次 | ✅ | 设置 `showTurns`（默认关闭、按项目持久化）；会话节点下方（横向时右侧）只读轮次节点（Tn + 提问截断 + 时间）；有界网格带（8 列/12 行）与 100 轮适配；点击高亮跨轮询保留；搜索可定位轮次；单测 + UI `16-turns` |
| M13 DSH 0.3.0-rc.3 适配 | ✅ | `engines.dsh` `>=0.3.0-rc.3 <0.4.0-0`、`engines.node` 对齐 DSH；Router preset 挂 `@deepseek-ai/dsh-tool-registry-native` + `allow` 四个 `ra_*`（过滤 `cua_run_code`）；`tools.getAll` / `ctx.on('tools/change')`；`ctx.modelController.catalog()`；`debugAgent`/probe/测试假宿主同步；真实 0.3.0-rc.3 UI 验收与 profile 重新启用通过 |
| M14 上下文占用对齐 + 设置左右布局 | ✅ | `context` 只读 `contextPressure`（`projectedTokens ?? pressureTokens`，四舍五入并封顶 100%；缺失为未知，不用日志 usage 兜底）；设置 620px 宽左右行布局（左标签 + 短说明，右控件，7 行），文案精简；单测 104 + UI 设置断言通过 |
| M15 画布轮次链 + 设置菜单/思考强度 | ✅ | `showTurns` 开启后立即为每个会话在画布上绘制已完成轮次的直线链（`TurnNode`、`normalizeTurns`；纵向下方/横向右侧，不换行不分叉，分叉子会话排在父链后；未选中也显示、不再有独立时间轴面板）；点击仅高亮并跨轮询保留；搜索保持所属会话与整条链亮起并定位轮次；去除运行中呼吸动画；空白单击取消选中且拖动不误触；设置改为 760×560 固定高度菜单左右布局（显示 / 模型 / 行为 / 会话索引），控件列收窄为 210px，模型可选思考强度并传入 RA/索引/新会话；会话索引列表上方有工作区下拉筛选，按工作区分组并兼容旧 Host 合成，可跨工作区勾选并应用；单测 107 + UI 验收通过（0.3.0） |
| M16 时间轴布局 + 附件 + 提示词 + 视觉统一 | ✅ | `showTurns` 改为时间轴泳道（会话/最新轮次共享前沿、旧→新排序、gutter 分叉边、全局/单会话收起且不移动卡片）；提案信息块深浅色 ≥ 4.5 对比度；设置新增「提示词」持久化 `routerPrompt`；`/api/router/upload` + 输入区附件 chips + RA/目标双 receipt 转发 + 仅附件发送 + 清理；全界面去边框改内外阴影、原生 title 归零、自定义 `Tip` 支持上下翻转；单测 115 + UI 浅/深色验收通过（真实 DSH 0.3.0-rc.4） |

## 测试

```text
npm test        115 pass
npm run test:ui UI acceptance passed（浅色 + DSH_RA_UI_FORCE_DARK=1 深色）
npm run check   build + test
```

## 当前限制

见 `README.md` 的“已知限制”和 `docs/ACCEPTANCE.md` 的“未覆盖/环境限制”。

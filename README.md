# 案轴 CaseAxis · 律师工作台

## 交付内容

- `app/`、`components/`、`lib/` 是 Next.js、React、TypeScript 前端
- `delivery/案轴-律师工作台.html` 是可双击打开的离线演示
- `docs/01-项目分析与页面结构.md` 是项目内容、结构和知识点分析
- `docs/02-后端协作契约.md` 是前端模块接口、字段和状态契约
- `docs/03-后端开发基线与联调计划.md` 是 Phase 0、M1 和后续联调计划
- `docs/04-本轮实现与验收.md` 是本轮代码实现、测试结果和生产边界
- `docs/05-产品流程与证据数据知识体系.md` 是产品流程、数据类型、解析、视频、存储和证据打包知识体系
- `docs/06-Agent-Kin-MCP上下文记忆与运行可靠性.md` 是 Agent、Kin/MCP、上下文、记忆、故障恢复和成本治理知识体系
- `docs/07-PRD上线准备度报告对照核查.md` 是用户评审报告与当前代码状态的逐项对照及本轮修订记录
- `server/` 是 Fastify + TypeScript 后端基础实现

## 前端运行

```powershell
npm install
npm run dev
```

开发地址默认是 `http://localhost:3000`。生产构建使用 `npm run build`，离线文件使用 `npm run offline`。

## 后端运行

```powershell
npm run server:dev
npm run server:check
npm run server:test
```

后端默认地址是 `http://127.0.0.1:4100`。开发态种子用户密码统一为 `demo-password`。

本地依赖可以使用：

```powershell
docker compose -f server/docker-compose.yml up -d
```

Windows 未安装 Docker 时，可以安装 PostgreSQL 16，并使用项目约定的 `54329` 端口。数据库验收测试使用受 RLS 约束的运行时角色，迁移使用独立的管理员连接。

```powershell
$env:CASEAXIS_DATABASE_URL = 'postgres://caseaxis_runtime:caseaxis-runtime-secret@127.0.0.1:54329/caseaxis'
$env:CASEAXIS_MIGRATION_DATABASE_URL = 'postgres://postgres:<管理员密码>@127.0.0.1:54329/caseaxis'
$env:CASEAXIS_TEST_DATABASE_URL = 'postgres://caseaxis_runtime:caseaxis-runtime-secret@127.0.0.1:54329/caseaxis_test'
npm run server:test
```

首次运行会按 `server/migrations` 的文件名顺序创建表、租户 RLS 策略和 `caseaxis_runtime` 角色。不要把超级用户连接配置为生产运行时连接。

## 当前边界

案件、人员、金额、材料和活动包含虚构样例。前端默认仍是离线演示模式，设置 `NEXT_PUBLIC_CASEAXIS_API_MODE=live` 后使用 Bearer JWT 连接后端事实源。后端提供开发态 JWT、案件、当事人与目标、材料上传审核、事实、任务、风险、快照、异步 jobs、outbox、审计、SSE 工作台事件、Agent 授权、法律复核、策略审批、文书发布、部门、客户受限提交和 mock mining agent。

`lib/api.ts` 与 `lib/live-store.ts` 已提供静态前端的 demo/live API 适配，包含 Bearer 令牌生命周期、401 刷新、幂等键、If-Match、job 轮询、工作台 SSE 断线重连和字段映射。案件信息、生命周期、事实、材料审核/更正、任务、风险、挖掘任务、Agent 授权、法律复核、策略审批和文书发布已接入 live 写操作。

PostgreSQL、Redis/BullMQ、S3 兼容对象存储和 worker 适配已提供代码与迁移。当前后端测试包含真实 PostgreSQL、Redis/BullMQ 和本地 S3rver 验收。当前环境 MinIO 镜像拉取失败，因此没有把 MinIO 容器结果写成已验收。不能把本地示例状态或 mock 分析当成生产数据或法律结论。

## Figma

已创建文件 [案轴 CaseAxis · 律师工作台](https://www.figma.com/design/Im3wBaY3pPm5jFHMSdOaIH)，其中包含工作台捕获节点 `1:2`。

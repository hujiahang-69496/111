# CaseAxis API

案轴律师工作台的后端实现，当前覆盖 P0 底座与 M1 业务接口。运行时默认使用 PostgreSQL 事实源，自动化测试可使用内存仓储。

## 运行

```powershell
npm run server:dev
```

服务默认监听 `http://127.0.0.1:4100`。

开发种子用户使用 `demo-password`，例如：

```text
chen@example.local
lin@example.local
xu@example.local
zhou@example.local
lu@example.local
cheng@example.local
client@example.local
```

## 验证

```powershell
npm run server:check
npm run server:test
```

## 本地依赖

```powershell
docker compose -f server/docker-compose.yml up -d
```

数据库迁移文件位于 `server/migrations`，OpenAPI 契约位于 `server/openapi/openapi.yaml`。

## P0 持久化与队列配置

- `CASEAXIS_STORE`：默认 `postgres`，设为 `memory` 可切回内存仓储（测试默认路径）。
- `CASEAXIS_DATABASE_URL`：开发环境默认 `postgres://caseaxis:caseaxis@127.0.0.1:54329/caseaxis`，生产环境必须显式设置为运行时数据库连接。
- `CASEAXIS_MIGRATION_DATABASE_URL`：生产环境必须显式设置为具备迁移权限的独立数据库连接，运行时账号仍需使用不具备 `SUPERUSER` 或 `BYPASSRLS` 的角色。
- `CASEAXIS_QUEUE`：`local`（默认，API 进程内执行任务）或 `redis`（独立 worker 进程执行）。
- `CASEAXIS_REDIS_URL`：默认 `redis://127.0.0.1:63799`，供 BullMQ 队列与 outbox 投递使用。
- `CASEAXIS_CORS_ORIGIN`：逗号分隔的允许来源，默认 `http://127.0.0.1:3000,http://localhost:3000`。
- `CASEAXIS_TEST_DATABASE_URL`：持久化验收测试库，默认 `postgres://caseaxis:caseaxis@127.0.0.1:54329/caseaxis_test`。

无 Docker 或 PostgreSQL 时可运行内存演示服务

```powershell
npm run server:dev:memory
```

迁移按文件名顺序执行。`009`、`013`、`017` 启用租户 RLS，`014` 保存对象存储 multipart 标识，`016` 增加部门和客户受限提交模型。生产运行时必须使用 `caseaxis_runtime`，不能使用超级用户或 `BYPASSRLS` 角色。

写请求在串行化数据库事务中提交：业务表、`audit_events`、`outbox_events` 同事务落库；失败时内存工作集与数据库一并回滚。`OutboxDispatcher` 通过 `FOR UPDATE SKIP LOCKED` 投递未发布事件，投递成功后标记 `published_at`（至少一次投递语义）。`npm run server:worker` 启动独立 worker，接入 Redis/BullMQ；Redis 不可用时自动降级为 PostgreSQL 轮询。

前端 `NEXT_PUBLIC_CASEAXIS_API_MODE=live` 时连接 `/v1` 接口并从服务端加载 Store 视图模型，不再使用 `sessionStorage` 与演示数据。挖掘配置已接入真实 `MINING_RUN` job，任务完成后会重新加载工作台数据。

## 当前已实现的联调约束

- Bearer JWT 登录、刷新令牌轮换、刷新令牌撤销和基础登录失败限流。
- `If-Match` 乐观锁统一返回 `412 VERSION_CONFLICT`，响应携带 `current_version`。
- `Idempotency-Key` 作用域为租户、用户、方法和 URL。相同参数重放原状态码和响应，不同参数返回 `409 IDEMPOTENCY_KEY_REUSED`。
- 上传会话要求分片编号连续、分片大小符合会话预期，缺失分片在完成时返回 `UPLOAD_PARTS_MISSING`。
- 任务列表、案件审计和工作台数据都会先按当前用户的案件成员关系过滤，越权资源使用 404 掩码。
- 案件争议焦点、材料更正级联、事实审核、风险复核、任务流转和挖掘预检均写入审计事件和 outbox 事件。
- Agent 授权提供创建、查询、撤销接口。授权绑定案件、材料、工具、敏感级别和预算，撤销会取消排队或运行中的相关任务，并写入 `agent.denied` 审计与 outbox 事件。
- Worker 执行挖掘任务前会重校验租户、案件、快照、授权状态、授权材料、工具和预算。授权过期、撤销或范围不匹配会取消任务并阻断写回。
- `/v1/cases/:caseId/mining-runs/latest` 提供当前案件最近挖掘任务状态，`/v1/workbench/stream` 支持 `cursor` 游标、activity 事件和断线后继续补发。
- 审计事件按租户追加 `previous_hash`/`chain_hash` 连续性字段，`/v1/cases/:caseId/audit-events/verify` 可校验当前租户的链完整性。
- `lib/api.ts` 提供静态前端的 `demo/live` API 适配基础，包含令牌存储、401 刷新、幂等键、If-Match 和 job 轮询。
- 对象存储配置 `CASEAXIS_S3_BUCKET` 后，上传接口接受 `application/octet-stream` 真实分片，服务端复算每片 SHA-256，使用 S3 multipart 完成合并，并提供带有效期的内部下载 URL。未配置 S3 时保留演示模式的 JSON 分片登记路径。
- 当前解析门禁只把 `TXT` 和 `PDF_TEXT` 视为确定性文本解析。`DOCX`、图片、音频、视频和未知格式在没有真实解析引擎时统一进入 `MANUAL_REVIEW`，不会被标记为解析成功。
- `CLIENT_SHARE` 和 `COURT_SUBMISSION` 证据包必须逐份材料显式开启外发权限，T4 材料始终拒绝外发，T2 及以上材料的定位和引文经过版本化规则脱敏。
- `CASEAXIS_DATA_KEYS_JSON` 与 `CASEAXIS_ACTIVE_DATA_KEY_ID` 提供本地密钥环和轮换语义。S3 默认使用 AES256 服务端加密，配置 `CASEAXIS_S3_SSE=aws:kms` 时使用 KMS key id。
- `GET /v1/cases/:caseId/ai-metrics` 返回 provider、Token 用量、耗时和拒绝统计。`server/evals/agent-eval.json` 是确定性 mock provider 的回归夹具，不代表真实模型质量评测。
- `ORG_ADMIN` 可以管理部门和成员，`CLIENT` 只能访问被授予的案件并提交受限说明，案件团队通过审核接口改变提交状态。

备份与恢复检查使用 `npm run server:backup` 和 `npm run server:verify-backup -- backups/<file>.dump`。对象存储需要使用供应商版本化、跨区域复制或等价备份策略，数据库 dump 不包含对象内容。

异步 job 以 `jobs` 表为事实源，API 本地模式使用定时调度，独立 worker 使用 Redis/BullMQ，Redis 不可用时回退 PostgreSQL 轮询。所有执行器共用租约、重试、退避和授权重校验逻辑。

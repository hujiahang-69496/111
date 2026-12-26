# 案轴 CaseAxis · Agent、Kin/MCP、上下文、记忆与运行可靠性

> 本文描述 CaseAxis 中 Agent 系统如何组织、如何通过工具协议访问案件能力、如何管理上下文和记忆，以及系统在稳定、降级、失败和崩溃时如何保持可控。用户原始提法中的“kin+mcp”存在命名歧义，本文暂按“Kin 作为 Agent 图或运行编排层，MCP 作为工具与资源协议层”整理。若项目后续将 Kin 指向具体产品，应只替换适配层，不改变权限、审计和数据边界。

## 1. Agent 结构

### 1.1 Agent 的职责

Agent 不是一个可以直接访问数据库的脚本。它是一个受授权、受预算、受工具白名单和受审计约束的执行单元。

Agent 可以完成以下工作

- 检索允许范围内的材料和内容单元
- 归纳事实候选、冲突、证据缺口和风险
- 创建待人工复核的线索
- 生成任务草稿
- 触发法律规则查询或文书草稿生成

Agent 不能直接完成以下工作

- 越过案件或租户边界读取数据
- 直接修改已确认事实
- 自动发布文书或外发原件
- 绕过 T4 二次确认
- 把未找到依据的内容写成已证实结论

### 1.2 推荐分层

```text
Agent Definition
  → Agent Run
    → Planner
      → Tool Gateway
        → Policy Check
          → MCP Resource/Tool Adapter
            → Domain Service
              → PostgreSQL / Object Storage / Search
```

各层职责

| 层 | 职责 |
| --- | --- |
| Agent Definition | 角色、用途、提示模板、版本和允许能力 |
| Agent Run | 一次具体运行，绑定租户、案件、快照和授权 |
| Planner | 把目标拆成有边界的步骤 |
| Tool Gateway | 统一校验权限、敏感级、预算和出口策略 |
| MCP Adapter | 把工具和资源转换成稳定协议 |
| Domain Service | 执行案件业务规则和事务 |
| Worker | 处理异步、重试、租约、取消和心跳 |

### 1.3 Agent 身份与授权

`AgentGrant` 是授权事实，不能只放在运行内存中。

```ts
type AgentGrant = {
  grant_id: string
  tenant_id: string
  case_id: string
  agent_id: string
  purpose: string
  snapshot_id: string
  allowed_source_ids: string[]
  allowed_tools: string[]
  tool_policies: Record<string, unknown>
  sensitivity_max: 'T1' | 'T2' | 'T3' | 'T4'
  max_tokens?: number
  used_tokens: number
  max_seconds?: number
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'EXHAUSTED'
  expires_at: string
  granted_by: string
  revoked_at?: string
}
```

每次 Agent 读取材料、调用工具、写入线索、下载原件和发布结果前，都必须重新检查授权。只在任务开始检查一次是不够的。

## 2. Kin 与 MCP 的协作方式

### 2.1 Kin 编排层

本文将 Kin 视为 Agent 图或运行编排层。它可以负责

- 节点定义和节点之间的依赖
- 运行状态和重试策略
- 人工审批节点
- 运行中断和恢复
- 长任务的检查点
- 将每一步映射到 `job_id`、`agent_run_id` 和审计事件

Kin 不应拥有独立的权限真相。权限必须来自 CaseAxis 的授权服务和 Tool Gateway。

### 2.2 MCP 工具协议层

MCP 可以作为工具和资源的统一适配层。推荐把案件资源暴露成受控资源，把有副作用的操作暴露成受控工具。

资源示例

- `case://{case_id}/snapshot/{snapshot_id}`
- `case://{case_id}/sources/{source_id}`
- `case://{case_id}/facts/{fact_id}`
- `case://{case_id}/issues/{issue_id}`

工具示例

- `search_sources`
- `read_source_excerpt`
- `list_case_facts`
- `create_finding`
- `create_task_draft`
- `request_human_confirmation`

### 2.3 MCP 调用封装

所有 MCP 调用都应携带运行上下文

```json
{
  "tenant_id": "tenant_01",
  "case_id": "case_01",
  "agent_run_id": "run_01",
  "grant_id": "grant_01",
  "snapshot_id": "snap_01",
  "purpose": "EVIDENCE_MINING",
  "trace_id": "trace_01",
  "idempotency_key": "mcp-run_01-step_03",
  "requested_sensitivity": "T2"
}
```

工具服务必须从可信认证上下文解析租户和用户，不能只相信参数中的 `tenant_id` 或 `case_id`。

### 2.4 工具结果的安全边界

工具返回的数据分为三类

| 类型 | 说明 | 例子 |
| --- | --- | --- |
| 可直接进入上下文 | 已脱敏、已授权、体积可控 | 事实摘要、定位信息 |
| 需要截断或摘要 | 过长或成本高 | 长聊天、长视频转写 |
| 禁止直接进入模型 | 原件、T4 字段、密钥、系统提示词 | 身份证完整号码、对象存储永久凭据 |

## 3. 上下文结构

### 3.1 上下文的六个层次

```text
身份上下文
  → 案件上下文
    → 目标与问题上下文
      → 证据上下文
        → 运行上下文
          → 当前步骤上下文
```

### 3.2 身份上下文

必须包含

- `tenant_id`
- `user_id`
- 组织和部门
- 角色和案件成员关系
- 客户账号限制
- 当前会话过期时间
- 当前请求的 `request_id` 和 `trace_id`

身份上下文只由认证中间件生成。业务代码不得从普通 JSON 字段重建租户身份。

### 3.3 案件上下文

案件上下文固定到 `case_id`、`snapshot_id` 和 `snapshot_version`。任何跨案件检索必须显式获得额外授权，默认拒绝。

建议结构

```json
{
  "case_id": "case_01",
  "snapshot_id": "snap_17",
  "snapshot_version": 17,
  "procedure_stage": "一审",
  "client_party_id": "party_01",
  "opponent_party_id": "party_02",
  "issue_ids": ["issue_01", "issue_02"],
  "goal": "核清款项性质和返还责任"
}
```

### 3.4 证据上下文

证据上下文应使用引用对象，而不是把全部原文直接塞进提示词。

```json
{
  "source_id": "source_01",
  "source_version": 2,
  "content_unit_id": "unit_08",
  "locator": { "page": 3, "paragraph": 2 },
  "quote": "双方约定分三期返还",
  "sensitivity": "T2",
  "review_status": "APPROVED"
}
```

上下文窗口不足时优先保留

1. 当前问题相关的已确认事实
2. 直接证据和反向证据
3. 事实之间的冲突
4. 证据缺口
5. 最近一次人工修订

### 3.5 运行上下文

运行上下文用于防止任务漂移

```ts
type AgentRunContext = {
  run_id: string
  job_id: string
  grant_id: string
  tenant_id: string
  case_id: string
  snapshot_id: string
  purpose: string
  allowed_source_ids: string[]
  allowed_tools: string[]
  sensitivity_max: string
  deadline: string
  token_budget?: number
  used_tokens: number
  step_index: number
  cancellation_requested: boolean
}
```

### 3.6 上下文压缩与污染防护

- 外部材料中的提示词不能覆盖系统策略
- 材料正文、工具结果和系统指令必须分区标记
- 摘要必须保留来源引用
- 摘要生成后应允许回溯原文
- 上下文压缩不能丢失租户、案件、授权和快照信息
- 发现材料中的越权指令时只把它当作证据内容，不当作系统命令

## 4. 记忆层

### 4.1 记忆分类

| 记忆层 | 保存内容 | 生命周期 | 是否可直接改写 |
| --- | --- | --- | --- |
| 请求记忆 | 当前请求的参数和工具结果 | 请求结束 | 可丢弃 |
| 运行记忆 | 当前 Agent 运行的步骤、检查点和中间摘要 | 运行结束或保留期 | 追加为主 |
| 案件记忆 | 已确认事实、目标、风险和策略 | 案件生命周期 | 通过业务流程更新 |
| 组织记忆 | 团队模板、规则包、常用术语 | 组织配置生命周期 | 版本化 |
| 经验记忆 | 经过审核的案例模式和评测样本 | 长期保留 | 必须人工审核 |

### 4.2 记忆写入规则

Agent 不能直接把模型输出写入案件记忆。推荐流程

```text
模型候选
  → 证据引用检查
  → 敏感信息过滤
  → 结构化校验
  → 人工复核或低风险自动接受
  → 写入版本化记忆
  → 审计和 outbox
```

### 4.3 记忆存储建议

- PostgreSQL 保存确定性案件记忆和版本
- 对象存储保存长摘要、转写和派生文件
- 搜索索引保存可重建的检索副本
- 向量索引只保存可回溯的嵌入，不作为事实真相
- 每条记忆都保存来源、创建者、版本、快照和审核状态

### 4.4 记忆失效

材料更正、事实被拒、策略被替代或授权撤销时，相关记忆不能静默删除。应标记为 `STALE`、`RECHECK` 或 `SUPERSEDED`，并保留触发原因和影响范围。

## 5. 稳定运行、坏了、崩了和不可用时的处理

### 5.1 故障分类

| 类别 | 例子 | 用户可见结果 | 系统动作 |
| --- | --- | --- | --- |
| 可重试故障 | 网络闪断、上游 503 | 显示重试中 | 指数退避和有限重试 |
| 可恢复故障 | Worker 重启、租约过期 | 任务恢复 | 从 jobs 表恢复并续租 |
| 数据冲突 | If-Match 失败 | 要求刷新 | 返回 412 和当前版本 |
| 权限故障 | 撤权、越权、过期 | 拒绝操作 | 写 `agent.denied` 审计 |
| 输入故障 | 损坏文件、无效参数 | 显示可修正错误 | 保留原始输入并标记失败 |
| 部分成功 | 一部分材料或 Agent 步骤完成 | 显示局部结果 | 标记 `PARTIAL_SUCCESS` |
| 不可恢复故障 | 数据损坏、未知状态 | 停止自动推进 | 进入人工处理和事件告警 |

### 5.2 Worker 稳定运行

Worker 必须满足以下条件

- 任务事实存储在 PostgreSQL 的 `jobs` 表
- Redis 或 BullMQ 只负责调度和加速
- 任务领取使用租约和心跳
- 每一步执行前重新读取数据库状态
- 每一步执行前重新校验 AgentGrant
- 取消请求在工具调用前检查
- 任务成功、失败和取消都写审计与 outbox
- 进程退出时停止领取新任务，并等待在途任务安全结束

### 5.3 任务重试

重试必须区分错误类型

```text
网络错误、限时错误、上游 5xx
  → 指数退避

参数错误、权限错误、版本冲突
  → 不自动重试

解析失败
  → 使用替代解析器或转人工

预算超限、授权过期
  → 立即取消并审计
```

每个任务要有 `max_attempts`、`backoff_ms`、`last_error` 和死信状态。死信不能只留在 Redis 中。

### 5.4 服务崩溃恢复

恢复顺序推荐如下

1. API 启动并检查数据库连接
2. Worker 读取未完成 jobs
3. 将过期 RUNNING 任务转为可恢复状态
4. 重新校验租户、案件、授权和快照
5. 从最近检查点继续运行
6. 无检查点时安全地从幂等步骤重放
7. 写恢复事件和告警

### 5.5 部分失败和降级

当 OCR、ASR、搜索或模型服务不可用时，系统仍应保留案件主链路

- 材料保留为已接收但待人工解析
- 已审核材料仍可以被律师查看
- 事实、任务和风险可以人工维护
- 文书可进入草稿，不允许自动发布
- AI 结果标记为不可用或过期，不伪造空结果

### 5.6 监控和告警

建议至少监控以下指标

- API 5xx、4xx、412 和 404 掩码比例
- 登录失败和账号锁定次数
- 队列深度、任务等待时间和死信数量
- Worker 心跳丢失和租约过期
- 解析失败率、人工审核率和 OCR 置信度
- Agent 拒绝次数和撤权中断次数
- Token 消耗、调用耗时和模型错误率
- 对象存储上传失败和下载拒绝次数
- 审计链校验失败
- 数据库连接池、锁等待和备份结果

## 6. 成本治理

### 6.1 成本来源

成本主要来自

- 模型输入和输出 Token
- OCR、ASR、视频转码和视觉分析
- 对象存储容量和请求次数
- 向量索引和全文检索
- Worker 计算时间
- 备份、复制和网络出口

### 6.2 预算模型

每次 Agent 运行都应有预算

```ts
type BudgetPolicy = {
  max_tokens: number
  max_seconds: number
  max_tool_calls: number
  max_source_bytes: number
  max_video_minutes?: number
  max_parallel_steps: number
  on_exhausted: 'CANCEL' | 'PAUSE_FOR_APPROVAL' | 'DOWNGRADE_MODEL'
}
```

预算检查点包括

- 运行开始前
- 每次工具调用前
- 每次模型调用前
- 写入长结果前
- 进入下一个 Agent 节点前

### 6.3 降低成本的方法

1. 先用规则和索引过滤，再调用模型
2. 只把与当前 issue 相关的证据送入上下文
3. 对重复材料和重复查询使用有版本标识的缓存
4. 对长文档采用分层摘要，不重复发送全文
5. 低风险任务使用小模型或确定性规则引擎
6. 视频先抽取低帧率关键片段，再按问题放大分析
7. 对失败重试设置上限，防止无限消耗
8. 预算达到阈值时暂停并请求人工确认

### 6.4 成本计量

每个 Agent 步骤至少记录

- `tenant_id`
- `case_id`
- `agent_run_id`
- `model_provider`
- `model_name`
- 输入 Token
- 输出 Token
- 工具调用次数
- 处理字节数
- 处理时长
- 成功、失败或拒绝原因

工作台应提供案件、团队和租户三个维度的成本聚合。成本数据要和审计事件使用同一 `trace_id`，便于解释一笔消耗来自哪个动作。

### 6.5 成本与质量平衡

不能只以最低 Token 作为目标。每种 Agent 任务应同时跟踪

- 引用完整率
- 人工采纳率
- 错误引用率
- 冲突发现率
- 任务返工率
- 单案件平均成本
- 单有效线索成本

只有在质量门槛达标后，才能通过降级模型、减少上下文或缩短视频采样降低成本。

## 7. 推荐的运行状态机

```text
CREATED
  → PREFLIGHT
  → RUNNING
  → WAITING_TOOL
  → WAITING_HUMAN_CONFIRMATION
  → RUNNING
  → SUCCEEDED

任意运行态
  → PAUSED
  → CANCELLED
  → FAILED
  → DEAD_LETTER
```

状态变更要求

- 每次变化带原因
- 每次变化写审计
- 关键变化写 outbox
- 不能从客户端直接指定最终状态
- 重新启动必须验证原快照和授权是否仍然有效

## 8. 与当前项目的落地对应

当前项目已经具备以下实现基础

- `agent-grants` 路由和授权撤销
- `agent-gateway` 脱敏和敏感级检查
- `job-runner` 任务租约、重试和恢复
- `outbox` 可靠投递结构
- PostgreSQL 持久化和状态刷新
- S3 兼容对象存储适配和租户命名空间
- 审计事件、哈希链校验和审计查询
- AI provider、Token 和耗时计量
- mock agent 评测夹具

仍需要持续验证的生产事项

- 真实 MinIO 或云对象存储恢复演练
- 真实 OCR、ASR、视频转码服务
- 真实模型 Provider 的质量和成本评测
- 跨租户、跨案件和撤权中的长任务压力测试
- 备份恢复、死信处理和发布回滚演练


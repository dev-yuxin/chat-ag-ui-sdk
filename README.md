# chat-ag-ui-sdk

框架无关的 [ag-ui 协议](https://docs.ag-ui.com/introduction) 聊天引擎 SDK。基于官方 [`@ag-ui/client`](https://www.npmjs.com/package/@ag-ui/client) 构建，封装了 SSE 流式请求、事件流解析与消息状态管理，可在任意前端框架（React / Vue / Svelte / 原生 JS 等）中使用。

## 特性

- **框架无关**：以「状态订阅」为核心模型，任意框架都能消费同一个状态源
- **内置 SSE 流式请求**：基于 `@microsoft/fetch-event-source`
- **复用官方事件归约**：内部使用官方 `defaultApplyEvents` 将事件流转换为消息列表
- **完整 TypeScript 类型**：附带类型声明与源码映射
- **支持 Human-in-the-loop**：可回填工具调用参数

## 协议扩展

本项目在 ag-ui 协议基础上额外扩展：

- `timestamp`（所有消息）
- `toolCallName`（仅 `ToolMessage`，可选：结果没有对应 `TOOL_CALL_START` 时为 `undefined`）


这么做是便于前端展示消息的时间以及自定义工具组件的渲染。其余事件、基础类型与内容类型均直接从官方 `@ag-ui/client` 重新导出，行为与官方一致。

## 安装

```bash
pnpm add chat-ag-ui-sdk
```

## 快速上手

```ts
import { ChatEngine } from 'chat-ag-ui-sdk'

const engine = new ChatEngine()
engine.subscribe(state => { ... })  // 任意框架内消费
engine.pushUserMessage(userMessage)
await engine.send(url, payload)
engine.stop()
```

## 状态机

`ChatStatus` 有以下取值，流转顺序通常为：

```
idle ──send()──▶ connecting ──首条消息──▶ streaming ──流结束──▶ idle
──运行时调用stop()停止──▶ stop
──运行时出错──▶ error                                           
```

## API

### `new ChatEngine(options?)`

创建一个引擎实例。

`ChatRequestOptions`：

| 字段             | 类型                                              | 默认值      | 说明                                  |
| ---------------- | ------------------------------------------------- | ----------- | ------------------------------------- |
| `url`            | `string`                                          | `''`        | 默认请求地址；`send()` 未传 url 时使用 |
| `method`         | `'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH'` | `'POST'`    | 请求方法                              |
| `openWhenHidden` | `boolean`                                         | `true`      | 页面隐藏时是否保持连接（SSE）         |
| `credentials`    | `RequestCredentials`                               | `'include'` | 跨域凭证策略                          |
| `headers`        | `Record<string, string>`                          | `{}`        | 附加请求头（会与 `Content-Type` 合并） |

### `getState(): ChatState`

返回当前状态**同一引用**，便于外部框架直接将其代理为响应式数据。

```ts
interface ChatState {
  messages: Message[]
  status: ChatStatus
  threadId: string
}
```

### `subscribe(listener): () => void`

订阅状态变化，返回取消订阅函数。订阅者在状态变化时收到**同一个** `ChatState` 引用。

```ts
type ChatStateListener = (state: ChatState) => void
```

### `setStatus(status: ChatStatus)`

手动设置状态并通知订阅者。

### `pushUserMessage(userMessage: UserMessage)`

向消息列表末尾追加一条用户消息并通知订阅者。

### `setArguments(messageId, toolCallId, argumentsJsonStr)`

修改指定 assistant 消息中某个工具调用的入参，典型用于 Human-in-the-loop 表单提交场景。参数不存在时静默忽略。

### `removeActivity(activityType: string)`

移除所有指定 `activityType` 的 activity 消息；数量有变化时通知订阅者。

### `setMessages(messages: Message[])`

整体替换消息列表并通知订阅者。

### `setThreadId(threadId: string)`

设置线程 id 并通知订阅者。

### `reset()`

终止当前连接、清空消息与线程 id、状态复位为 `idle` 并通知订阅者。

### `send(url, body): Promise<void>`

发起一次对话请求。

- `url`：请求地址；传空字符串时回退到 `options.url`。两者都为空则直接返回。
- `body`：会**原样**序列化为 JSON 请求体发送。SDK **不会**自动把 `threadId` / `messages` 合并进 body，需要调用方自行构造（可从 `getState()` 取）。
- 流式事件经官方 `defaultApplyEvents` 转换为消息，并在产物上补齐 `timestamp` 与 `toolCallName`。
- 若当前状态为 `connecting` 或 `streaming`，会忽略本次调用（避免并发）。
- 连接出错时状态置为 `error`，底层连接会被终止；可结合 `try/catch` 或订阅 `status` 处理错误。

### `stop()`

终止当前 SSE 连接并将状态置为 `stop`（仅当处于 `connecting` / `streaming` 时）。

## 消息类型

所有消息都在官方消息基础上扩展了 `timestamp: number`，`ToolMessage` 额外扩展了可选的 `toolCallName?: string`：

```ts
export type AssistantMessage = _AssistantMessage & { timestamp: number }
export type UserMessage = _UserMessage & { timestamp: number }
export type ToolMessage = _ToolMessage & { timestamp: number; toolCallName?: string }
export type ActivityMessage = _ActivityMessage & { timestamp: number }
export type ReasoningMessage = _ReasoningMessage & { timestamp: number }
export type DeveloperMessage = _DeveloperMessage & { timestamp: number }
export type SystemMessage = _SystemMessage & { timestamp: number }

export type Message =
  | AssistantMessage
  | UserMessage
  | ToolMessage
  | ActivityMessage
  | ReasoningMessage
  | DeveloperMessage
  | SystemMessage
```

## 导出清单

除上述类型外，以下内容直接从官方 `@ag-ui/client` 重新导出，可直接使用：

- **枚举（值导出）**：`EventType`
- **事件类型**：`RunStartedEvent`、`RunFinishedEvent`、`RunErrorEvent`、`StepStartedEvent`、`StepFinishedEvent`、`TextMessageStartEvent`、`TextMessageContentEvent`、`TextMessageEndEvent`、`TextMessageChunkEvent`、`ToolCallStartEvent`、`ToolCallArgsEvent`、`ToolCallEndEvent`、`ToolCallChunkEvent`、`ToolCallResultEvent`、`StateSnapshotEvent`、`StateDeltaEvent`、`MessagesSnapshotEvent`、`ActivitySnapshotEvent`、`ActivityDeltaEvent`、`RawEvent`、`CustomEvent`、`ReasoningStartEvent`、`ReasoningMessageStartEvent`、`ReasoningMessageContentEvent`、`ReasoningMessageEndEvent`、`ReasoningMessageChunkEvent`、`ReasoningEndEvent`、`ReasoningEncryptedValueEvent`、`SubagentStartedEvent`、`SubagentFinishedEvent`、`SubagentErrorEvent`、`BaseEvent`
- **基础类型**：`RunAgentInput`、`ToolCall`、`FunctionCall`、`State`、`Metadata`
- **内容类型**：`ContentPart`、`TextPart`、`ImagePart`、`AudioPart`、`VideoPart`、`DocumentPart`、`PartSource`

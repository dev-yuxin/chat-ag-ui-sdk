// =============================================================================
// agui 协议类型定义
//
// 事件、基础类型、内容类型：直接从官方 @ag-ui/client 导入并重新导出。
// 消息类型：以官方消息类型为基础，额外扩展：
//   - timestamp（所有消息）
//   - toolCallName（仅 ToolMessage，可选：结果没有对应 TOOL_CALL_START 时为 undefined）
// =============================================================================

import type {
  ActivityMessage as _ActivityMessage,
  AssistantMessage as _AssistantMessage,
  DeveloperMessage as _DeveloperMessage,
  ReasoningMessage as _ReasoningMessage,
  SystemMessage as _SystemMessage,
  ToolMessage as _ToolMessage,
  UserMessage as _UserMessage,
  BaseEvent,
} from '@ag-ui/client'

// 枚举（值导出，供 EventType.RUN_STARTED 等使用）
export { EventType } from '@ag-ui/client'

// 官方事件 / 基础 / 内容类型（类型再导出）
export type {
  // 事件
  RunStartedEvent,
  RunFinishedEvent,
  RunErrorEvent,
  StepStartedEvent,
  StepFinishedEvent,
  TextMessageStartEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  TextMessageChunkEvent,
  ToolCallStartEvent,
  ToolCallArgsEvent,
  ToolCallEndEvent,
  ToolCallChunkEvent,
  ToolCallResultEvent,
  StateSnapshotEvent,
  StateDeltaEvent,
  MessagesSnapshotEvent,
  ActivitySnapshotEvent,
  ActivityDeltaEvent,
  RawEvent,
  CustomEvent,
  ReasoningStartEvent,
  ReasoningMessageStartEvent,
  ReasoningMessageContentEvent,
  ReasoningMessageEndEvent,
  ReasoningMessageChunkEvent,
  ReasoningEndEvent,
  ReasoningEncryptedValueEvent,
  SubagentStartedEvent,
  SubagentFinishedEvent,
  SubagentErrorEvent,
  // 基础类型
  RunAgentInput,
  ToolCall,
  FunctionCall,
  State,
  Metadata,
  // 内容类型
  ContentPart,
  TextPart,
  ImagePart,
  AudioPart,
  VideoPart,
  DocumentPart,
  PartSource,
} from '@ag-ui/client'

// =============================================================================
// 扩展消息类型
// =============================================================================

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

export type { BaseEvent }

// =============================================================================
// ChatEngine SDK 运行时状态
// =============================================================================

export type ChatStatus = 'connecting' | 'streaming' | 'idle' | 'stop' | 'error'

export interface ChatState {
  messages: Message[]
  status: ChatStatus
  threadId: string
}

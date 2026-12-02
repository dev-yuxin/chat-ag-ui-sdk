import { Subject } from 'rxjs'
import { defaultApplyEvents } from '@ag-ui/client'
import type { BaseEvent, Message as _Message, RunAgentInput } from '@ag-ui/client'
import type {
  Message,
  AssistantMessage,
  ChatState,
  ChatStatus,
  UserMessage,
} from './types'
import { EventSourceMessage, fetchEventSource } from '@microsoft/fetch-event-source'


/**
 * 状态订阅监听器
 */
export type ChatStateListener = (state: ChatState) => void

export interface ChatRequestOptions {
  url?: string,
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  openWhenHidden?: boolean,
  credentials?: RequestCredentials
  headers?: Record<string, string>
}

/**
 * 框架无关的 chat 引擎
 *
 * 典型用法：
 * const engine = new ChatEngine()
 * engine.subscribe(state => { ... })  // 任意框架内消费
 * engine.pushUserMessage(userMessage)
 * await engine.send(url, payload)
 * engine.stop()
 */
export class ChatEngine {
  private state: ChatState
  private abortController: AbortController | null
  private options: ChatRequestOptions
  private listeners: Set<ChatStateListener>
  private activeEvents: Subject<BaseEvent> | null

  constructor(options: ChatRequestOptions = {}) {
    this.state = {
      messages: [],
      status: 'idle',
      threadId: '',
    }
    this.abortController = null
    this.options = {
      url: options.url || '',
      method: options.method ?? 'POST',
      openWhenHidden: options.openWhenHidden ?? true,
      credentials: options.credentials ?? 'include',
      headers: options.headers ?? {}
    }
    this.listeners = new Set<ChatStateListener>()
    this.activeEvents = null
  }

  /** 获取当前状态（同一引用，方便外部框架直接代理为响应式数据） */
  getState(): ChatState {
    return this.state
  }

  /** 订阅状态变化，返回取消订阅函数 */
  subscribe(listener: ChatStateListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 主动通知所有订阅者 */
  private notify() {
    for (const fn of this.listeners) {
      try {
        fn(this.state)
      } catch (error) {
        console.error('[ChatEngine] subscriber error:', error)
      }
    }
  }

  /** 设置状态 */
  setStatus(status: ChatStatus) {
    this.state.status = status
    this.notify()
  }

  /** 追加用户消息 */
  pushUserMessage(userMessage: UserMessage) {
    this.state.messages.push(userMessage)
    this.notify()
  }

  /** 修改指定 assistant 消息上某个工具调用的入参（典型用于 Human-in-the-loop 表单提交） */
  setArguments(messageId: string, toolCallId: string, argumentsJsonStr: string) {
    const msg = this.state.messages.find((m) => m.id === messageId) as
      | AssistantMessage
      | undefined
    if (!msg) return
    const tc = msg.toolCalls?.find((t) => t.id === toolCallId)
    if (!tc) return
    tc.function.arguments = argumentsJsonStr
    this.notify()
  }

  /** 移除指定 activityType 的所有 activity 消息 */
  removeActivity(activityType: string) {
    const before = this.state.messages.length
    this.state.messages = this.state.messages.filter(
      (msg) => !(msg.role === 'activity' && msg.activityType === activityType)
    )
    if (this.state.messages.length !== before) {
      this.notify()
    }
  }

  /** 替换全部消息 */
  setMessages(messages: Message[]) {
    this.state.messages = messages
    this.notify()
  }

  /** 设置 threadId */
  setThreadId(threadId: string) {
    this.state.threadId = threadId
    this.notify()
  }

  /** 重置 */
  reset() {
    this.abortController?.abort()
    this.activeEvents?.complete()
    this.activeEvents = null
    this.abortController = null
    this.state.messages = []
    this.state.status = 'idle'
    this.state.threadId = ''
    this.notify()
  }

  /**
   * 发起一次对话请求。
   *
   * 发送仍由本类自己控制（fetchEventSource），转换交给官方 defaultApplyEvents：
   * 事件流 => message 列表；并在产出上补齐 timestamp 与 toolCallName。
   */
  async send(url: string, body: Record<string, unknown>): Promise<void> {
    if (this.state.status === 'connecting' || this.state.status === 'streaming') {
      return
    }
    const fetchUrl = url || this.options.url || ''
    if (!fetchUrl) return
    this.abortController = new AbortController()
    this.setStatus('connecting')

    const input: RunAgentInput = {
      threadId: this.state.threadId,
      runId: 'run_' + Date.now(),
      // defaultApplyEvents 读的是 agent.messages（初始历史），input.messages 不参与转换
      messages: [],
      tools: [],
      context: [],
    }

    // 承载初始历史的轻量 agent：defaultApplyEvents 只用到 messages 与 pendingInterrupts
    const agent = { messages: this.state.messages, pendingInterrupts: [] } as any

    // 命令式回调 => RxJS 流 的桥
    const events$ = new Subject<BaseEvent>()
    this.activeEvents = events$

    // 本次 run 新消息的 messageId -> 事件时间戳（首次写入，取 opener 的时间）
    const msgTimestamps = new Map<string, number>()

    defaultApplyEvents(input, events$, agent, []).subscribe({
      next: (mutation) => {
        // 防止旧 run 的残留 next 写入（stop/reset 后 activeEvents 已指向 null 或新 Subject）
        if (this.activeEvents !== events$) return
        if (mutation.messages) {
          this.state.messages = this.annotateMessages(mutation.messages, msgTimestamps)
          if (this.state.status === 'connecting') {
            this.state.status = 'streaming'
          }
          this.notify()
        }
      },
      error: () => {
        // defaultApplyEvents 自身出错（例如收到未展开的 *_CHUNK 事件）时的兜底
        this.abortController?.abort()
        if (this.activeEvents === events$) this.activeEvents = null
        this.setStatus('error')
      },
      complete: () => {
        // 正常结束：最后一条 mutation 派发完才会到这里，置 idle 不会早于消息落盘
        if (this.activeEvents === events$) this.activeEvents = null
        if (this.state.status === 'connecting' || this.state.status === 'streaming') {
          this.setStatus('idle')
        }
      },
    })

    return fetchEventSource(fetchUrl, {
      ...this.options,
      signal: this.abortController.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(this.options.headers!)
      },
      body: JSON.stringify(body),
      onmessage: (ev: EventSourceMessage) => {
        let data: unknown = null
        try {
          data = JSON.parse(ev.data)
        } catch {
          data = null
        }
        if (data == null || typeof data !== 'object') return
        const event = data as BaseEvent
        const raw = event as any
        if (
          raw.messageId != null &&
          raw.timestamp != null &&
          !msgTimestamps.has(raw.messageId)
        ) {
          msgTimestamps.set(
            raw.messageId,
            typeof raw.timestamp === 'number' ? raw.timestamp : Date.now()
          )
        }
        events$.next(event)
      },
      onerror: (err: unknown) => {
        events$.complete()
        this.setStatus('error')
        // 抛出去让 fetch-event-source 终止重连，由用户自己处理错误
        throw err
      },
      onclose: () => {
        events$.complete()
      }
    })
  }

  /**
   * 把官方 Message[] 注解成本 SDK 的 Message[]（带 timestamp / toolCallName）：
   * - timestamp：优先沿用消息上已有的（历史消息），否则取本次 run 记录的事件时间戳，再否则 Date.now()
   * - toolCallName：仅 tool 消息，从快照里 assistant 消息的 toolCalls 反查
   */
  private annotateMessages(messages: _Message[], msgTimestamps: Map<string, number>): Message[] {
    const toolNames = new Map<string, string>()
    for (const m of messages) {
      if (m.role === 'assistant' && m.toolCalls) {
        for (const tc of m.toolCalls) toolNames.set(tc.id, tc.function.name)
      }
    }
    return messages.map((m) => {
      const raw = m as any
      const timestamp =
        typeof raw.timestamp === 'number'
          ? raw.timestamp
          : (msgTimestamps.get(m.id) ?? Date.now())
      if (m.role === 'tool') {
        const toolCallName = raw.toolCallName ?? toolNames.get(raw.toolCallId)
        return { ...m, timestamp, ...(toolCallName ? { toolCallName } : {}) } as Message
      }
      return { ...m, timestamp } as Message
    })
  }

  /** 终止当前 SSE 连接 */
  stop() {
    if (this.state.status === 'connecting' || this.state.status === 'streaming') {
      this.abortController?.abort()
      this.activeEvents?.complete()
      this.activeEvents = null
      this.setStatus('stop')
    }
  }
}

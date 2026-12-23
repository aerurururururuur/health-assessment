/**
 * @file 轻量 HTTP 测试辅助
 * @author WorkBuddy
 */

import type { Server } from 'node:http'
import type { Express } from 'express'

/** 运行中的临时 HTTP 服务句柄。 */
export interface TestServer {
  baseUrl: string
  close(): Promise<void>
}

/** 统一测试响应信封结构。 */
export interface ApiResponse {
  status: number
  body: {
    code?: number
    message?: string
    result?: Record<string, unknown>
    details?: Record<string, string[]>
  }
}

/** 在随机端口启动应用，避免与开发服务冲突。 */
export async function startTestServer(app: Express): Promise<TestServer> {
  const server: Server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('无法获取临时服务端口')
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)))
      }),
  }
}

/** 发送 JSON 请求并解析统一信封。 */
export async function api(
  baseUrl: string,
  endpoint: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) }
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const request: RequestInit = {
    method: init?.method ?? 'GET',
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  }
  const response = await fetch(`${baseUrl}${endpoint}`, request)
  const body = (await response.json()) as ApiResponse['body']
  return { status: response.status, body }
}

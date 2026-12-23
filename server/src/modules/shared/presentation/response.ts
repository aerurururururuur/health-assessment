/**
 * @file 统一响应输出管道
 * @author WorkBuddy
 *
 * 所有控制器只经此管道输出成功响应，避免各接口信封分叉。
 */

/** 构造成功信封。 */
export function ok<T>(result: T): { code: 0; message: 'ok'; result: T } {
  return { code: 0, message: 'ok', result }
}

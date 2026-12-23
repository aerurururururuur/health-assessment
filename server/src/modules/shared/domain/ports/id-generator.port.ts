/**
 * @file 随机身份生成端口
 * @author WorkBuddy
 */

/** 会话与幂等键由服务端生成，不信任请求体传入的身份。 */
export interface IdGenerator {
  generate(): string
}

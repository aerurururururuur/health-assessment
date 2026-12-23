/**
 * @file 时钟端口
 * @author WorkBuddy
 *
 * 时间由外部注入，保证评估算法、订阅到期与预测日期在测试中完全确定。
 */

/** 提供当前 Unix 毫秒时间戳的端口。 */
export interface TimeProvider {
  now(): number
}

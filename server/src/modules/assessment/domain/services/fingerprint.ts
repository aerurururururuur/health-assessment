/**
 * @file 输入指纹默认实现（纯领域函数）
 * @author WorkBuddy
 *
 * 领域层不引用 node: 内置模块；组合根可注入更强的哈希实现替换本默认值。
 */

/** 字符串指纹函数类型，由组合根注入实现。 */
export type FingerprintFn = (value: string) => string

/** FNV-1a 32 位；确定性、无依赖、无 I/O，供领域层与单元测试使用。 */
export function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * @file 根目录测试守卫
 * @author WorkBuddy
 *
 * 在根目录运行 vitest 会扫描整个仓库、绕开子项目独立的测试配置。
 * 测试只在子项目内运行。
 */

throw new Error('禁止在仓库根目录运行测试：请 cd server 后运行 npm test')

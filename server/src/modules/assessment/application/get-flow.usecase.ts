/**
 * @file 流程定义下发用例
 * @author WorkBuddy
 */

import { FlowDefinitionSchema, type FlowDefinition } from '../domain/schemas/index.js'
import { FLOW_DEFINITION } from '../domain/services/index.js'

/** 返回当前测评流程定义（纯读，无 I/O）。 */
export class GetFlowUseCase {
  /** 输出服务端单一真实源的流程定义。 */
  execute(): FlowDefinition {
    return FlowDefinitionSchema.parse(FLOW_DEFINITION)
  }
}

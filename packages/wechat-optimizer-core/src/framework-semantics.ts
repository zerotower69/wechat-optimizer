/** 分层依赖图共享的分析上下文，避免各适配器重复推断构建环境。 */
export interface UniAppAnalysisContext {
  platform: 'mp-weixin'
  mode?: string
  root: string
  inputDir?: string
  outputDir?: string
  defines?: Readonly<Record<string, string | number | boolean>>
  uniVersion?: string
  adapterVersion?: string
  source: 'build-context' | 'offline-report' | 'offline-project'
}

export type GraphDiagnosticLevel = 'info' | 'warning' | 'error'

export interface GraphDiagnostic {
  id: string
  kind: string
  level: GraphDiagnosticLevel
  message: string
  sourceId?: string
  targetId?: string
  moduleId?: string
  location?: { line: number, column: number }
  evidence?: Readonly<Record<string, unknown>>
}

export interface VirtualModuleDescriptor {
  type: 'page' | 'component'
  filepath: string
  independentRoot?: string
  protocol: 'uniapp-legacy' | 'uniapp-object'
  normalizedId: string
}

export interface ParseVirtualModuleResult {
  descriptor?: VirtualModuleDescriptor
  diagnostics: readonly GraphDiagnostic[]
}

export interface ModuleClassificationInput {
  id: string
  importer?: string
  context: UniAppAnalysisContext
}

export interface ModuleClassification {
  kind: 'virtual-page' | 'virtual-component' | 'independent-wrapper' | 'subpackage-source' | 'node-module' | 'main-source' | 'external' | 'other-virtual'
  sourceFile?: string
  subpackageRoot?: string
  independent?: boolean
  virtualProtocol?: VirtualModuleDescriptor['protocol']
}

export type ArtifactDependencyReferenceType
  = | 'require'
    | 'dynamic-import'
    | 'using-component'
    | 'template-import'
    | 'template-include'
    | 'style-import'
    | 'wxs-import'
    | 'plugin-reference'
    | 'external-reference'

export interface ArtifactFileDescriptor {
  id: string
  absolutePath: string
  relativePath: string
  extension: string
  scope: 'main' | 'subpackage' | 'node-modules' | 'external'
  subpackageRoot?: string
}

export interface ArtifactReferenceInput {
  sourceFile: string
  request: string
  referenceType: ArtifactDependencyReferenceType
  files: ReadonlyMap<string, ArtifactFileDescriptor>
}

export interface ArtifactReferenceResult {
  target?: string
  external?: { scheme: 'plugin' | 'ext', request: string }
  status: 'resolved' | 'external' | 'unresolved' | 'dynamic'
  diagnostics: readonly GraphDiagnostic[]
}

export interface FrameworkBuildSemantics {
  capabilityVersion: 1
  parseVirtualModule: (id: string) => ParseVirtualModuleResult
  classifyModule: (input: ModuleClassificationInput) => ModuleClassification
  resolveArtifactReference: (input: ArtifactReferenceInput) => ArtifactReferenceResult
  artifactExtensions: {
    script: readonly string[]
    config: readonly string[]
    template: readonly string[]
    style: readonly string[]
    filter: readonly string[]
  }
}

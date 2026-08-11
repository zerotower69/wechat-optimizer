export type WechatPackageScope = 'main' | 'subpackage'

export interface WechatArtifactAnalysisOptions {
  artifactDir: string
  output?: string
  inspectOfficialTools?: boolean
}

export interface WechatArtifactFile {
  path: string
  packageRoot: string
  scope: WechatPackageScope
  size: number
  extension: string
}

export interface WechatPackageSummary {
  root: string
  scope: WechatPackageScope
  fileCount: number
  size: number
  files: WechatArtifactFile[]
}

export interface WechatOfficialToolStatus {
  name: 'miniprogram-ci' | 'miniprogram-automator'
  available: boolean
  version?: string
  error?: string
}

export interface WechatArtifactAnalysisReport {
  schemaVersion: 1
  source: 'wechat-artifact'
  generatedAt: string
  artifactDir: string
  appJson: {
    pages: string[]
    subpackages: string[]
  }
  packages: WechatPackageSummary[]
  mainPackage?: WechatPackageSummary
  subpackages: WechatPackageSummary[]
  totals: {
    fileCount: number
    size: number
  }
  officialTools: WechatOfficialToolStatus[]
}

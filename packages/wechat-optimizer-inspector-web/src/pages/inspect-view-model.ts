import { formatBytes } from '../lib/format'

interface InspectionViewModel {
  projectName?: string
  projectVersion?: string
  adapterId?: string
  adapterSource?: string
  configSource?: string
  configPath?: string
  outputDirectory?: string
}

export interface ArtifactPreviewPackageView {
  root: string
  size: string
}

export interface ArtifactPreviewView {
  size: string
  mainPackageSize: string
  fileCount: string
  packages: string
  subpackages: ArtifactPreviewPackageView[]
}

export function createInspectionViewModel(inspection: Record<string, any>): InspectionViewModel {
  const project = asRecord(inspection.project)
  const manifest = asRecord(project?.manifest)
  const manifestProject = asRecord(manifest?.project)
  const adapter = asRecord(inspection.adapter)
  const config = asRecord(inspection.config)
  const plan = asRecord(inspection.plan)
  const outputDirectories = Array.isArray(plan?.stages)
    ? [...new Set(plan.stages.map(stage => asRecord(stage)?.outputDirectory).filter(isNonEmptyString))]
    : []

  return {
    projectName: firstString(manifestProject?.name, project?.name, inspection.projectName),
    projectVersion: firstString(manifestProject?.version, project?.version),
    adapterId: firstString(typeof inspection.adapter === 'string' ? inspection.adapter : undefined, adapter?.id, inspection.adapterId),
    adapterSource: firstString(inspection.adapterSource, adapter?.source),
    configSource: firstString(typeof inspection.config === 'string' ? inspection.config : undefined, config?.source),
    configPath: firstString(inspection.configPath),
    outputDirectory: firstString(...outputDirectories, inspection.outputDirectory),
  }
}

export function createArtifactPreviewView(preview: Record<string, any> | undefined): ArtifactPreviewView {
  return {
    size: typeof preview?.size === 'number' ? formatBytes(preview.size) : '—',
    mainPackageSize: typeof preview?.mainPackageSize === 'number' ? formatBytes(preview.mainPackageSize) : '—',
    fileCount: typeof preview?.fileCount === 'number' ? String(preview.fileCount) : '—',
    packages: typeof preview?.packages === 'number' ? String(preview.packages) : '—',
    subpackages: Array.isArray(preview?.subpackages)
      ? preview.subpackages.flatMap((item: unknown) => {
          const value = asRecord(item)
          return isNonEmptyString(value?.root) && typeof value.size === 'number'
            ? [{ root: value.root, size: formatBytes(value.size) }]
            : []
        })
      : [],
  }
}

function asRecord(value: unknown): Record<string, any> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined
}

function firstString(...values: unknown[]): string | undefined {
  return values.find(isNonEmptyString) as string | undefined
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

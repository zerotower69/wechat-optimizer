import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { loadInspectorConfig } from '@kaitow/wechat-optimizer-core'
import { resolveBridgeStoragePaths } from './storage-paths'

export interface RegisteredProject {
  projectId: string
  root: string
  adapter: 'uniapp-vite'
  platform: 'mp-weixin'
  addedAt: string
}

interface RegistryFile { projects?: RegisteredProject[], activeProjectId?: string }

function readRegistry(): RegistryFile {
  const file = resolveBridgeStoragePaths().config
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as RegistryFile
  }
  catch { return {} }
}

function writeRegistry(registry: RegistryFile): void {
  const file = resolveBridgeStoragePaths().config
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`, 'utf8')
}

export function projectIdForRoot(root: string): string {
  return `project_${crypto.createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 12)}`
}

export function registerProject(root: string): RegisteredProject {
  const resolvedRoot = path.resolve(root)
  if (!fs.existsSync(path.join(resolvedRoot, 'package.json')))
    throw new Error(`Not a project root: ${resolvedRoot} (package.json is missing)`)
  assertSupportedProject(resolvedRoot)
  const registry = readRegistry()
  const project: RegisteredProject = {
    projectId: projectIdForRoot(resolvedRoot),
    root: resolvedRoot,
    adapter: 'uniapp-vite',
    platform: 'mp-weixin',
    addedAt: new Date().toISOString(),
  }
  const projects = (registry.projects ?? []).filter(item => item.projectId !== project.projectId)
  projects.push(project)
  writeRegistry({ ...registry, projects, activeProjectId: project.projectId })
  return project
}

function assertSupportedProject(root: string): void {
  const loaded = loadInspectorConfig({ root })
  if (!loaded.source)
    throw new Error(`Inspector config is missing in ${root}. Add inspector.config.ts with adapter: 'uniapp-vite' and platform: 'mp-weixin'.`)
  const adapter = loaded.config.adapter ?? loaded.config.analysis?.adapter
  if (!adapter || typeof adapter !== 'object' || adapter.id !== 'uniapp-vite')
    throw new Error(`Unsupported adapter in ${loaded.source}. Current support is uniapp-vite.`)
  if (loaded.config.platform !== 'mp-weixin')
    throw new Error(`Unsupported or missing platform in ${loaded.source}. Current support is mp-weixin.`)
}

export function listProjects(): RegisteredProject[] {
  return readRegistry().projects ?? []
}

export function resolveRegisteredProject(projectId: string): RegisteredProject {
  const project = listProjects().find(item => item.projectId === projectId)
  if (!project)
    throw new Error(`Unknown project: ${projectId}. Run "wechat-inspector project list".`)
  assertSupportedProject(project.root)
  return project
}

export function useProject(projectId: string): RegisteredProject {
  const project = resolveRegisteredProject(projectId)
  const registry = readRegistry()
  writeRegistry({ ...registry, activeProjectId: project.projectId })
  return project
}

export function removeProject(projectId: string, confirm: boolean): RegisteredProject {
  if (!confirm)
    throw new Error('Removing a project requires --confirm.')
  const project = resolveRegisteredProject(projectId)
  const registry = readRegistry()
  const projects = (registry.projects ?? []).filter(item => item.projectId !== projectId)
  writeRegistry({ ...registry, projects, activeProjectId: registry.activeProjectId === projectId ? undefined : registry.activeProjectId })
  return project
}

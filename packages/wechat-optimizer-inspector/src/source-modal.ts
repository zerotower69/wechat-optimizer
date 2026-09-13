import type { BridgeClient } from './bridge-client'

export type SourceModalStatus = 'authorization-required' | 'loading' | 'ready' | 'unresolved' | 'error'

export interface SourceModalLocation {
  path: string
  line?: number
  column?: number
}

export interface SourceModalPackage {
  name?: string
  version?: string
  packageJson?: string
}

export interface SourceModalContent {
  path: string
  content: string
  language: string
  lineCount: number
  size: number
  selectedRange?: { startLine: number, endLine: number }
}

export interface SourceModalState {
  status: SourceModalStatus
  nodeId?: string
  location?: SourceModalLocation
  package?: SourceModalPackage
  content?: SourceModalContent
  reason?: 'virtual-module-unresolved' | 'outside-project-root' | 'not-found' | 'unsupported-path'
  message?: string
}

export async function openSourceModal(client: BridgeClient, nodeId: string): Promise<SourceModalState> {
  if (client.authorizationRequired !== false && !client.hasToken()) {
    return { status: 'authorization-required', nodeId }
  }
  try {
    const resolved = await client.resolveSource(nodeId) as
      | { resolved: true, location: SourceModalLocation, package?: SourceModalPackage }
      | { resolved: false, reason: SourceModalState['reason'] }
    if (!resolved.resolved) {
      return { status: 'unresolved', nodeId, reason: resolved.reason }
    }
    const content = await client.readSource({ path: resolved.location.path }) as SourceModalContent
    return { status: 'ready', nodeId, location: resolved.location, package: resolved.package, content }
  }
  catch (error) {
    if (isUnauthorized(error))
      return { status: 'authorization-required', nodeId }
    return { status: 'error', nodeId, message: error instanceof Error ? error.message : 'Unable to load the requested source.' }
  }
}

export async function openInLocalEditor(
  client: BridgeClient,
  modal: Pick<SourceModalState, 'nodeId' | 'location'>,
  mode: 'preferred' | 'vscode' | 'system' = 'preferred',
): Promise<{ opened: boolean, mode?: 'vscode' | 'system', fallback?: boolean, message?: string }> {
  if (!client.capabilities?.sourceOpen) {
    return { opened: false, message: 'The Bridge disabled opening files in the local editor.' }
  }
  try {
    const result = await client.openSource({
      nodeId: modal.nodeId,
      path: modal.location?.path,
      line: modal.location?.line,
      column: modal.location?.column,
      mode,
    }) as { opened?: boolean, mode?: 'vscode' | 'system', fallback?: boolean }
    return { opened: result.opened === true, mode: result.mode, fallback: result.fallback }
  }
  catch (error) {
    return { opened: false, message: error instanceof Error ? error.message : 'Unable to open the local editor.' }
  }
}

function isUnauthorized(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'unauthorized'
}

import type { Server } from 'node:http'
import { createServer } from 'node:http'
import { createVisualizationModel, loadOptimizerReports } from './report'
import { createVisualizationHtml } from './visualize'

export interface StartVisualizationServerOptions {
  reportDir: string
  host?: string
  port?: number
}

export interface VisualizationServer {
  url: string
  port: number
  close: () => Promise<void>
}

function assertPort(port: number) {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`Invalid port: ${port}`)
  }
}

function closeServer(server: Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })
}

export async function startVisualizationServer(options: StartVisualizationServerOptions): Promise<VisualizationServer> {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 4173
  assertPort(port)

  const reports = loadOptimizerReports(options.reportDir)
  const html = createVisualizationHtml(createVisualizationModel(reports))
  const server = createServer((request, response) => {
    const requestPath = new URL(request.url ?? '/', `http://${host}`).pathname

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      response.end()
      return
    }

    if (requestPath !== '/' && requestPath !== '/index.html') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Not Found')
      return
    }

    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html; charset=utf-8',
    })
    if (request.method === 'HEAD') {
      response.end()
      return
    }
    response.end(html)
  })

  await new Promise<void>((resolve, reject) => {
    function onError(error: Error) {
      server.off('listening', onListening)
      reject(error)
    }
    function onListening() {
      server.off('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen({ host, port })
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    await closeServer(server)
    throw new Error('Unable to resolve visualization server address')
  }

  return {
    url: `http://${host}:${address.port}/`,
    port: address.port,
    close: () => closeServer(server),
  }
}

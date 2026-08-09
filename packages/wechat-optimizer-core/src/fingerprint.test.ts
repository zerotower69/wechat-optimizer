import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createProjectFingerprint } from './index'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

it('creates a deterministic fingerprint without retaining secrets or excluded paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-fingerprint-'))
  roots.push(root)
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true })
  fs.mkdirSync(path.join(root, '.cache'), { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}')
  fs.writeFileSync(path.join(root, 'privatekey'), 'PRIVATE KEY BODY')
  fs.writeFileSync(path.join(root, 'dist', 'ignored.js'), 'one')

  const input = {
    projectRoot: root,
    files: ['package.json', 'privatekey', 'dist/ignored.js'],
    adapterId: 'custom',
    adapterVersion: '1.0.0',
    commandArguments: ['build', '--mode', 'production'],
    environment: {
      NODE_ENV: 'production',
      API_TOKEN: 'token-value',
      PASSWORD: 'password-value',
      PRIVATE_KEY: 'private-key-value',
    },
    toolchain: { node: '22.0.0', packageManager: 'pnpm@10', optimizer: '1.0.0' },
  }

  const first = createProjectFingerprint(input)
  const second = createProjectFingerprint({ ...input, environment: { ...input.environment } })

  expect(first.hash).toBe(second.hash)
  expect(first).not.toMatchObject({ environment: input.environment })
  expect(JSON.stringify(first)).not.toContain('token-value')
  expect(JSON.stringify(first)).not.toContain('password-value')
  expect(JSON.stringify(first)).not.toContain('PRIVATE KEY BODY')
  expect(first.files).not.toContain('dist/ignored.js')
  expect(first.secretDigests?.PRIVATE_KEY).toMatch(/^[a-f0-9]{64}$/)
  expect(first.secretDigests?.PRIVATE_KEY).not.toBe('private-key-value')
  expect(first.secretDigests?.PRIVATE_KEY).toBe(crypto.createHash('sha256').update('private-key-value').digest('hex'))
})

it('sanitizes unknown command arguments and nested toolchain secrets deterministically', () => {
  const input = {
    projectRoot: '/tmp/project',
    files: [],
    adapterId: 'custom',
    adapterVersion: '1.0.0',
    commandArguments: [
      'build',
      '--token',
      'argument-token',
      '--mode=production',
      { password: 'argument-password', nested: { value: 'safe-value' } },
    ],
    toolchain: {
      node: '22.0.0',
      nested: {
        privateKey: 'nested-private-key',
        options: [{ secret: 'nested-secret' }, { value: 'safe-value' }],
      },
    },
  }

  const first = createProjectFingerprint(input)
  const second = createProjectFingerprint({
    ...input,
    toolchain: {
      nested: {
        options: [{ secret: 'nested-secret' }, { value: 'safe-value' }],
        privateKey: 'nested-private-key',
      },
      node: '22.0.0',
    },
  })
  const serialized = JSON.stringify(first)

  expect(first.hash).toBe(second.hash)
  expect(serialized).not.toContain('argument-token')
  expect(serialized).not.toContain('argument-password')
  expect(serialized).not.toContain('nested-private-key')
  expect(serialized).not.toContain('nested-secret')
  expect(first.commandArguments).toEqual([
    'build',
    '--token',
    expect.stringMatching(/^[a-f0-9]{64}$/),
    '--mode=production',
    {
      nested: { value: 'safe-value' },
      password: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
  ])
  expect(first.toolchain).toEqual({
    nested: {
      options: [
        { secret: expect.stringMatching(/^[a-f0-9]{64}$/) },
        { value: 'safe-value' },
      ],
      privateKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
    node: '22.0.0',
  })
})

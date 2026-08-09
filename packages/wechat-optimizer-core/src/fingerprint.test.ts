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
    expect.stringMatching(/^[a-f0-9]{64}$/),
    expect.stringMatching(/^[a-f0-9]{64}$/),
    expect.stringMatching(/^[a-f0-9]{64}$/),
    expect.stringMatching(/^[a-f0-9]{64}$/),
    {
      nested: { value: expect.stringMatching(/^[a-f0-9]{64}$/) },
      password: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
  ])
  expect(first.toolchain).toEqual({
    nested: {
      options: [
        { secret: expect.stringMatching(/^[a-f0-9]{64}$/) },
        { value: expect.stringMatching(/^[a-f0-9]{64}$/) },
      ],
      privateKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
    node: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
})

it('hashes every command argument and toolchain string without retaining plaintext', () => {
  const input = {
    projectRoot: '/tmp/project',
    files: [],
    adapterId: 'custom',
    adapterVersion: '1.0.0',
    commandArguments: [
      '--password password-leak',
      'argument with spaces',
      '--mode=production',
      { command: '--token token-leak' },
    ],
    toolchain: {
      command: '--token token-leak',
      nested: {
        options: ['plain-toolchain-value', { password: 'nested-password-leak' }],
      },
      node: '22.0.0',
    },
  }

  const first = createProjectFingerprint(input)
  const second = createProjectFingerprint({
    ...input,
    toolchain: {
      node: '22.0.0',
      nested: {
        options: ['plain-toolchain-value', { password: 'nested-password-leak' }],
      },
      command: '--token token-leak',
    },
  })
  const serialized = JSON.stringify(first)

  expect(first.hash).toBe(second.hash)
  for (const plaintext of [
    '--password password-leak',
    'argument with spaces',
    '--mode=production',
    '--token token-leak',
    'plain-toolchain-value',
    'nested-password-leak',
    '22.0.0',
  ]) {
    expect(serialized).not.toContain(plaintext)
  }
  expect(first.commandArguments).toEqual([
    expect.stringMatching(/^[a-f0-9]{64}$/),
    expect.stringMatching(/^[a-f0-9]{64}$/),
    expect.stringMatching(/^[a-f0-9]{64}$/),
    { command: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ])
  expect(first.toolchain).toEqual({
    command: expect.stringMatching(/^[a-f0-9]{64}$/),
    nested: {
      options: [
        expect.stringMatching(/^[a-f0-9]{64}$/),
        { password: expect.stringMatching(/^[a-f0-9]{64}$/) },
      ],
    },
    node: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
})

it('summarizes unsupported environment and toolchain values deterministically', () => {
  const sensitiveSymbol = Symbol('toolchain-sensitive-symbol')
  const sensitiveBigInt = 12345678901234567890n
  const input = {
    projectRoot: '/tmp/project',
    files: [],
    adapterId: 'custom',
    adapterVersion: '1.0.0',
    commandArguments: [],
    environment: {
      OPTIONAL: undefined,
      API_TOKEN: undefined,
    },
    toolchain: {
      optional: undefined,
      callback: function toolchainSensitiveFunction() {},
      symbol: sensitiveSymbol,
      buildNumber: sensitiveBigInt,
    },
  }

  const first = createProjectFingerprint(input)
  const second = createProjectFingerprint(input)
  const serialized = JSON.stringify(first)

  expect(first).toEqual(second)
  expect(first.environmentSummary).toEqual({
    API_TOKEN: expect.stringMatching(/^[a-f0-9]{64}$/),
    OPTIONAL: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(first.secretDigests).toEqual({
    API_TOKEN: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(first.toolchain).toEqual({
    buildNumber: expect.stringMatching(/^\[bigint:[a-f0-9]{64}\]$/),
    callback: '[function]',
    optional: '[undefined]',
    symbol: expect.stringMatching(/^\[symbol:[a-f0-9]{64}\]$/),
  })
  expect(serialized).not.toContain('toolchain-sensitive-symbol')
  expect(serialized).not.toContain('toolchainSensitiveFunction')
  expect(serialized).not.toContain(sensitiveBigInt.toString())
})

it('rejects circular fingerprint metadata safely', () => {
  const toolchain: Record<string, unknown> = {}
  toolchain.self = toolchain

  expect(() => createProjectFingerprint({
    projectRoot: '/tmp/project',
    files: [],
    adapterId: 'custom',
    adapterVersion: '1.0.0',
    commandArguments: [],
    toolchain,
  })).toThrow(/circular/i)
})

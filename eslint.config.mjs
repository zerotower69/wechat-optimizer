import antfu from '@antfu/eslint-config'

export default antfu({
  ignores: [
    '**/.superpowers/**',
    '**/dist/**',
    '**/node_modules/**',
  ],
}, {
  files: ['scripts/*.test.mjs'],
  rules: {
    'test/no-import-node-test': 'off',
  },
})

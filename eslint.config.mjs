import antfu from '@antfu/eslint-config'

export default antfu({
  ignores: [
    '**/.superpowers/**',
    '**/dist/**',
    '**/node_modules/**',
  ],
})

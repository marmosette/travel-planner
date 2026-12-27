// Только для Jest: сборки BroJS и Vite этот файл не используют.
module.exports = (api) => ({
  presets: api.env('test') ? [
    ['@babel/preset-env', { targets: { node: 'current' } }],
    ['@babel/preset-react', { runtime: 'automatic' }],
    '@babel/preset-typescript',
  ] : [],
  plugins: api.env('test') ? ['babel-plugin-transform-import-meta'] : [],
})

const webpack = require('webpack')
const pkg = require('./package.json')

const babelOptions = {
  presets: [
    ['@babel/preset-env', { targets: 'defaults' }],
    ['@babel/preset-react', { runtime: 'automatic' }],
    '@babel/preset-typescript',
  ],
}

moduleFederation: {
    exposes: { './App': './src/index.tsx' },
    shared: { react: { singleton: true }, 'react-dom': { singleton: true } },
}

module.exports = {
  apiPath: 'stubs/api',
  htmlTemplatePath: 'bro.html',
  webpackConfig: {
    output: {
      publicPath: `/static/${pkg.name}/${process.env.VERSION || pkg.version}/`,
    },
    plugins: [new webpack.ProvidePlugin({ React: 'react' })],
  },
  navigations: {
    'atlas.main': '/travelplanner',
  },
  features: {
    atlas: {
      'trip.gigachat.enabled': { value: 'true' },
    },
  },
  config: {
    'atlas.api': '/api',
  },
}




const webpack = require('webpack')
const pkg = require('./package.json')

module.exports = {
    apiPath: 'stubs/api',
    htmlTemplatePath: 'bro.html',
    webpackConfig: {
        output: {
            publicPath: `/apps/${pkg.name}/${process.env.VERSION || pkg.version}/`,
        },
        plugins: [
            new webpack.ProvidePlugin({ React: 'react' }),
            new webpack.container.ModuleFederationPlugin({
                name: pkg.name,
                filename: 'remoteEntry.js',
                exposes: {
                    './App': './src/index.tsx',
                },
                shared: {
                    react: { singleton: true, requiredVersion: false },
                    'react-dom': { singleton: true, requiredVersion: false },
                },
            }),
        ],
    },
    navigations: { 'travelplanner.main': '/travelplanner' },
    features: { travelplanner: { 'trip.gigachat.enabled': { value: 'true' } } },
    config: { 'travelplanner.api': '/api' },
}
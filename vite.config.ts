import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { federation } from '@module-federation/vite';
import dotenv from 'dotenv'
import remoteRegistry from './config/active-remotes.json' with { type: 'json' }

dotenv.config({ path: `.env.${process.env.NODE_ENV}` })

import packageJson from './package.json' with { type: 'json' }
const deps = packageJson.dependencies
const remotes = Object.fromEntries(
  remoteRegistry.remotes
    .filter((remote) => remote.active)
    .map((remote) => [remote.alias, process.env[remote.productionUrlSource] ?? '']),
)

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'TmxHost ',
      remotes,
      shared: {
        react: {
          singleton: true,
          strictVersion: true,
          requiredVersion: deps.react
        },
        'react-dom': {
          singleton: true,
          strictVersion: true,
          requiredVersion: deps['react-dom']
        },
      },
    }),
  ],
  build: {
    target: 'chrome89',
  },
  server: {
    watch: {
      usePolling: true
    }
  },
});

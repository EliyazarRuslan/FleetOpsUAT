// PM2 config — runs the dev stack as daemons so servers survive Claude Code
// session/task kills and auto-restart on crash. Mirrors `npm run dev:all`.
module.exports = {
  apps: [
    {
      name: 'fleetops-web-4010',
      cwd: __dirname,
      script: 'node_modules/next/dist/bin/next',
      args: 'dev -p 4010 --turbopack',
      autorestart: true,
      watch: false, // Next.js has its own HMR
      max_restarts: 10,
      env: { NODE_ENV: 'development' },
    },
    {
      name: 'fleetops-socket-3002',
      cwd: __dirname,
      script: 'node_modules/tsx/dist/cli.mjs',
      args: 'server.ts',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      env: { NODE_ENV: 'development' },
    },
  ],
};

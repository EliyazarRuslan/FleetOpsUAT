@AGENTS.md

## PM2 Services

Dev servers run under PM2 (daemon — survives Claude Code session/task kills, auto-restarts on crash). Prefer PM2 over `npm run dev:all` in agent sessions.

| Port | Name | Type |
|------|------|------|
| 4010 | fleetops-web-4010 | Next.js dev (Turbopack) |
| 3002 | fleetops-socket-3002 | Socket.io (tsx server.ts) |

**Terminal Commands:**
```bash
pm2 start ecosystem.config.cjs   # First time
pm2 stop all / pm2 restart all
pm2 restart fleetops-web-4010    # Single service
pm2 logs --lines 40 --nostream   # Non-blocking logs
pm2 status
pm2 save                         # Save process list
pm2 resurrect                    # Restore saved list
```

Note: `npm run build` while the dev server runs corrupts the shared `.next` dir and kills dev — `pm2 stop fleetops-web-4010` first, build, then `pm2 restart fleetops-web-4010`.

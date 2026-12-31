// Same-network duel: builds the page and the room server, then serves both on 0.0.0.0 (all LAN interfaces).
import { spawn, spawnSync } from 'node:child_process'

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
for (const script of ['build', 'build:server']) {
  const r = spawnSync(npm, ['run', script], { stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
const child = spawn(process.execPath, ['dist-server/index.js'], {
  stdio: 'inherit',
  env: { ...process.env, HOST: process.env.HOST ?? '0.0.0.0', PORT: process.env.PORT ?? '4279', ROOT: process.env.ROOT ?? 'dist' },
})
child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))

// Stops a release whose version numbers disagree. Usage: node scripts/check-release.mjs v1.0.0
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const { version } = JSON.parse(read('package.json'))
const found = {
  'package-lock.json': JSON.parse(read('package-lock.json')).version,
  'src-tauri/Cargo.toml': /^version = "([^"]+)"/m.exec(read('src-tauri/Cargo.toml'))?.[1],
  ...(process.argv[2] ? { 'the Git tag': process.argv[2].replace(/^v/, '') } : {}),
}
const wrong = Object.entries(found).filter(([, v]) => v !== version)
if (wrong.length) {
  console.error(`package.json says ${version}, but ${wrong.map(([where, v]) => `${where} says ${v}`).join(' and ')}.`)
  process.exit(1)
}
console.log(version)

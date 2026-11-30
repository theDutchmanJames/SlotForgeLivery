// Automatic library backups, run in the main process. Backups are written to a
// folder the user chose; nothing is sent anywhere. (The update check is update-check.cjs.)
const fs = require('node:fs/promises');
const path = require('node:path');

const { writeFileAtomic } = require('./export-path.cjs');

const BACKUP_PATTERN = /^Livery backup \d{4}-\d{2}-\d{2} \d{4}\.sfpaint$/;
// Unfinished backups: the current form (see writeFileAtomic) and the older one.
/** One backup as the Garage lists it. @typedef {{ name: string, size: number, modified: string }} BackupEntry */
const PARTIAL_PATTERN =
  /^(?:\.Livery backup \d{4}-\d{2}-\d{2} \d{4}\.sfpaint\.[\w-]+|Livery backup \d{4}-\d{2}-\d{2} \d{4}\.sfpaint)\.partial$/;

/** @param {Date} [date] */
function backupName(date = new Date()) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `Livery backup ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}.sfpaint`;
}
/**
 * Checks a folder the window sent; anything but an existing absolute folder is refused.
 * @param {unknown} folder
 * @returns {Promise<void>}
 */
async function assertFolder(folder) {
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) throw new Error('Choose a backup folder first.');
  const stat = await fs.stat(folder).catch(() => /** @type {null} */ (null));
  if (!stat?.isDirectory()) throw new Error('The backup folder is no longer available. Choose it again in Settings.');
}
// Writes one backup and keeps only the newest `keep` automatic backups. Only
// files named exactly like Livery's own backups are ever removed.
// The payload comes from the window and is checked here, hence `any`.
/**
 * @param {{ folder: any, data: any, keep?: any }} payload
 * @param {(file: string) => Promise<void>} assertTarget Refuses a file that must not be written.
 * @returns {Promise<{ file: string, removed: number }>}
 */
async function writeBackup({ folder, data, keep = 10 }, assertTarget) {
  await assertFolder(folder);
  if (data?.format !== 'slotforge-paintshop' || data.version !== 1 || data.kind !== 'library')
    throw new Error('Invalid backup');
  const text = JSON.stringify(data);
  if (text.length > 180 * 1024 * 1024) throw new Error('The library exceeds 180 MB; export it in parts instead.');
  const file = path.join(folder, backupName());
  await assertTarget(file);
  await writeFileAtomic(file, text);
  const limit = Math.min(100, Math.max(1, Math.round(Number(keep) || 10)));
  const names = await fs.readdir(folder);
  // A backup interrupted by a crash leaves its unfinished file behind; it was never a backup.
  for (const name of names.filter(name => PARTIAL_PATTERN.test(name))) {
    const stat = await fs.stat(path.join(folder, name)).catch(() => /** @type {null} */ (null));
    if (stat && Date.now() - stat.mtimeMs > 10 * 60 * 1000) await fs.unlink(path.join(folder, name)).catch(() => {});
  }
  const ours = names.filter(name => BACKUP_PATTERN.test(name)).sort();
  const removed = ours.slice(0, Math.max(0, ours.length - limit));
  for (const name of removed) await fs.unlink(path.join(folder, name)).catch(() => {});
  return { file, removed: removed.length };
}
// The Garage lists Livery's own backups in the chosen folder, newest first.
/**
 * @param {any} folder From the window; checked by assertFolder.
 * @returns {Promise<BackupEntry[]>}
 */
async function listBackups(folder) {
  await assertFolder(folder);
  const names = (await fs.readdir(folder)).filter(name => BACKUP_PATTERN.test(name));
  /** @type {BackupEntry[]} */
  const list = [];
  for (const name of names) {
    const stat = await fs.stat(path.join(folder, name)).catch(() => /** @type {null} */ (null));
    if (stat?.isFile()) list.push({ name, size: stat.size, modified: stat.mtime.toISOString() });
  }
  return list.sort((a, b) => b.name.localeCompare(a.name));
}
// Reads one of those backups for Restore. Only a file named like Livery's own backups,
// directly inside the chosen folder, can be read.
/**
 * @param {{ folder?: any, name?: any }} payload From the window; both are checked.
 * @returns {Promise<any>} The parsed library package.
 */
async function readBackup({ folder, name }) {
  await assertFolder(folder);
  if (typeof name !== 'string' || path.basename(name) !== name || !BACKUP_PATTERN.test(name))
    throw new Error('That is not a Livery backup.');
  const file = path.join(folder, name),
    stat = await fs.stat(file);
  if (stat.size > 180 * 1024 * 1024) throw new Error('The backup exceeds 180 MB.');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  if (data?.format !== 'slotforge-paintshop' || data.version !== 1 || data.kind !== 'library')
    throw new Error('That is not a Livery backup.');
  return data;
}
module.exports = { BACKUP_PATTERN, backupName, writeBackup, listBackups, readBackup };

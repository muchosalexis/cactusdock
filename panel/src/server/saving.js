import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { sendCommand } from './servers.js';

const busy = new Set();
const flag = (id) => path.join(config.serversDir, id, '.save-pending');
export async function savingAlert(id) {
  if (busy.has(id)) return false;
  try {
    await fs.access(flag(id));
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}
async function resume(id, command) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await command(id, 'save-on');
      if (
        /saving is (now|already) enabled|saving (?:is )?already turned on|turned on world auto-saving|saving enabled/i.test(
          result,
        )
      ) {
        await fs.unlink(flag(id));
        return;
      }
    } catch {
      /* retry, leaving the recovery marker intact */
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('CRITICAL: Could not confirm save-on. Check the Minecraft console immediately.');
}
export async function recover(id, command = sendCommand) {
  if (!(await savingAlert(id)) || busy.has(id)) return;
  busy.add(id);
  try {
    await resume(id, command);
  } finally {
    busy.delete(id);
  }
}
export async function snapshot(id, write, command = sendCommand) {
  if (busy.has(id)) throw new Error('Saving is busy');
  busy.add(id);
  try {
    await fs.writeFile(flag(id), new Date().toISOString(), { flag: 'wx' });
    let restore = true;
    try {
      const off = await command(id, 'save-off');
      if (/already (disabled|turned off)/i.test(off)) {
        restore = false;
        await fs.unlink(flag(id));
        throw new Error('Auto-saving was already disabled');
      }
      if (!/saving is now disabled|turned off world auto-saving|saving disabled/i.test(off))
        throw new Error('Cannot confirm save-off');
      const flush = await command(id, 'save-all flush');
      if (!/saved the (game|world)|save complete/i.test(flush) || /failed|error/i.test(flush))
        throw new Error('Cannot confirm world flush');
      await write();
    } finally {
      if (restore) await resume(id, command);
    }
  } finally {
    busy.delete(id);
  }
}
